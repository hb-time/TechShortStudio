import { useEffect, useMemo, useRef, useState } from "react";
import { pick } from "../i18n";
import { useStudioSelector } from "../useStudio";

export interface PaletteAction {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({ actions, onClose }: { actions: PaletteAction[]; onClose: () => void }) {
  const lang = useStudioSelector((state) => state.lang);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((action) => `${action.label} ${action.group} ${action.hint ?? ""}`.toLowerCase().includes(q));
  }, [actions, query]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const run = (index: number) => {
    const action = filtered[index];
    if (!action) return;
    onClose();
    action.run();
  };
  return (
    <div className="modal-backdrop palette-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={pick(lang, "命令面板", "Command palette")}>
        <input
          ref={inputRef}
          className="input palette-input"
          placeholder={pick(lang, "输入命令、场景或动作…（↑↓ 选择，Enter 执行，Esc 关闭）", "Type a command… (↑↓, Enter, Esc)")}
          value={query}
          aria-label={pick(lang, "命令搜索", "Command search")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(filtered.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(active);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <div className="palette-list" role="listbox" ref={listRef}>
          {filtered.map((action, index) => (
            <button
              key={action.id}
              type="button"
              role="option"
              aria-selected={index === active}
              data-index={index}
              className={`palette-item ${index === active ? "is-active" : ""}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => run(index)}
            >
              <span className="palette-group">{action.group}</span>
              <span className="palette-label">{action.label}</span>
              {action.hint ? <span className="palette-hint">{action.hint}</span> : null}
            </button>
          ))}
          {filtered.length === 0 ? <div className="empty">{pick(lang, "没有匹配的命令", "No matching commands")}</div> : null}
        </div>
      </div>
    </div>
  );
}
