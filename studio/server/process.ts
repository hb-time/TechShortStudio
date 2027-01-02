/**
 * Child-process helpers used by the local Studio server.
 *
 * Every invocation is bounded by an optional AbortSignal and timeout, captures
 * stdout/stderr with an optional byte cap, and guarantees the child (and, on
 * POSIX, its process group) is terminated and cleaned up before the promise
 * settles. Nothing here depends on the shell; arguments are passed verbatim.
 */
import { spawn, type ChildProcess } from "node:child_process";

export class ProcessAbortError extends Error {
  readonly code = "PROCESS_ABORTED";

  constructor(message = "进程已中止") {
    super(message);
    this.name = "ProcessAbortError";
  }
}

export class ProcessTimeoutError extends Error {
  readonly code = "PROCESS_TIMEOUT";
  readonly timeoutMs: number;

  constructor(timeoutMs: number, message?: string) {
    super(message ?? `进程执行超过 ${formatMs(timeoutMs)}`);
    this.name = "ProcessTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

function formatMs(ms: number): string {
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000}s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

export interface ProcessRunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxBufferBytes?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string | Buffer;
}

export interface ProcessResult {
  stdout: string;
  stderr: string;
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface ProcessBufferResult {
  stdout: Buffer;
  stderr: Buffer;
  code: number | null;
  signal: NodeJS.Signals | null;
}

function abortReason(signal: AbortSignal): ProcessAbortError {
  const reason = signal.reason;
  if (reason instanceof ProcessAbortError) return reason;
  if (reason instanceof Error && reason.name === "ProcessAbortError") return reason as ProcessAbortError;
  if (reason instanceof Error && reason.message) return new ProcessAbortError(reason.message);
  return new ProcessAbortError();
}

function killChild(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    try {
      // taskkill terminates the whole tree on Windows without requiring a shell.
      const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      killer.on("error", () => {
        try {
          child.kill(signal);
        } catch {
          // ignore: process may already be gone
        }
      });
      killer.unref();
    } catch {
      try {
        child.kill(signal);
      } catch {
        // ignore
      }
    }
    return;
  }
  // POSIX children are spawned in their own process group so descendants are
  // cleaned up together when the parent times out or is aborted.
  try {
    process.kill(-pid, signal);
    return;
  } catch {
    // Fall back to the direct child if the group no longer exists.
  }
  try {
    child.kill(signal);
  } catch {
    // ignore
  }
}

function terminateChild(child: ChildProcess): void {
  killChild(child, "SIGTERM");
  const force = setTimeout(() => {
    killChild(child, "SIGKILL");
  }, 750);
  force.unref?.();
}

/**
 * Run a command and resolve with decoded UTF-8 stdout/stderr and exit code.
 * Spawn errors reject; non-zero exit codes resolve (callers decide how to
 * interpret them, matching ffmpeg/ffprobe conventions).
 */
export function runProcessAsync(
  command: string,
  args: readonly string[],
  options: ProcessRunOptions = {},
): Promise<ProcessResult> {
  return new Promise<ProcessResult>((resolvePromise, rejectPromise) => {
    const signal = options.signal;
    if (signal?.aborted) {
      rejectPromise(abortReason(signal));
      return;
    }

    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(command, [...args], {
        cwd: options.cwd,
        env: options.env,
        stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        windowsHide: true,
        detached: process.platform !== "win32",
      });
    } catch (error) {
      rejectPromise(error instanceof Error ? error : new Error(String(error)));
      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const maxBytes = options.maxBufferBytes ?? 16 * 1024 * 1024;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateChild(child);
      rejectPromise(error);
    };

    const onAbort = (): void => {
      fail(abortReason(signal as AbortSignal));
    };

    const append = (target: Buffer[], chunk: Buffer, kind: "stdout" | "stderr"): void => {
      if (kind === "stdout") {
        stdoutBytes += chunk.length;
        if (stdoutBytes > maxBytes) {
          fail(new Error(`${command} stdout 超过 ${maxBytes} 字节限制`));
          return;
        }
      } else {
        stderrBytes += chunk.length;
        if (stderrBytes > maxBytes) {
          fail(new Error(`${command} stderr 超过 ${maxBytes} 字节限制`));
          return;
        }
      }
      target.push(chunk);
    };

    child.stdout?.on("data", (chunk: Buffer) => append(stdoutChunks, chunk, "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => append(stderrChunks, chunk, "stderr"));

    if (options.input !== undefined && child.stdin) {
      child.stdin.on("error", () => {
        // The child may close stdin early; surface the real exit code instead.
      });
      child.stdin.end(options.input);
    }

    if (options.timeoutMs !== undefined && options.timeoutMs > 0) {
      const timeoutMs = options.timeoutMs;
      timer = setTimeout(() => {
        fail(new ProcessTimeoutError(timeoutMs, `${command} 执行超时（超过 ${formatMs(timeoutMs)}）`));
      }, timeoutMs);
      timer.unref?.();
    }

    signal?.addEventListener("abort", onAbort, { once: true });

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectPromise(error);
    });

    child.once("close", (code, closeSignal) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise({
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        code,
        signal: closeSignal,
      });
    });
  });
}

