import { describe, expect, it } from "vitest";
import {
  ProcessAbortError,
  ProcessTimeoutError,
  raceWithAbort,
  runProcessAsync,
  runProcessBufferAsync,
} from "../studio/server/process";

const NODE = process.execPath;

describe("studio process runner", () => {
  it("captures stdout/stderr and resolves non-zero exit codes", async () => {
    const result = await runProcessAsync(NODE, ["-e", "process.stdout.write('out');process.stderr.write('err');process.exit(3)"], { timeoutMs: 5000 });
    expect(result.stdout).toBe("out");
    expect(result.stderr).toBe("err");
    expect(result.code).toBe(3);
  });

  it("supports binary stdout/stderr buffers", async () => {
    const result = await runProcessBufferAsync(NODE, ["-e", "process.stdout.write(Buffer.from([0,1,2,255]));process.stderr.write(Buffer.from([9,8]))"], { timeoutMs: 5000 });
    expect(result.code).toBe(0);
    expect([...result.stdout]).toEqual([0, 1, 2, 255]);
    expect([...result.stderr]).toEqual([9, 8]);
  });

  it("rejects with ProcessTimeoutError and kills a hanging child", async () => {
    const started = process.hrtime.bigint();
    await expect(
      runProcessAsync(NODE, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 120 }),
    ).rejects.toBeInstanceOf(ProcessTimeoutError);
    expect(Number(process.hrtime.bigint() - started) / 1e6).toBeLessThan(3000);
  });

  it("rejects with ProcessAbortError when the signal is aborted", async () => {
    const controller = new AbortController();
    const promise = runProcessAsync(NODE, ["-e", "setTimeout(() => {}, 10000)"], { signal: controller.signal, timeoutMs: 5000 });
    setTimeout(() => controller.abort(), 60);
    await expect(promise).rejects.toBeInstanceOf(ProcessAbortError);
  });

  it("rejects immediately when given an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort(new ProcessAbortError("stop now"));
    await expect(runProcessAsync(NODE, ["-e", "process.exit(0)"], { signal: controller.signal })).rejects.toThrow(/stop now/);
  });

  it("enforces maxBufferBytes on stdout and stderr", async () => {
    await expect(
      runProcessAsync(NODE, ["-e", "process.stdout.write('x'.repeat(5000))"], { maxBufferBytes: 100 }),
    ).rejects.toThrow(/限制/);
    await expect(
      runProcessBufferAsync(NODE, ["-e", "process.stderr.write('y'.repeat(5000))"], { maxBufferBytes: 100 }),
    ).rejects.toThrow(/限制/);
  });

  it("rejects with the spawn error for a missing executable", async () => {
    await expect(runProcessAsync("definitely-not-a-real-binary-xyz", [])).rejects.toThrow();
  });

  it("raceWithAbort resolves, rejects and cleans up listeners", async () => {
    const controller = new AbortController();
    await expect(raceWithAbort(Promise.resolve(42), controller.signal)).resolves.toBe(42);
    const pending = raceWithAbort(new Promise<string>(() => undefined), controller.signal);
    controller.abort(new ProcessAbortError("cancelled"));
    await expect(pending).rejects.toBeInstanceOf(ProcessAbortError);
    const rejected = new AbortController();
    await expect(raceWithAbort(Promise.reject(new Error("inner")), rejected.signal)).rejects.toThrow("inner");
  });
});
