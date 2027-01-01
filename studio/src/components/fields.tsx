import { useEffect, useRef, useState, type ReactNode } from "react";

export function Field({ label, hint, children, inline }: { label: string; hint?: string; children: ReactNode; inline?: boolean }) {
  return (
    <label className={`field ${inline ? "field-inline" : ""}`} title={hint}>
      <span className="field-label">{label}</span>
      <span className="field-control">{children}</span>
    </label>
  );
}

export function TextField({
  label,
  value,
  onCommit,
  multiline,
  placeholder,
  disabled,
  hint,
  testId,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
  hint?: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState(value);
  // Enter commits then blurs; without this guard the blur commits the same
  // value again and the store records a second history transaction.
  const committedRef = useRef(value);
  useEffect(() => {
    committedRef.current = value;
    setDraft(value);
  }, [value]);
  const commit = () => {
    if (draft === committedRef.current) return;
    committedRef.current = draft;
    onCommit(draft);
  };
  return (
    <Field label={label} hint={hint}>
      {multiline ? (
        <textarea
          className="input"
          data-testid={testId}
          value={draft}
          rows={Math.min(8, Math.max(2, draft.split("\n").length))}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
      ) : (
        <input
          className="input"
          value={draft}
          placeholder={placeholder}
          disabled={disabled}
          data-testid={testId}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              commit();
              (e.target as HTMLInputElement).blur();
            }
            if (e.key === "Escape") setDraft(value);
          }}
        />
      )}
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 1,
  suffix,
  hint,
  testId,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const committedRef = useRef(value);
  useEffect(() => {
    committedRef.current = value;
    setDraft(String(value));
  }, [value]);
  const commit = () => {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min ?? -Number.MAX_SAFE_INTEGER, parsed));
    if (clamped === committedRef.current) {
      setDraft(String(clamped));
      return;
    }
    committedRef.current = clamped;
    onCommit(clamped);
    setDraft(String(clamped));
  };
  return (
    <Field label={label} hint={hint}>
      <span className="num-wrap">
        <input
          className="input"
          type="number"
          value={draft}
          step={step}
          min={min}
          max={max}
          data-testid={testId}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commit();
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        {suffix ? <span className="suffix">{suffix}</span> : null}
      </span>
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onCommit,
  hint,
  testId,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onCommit: (value: T) => void;
  hint?: string;
  testId?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <select className="input select" data-testid={testId} value={value} onChange={(e) => onCommit(e.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CheckboxField({
  label,
  checked,
  onCommit,
  hint,
}: {
  label: string;
  checked: boolean;
  onCommit: (value: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="field field-check" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onCommit(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function ColorField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const swatch = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#888888";
  return (
    <Field label={label}>
      <span className="color-wrap">
        <input
          type="color"
          aria-label={label}
          value={swatch}
          onChange={(e) => {
            setDraft(e.target.value);
            onCommit(e.target.value);
          }}
        />
        <input
          className="input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== value && /^#[0-9a-fA-F]{3,8}$/.test(draft)) onCommit(draft);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      </span>
    </Field>
  );
}

/** JSON textarea with Apply; reports parse errors inline without touching the spec. */
export function JsonField({
  label,
  value,
  onApply,
  rows = 5,
}: {
  label: string;
  value: unknown;
  onApply: (parsed: unknown) => void;
  rows?: number;
}) {
  const serialized = JSON.stringify(value, null, 2);
  const [draft, setDraft] = useState(serialized);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(serialized);
    setError(null);
  }, [serialized]);
  const dirty = draft !== serialized;
  return (
    <div className="field">
      <span className="field-label">
        {label} {dirty ? <em className="dirty-dot" title="未应用">●</em> : null}
      </span>
      <textarea
        className={`input code-input ${error ? "input-error" : ""}`}
        value={draft}
        rows={rows}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
      />
      {error ? <span className="error-text">{error}</span> : null}
      <span className="json-actions">
        <button
          type="button"
          className="btn btn-small btn-primary"
          disabled={!dirty}
          onClick={() => {
            try {
              const parsed = JSON.parse(draft) as unknown;
              setError(null);
              onApply(parsed);
            } catch (e) {
              setError(`JSON 解析失败: ${(e as Error).message}`);
            }
          }}
        >
          应用
        </button>
        <button type="button" className="btn btn-small" onClick={() => { setDraft(serialized); setError(null); }} disabled={!dirty}>
          还原
        </button>
      </span>
    </div>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="section">
      <header className="section-head">
        <h3>{title}</h3>
        {right}
      </header>
      <div className="section-body">{children}</div>
    </section>
  );
}