/**
 * Run a command and resolve with raw stdout/stderr buffers (used for binary
 * streams such as PCM waveform extraction).
 */
export function runProcessBufferAsync(
  command: string,
  args: readonly string[],
  options: ProcessRunOptions = {},
): Promise<ProcessBufferResult> {
  return new Promise<ProcessBufferResult>((resolvePromise, rejectPromise) => {
    const signal = options.signal;
    if (signal?.aborted) {
      rejectPromise(abortReason(signal));
      return;
    }

    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(command, [...args], {
        cwd: options.cwd,
        env: options.env,
        stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        windowsHide: true,
        detached: process.platform !== "win32",
      });
    } catch (error) {
      rejectPromise(error instanceof Error ? error : new Error(String(error)));
      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const maxBytes = options.maxBufferBytes ?? 64 * 1024 * 1024;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateChild(child);
      rejectPromise(error);
    };

    const onAbort = (): void => {
      fail(abortReason(signal as AbortSignal));
    };

    const append = (target: Buffer[], chunk: Buffer, kind: "stdout" | "stderr"): void => {
      if (kind === "stdout") {
        stdoutBytes += chunk.length;
        if (stdoutBytes > maxBytes) {
          fail(new Error(`${command} stdout 超过 ${maxBytes} 字节限制`));
          return;
        }
      } else {
        stderrBytes += chunk.length;
        if (stderrBytes > maxBytes) {
          fail(new Error(`${command} stderr 超过 ${maxBytes} 字节限制`));
          return;
        }
      }
      target.push(chunk);
    };

    child.stdout?.on("data", (chunk: Buffer) => append(stdoutChunks, chunk, "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => append(stderrChunks, chunk, "stderr"));

    if (options.input !== undefined && child.stdin) {
      child.stdin.on("error", () => {
        // ignore early stdin close
      });
      child.stdin.end(options.input);
    }

    if (options.timeoutMs !== undefined && options.timeoutMs > 0) {
      const timeoutMs = options.timeoutMs;
      timer = setTimeout(() => {
        fail(new ProcessTimeoutError(timeoutMs, `${command} 执行超时（超过 ${formatMs(timeoutMs)}）`));
      }, timeoutMs);
      timer.unref?.();
    }

    signal?.addEventListener("abort", onAbort, { once: true });

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectPromise(error);
    });

    child.once("close", (code, closeSignal) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise({
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
        code,
        signal: closeSignal,
      });
    });
  });
}

/**
 * Await a promise, but reject immediately if the signal aborts. The listener is
 * always removed once the wrapped promise settles so long-lived AbortSignals
 * do not accumulate references.
 */
export function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(abortReason(signal));
  }
  return new Promise<T>((resolvePromise, rejectPromise) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      rejectPromise(abortReason(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolvePromise(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        rejectPromise(error);
      },
    );
  });
}
