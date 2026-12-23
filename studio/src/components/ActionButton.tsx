import { pick } from "../i18n";
import { useStudioSelector, useStudioStore } from "../useStudio";

const BUTTONS: { kind: "text" | "node" | "shape" | "annotation" | "image"; zh: string; en: string }[] = [
  { kind: "text", zh: "+ 文本", en: "+ Text" },
  { kind: "node", zh: "+ 节点", en: "+ Node" },
  { kind: "shape", zh: "+ 形状", en: "+ Shape" },
  { kind: "annotation", zh: "+ 标注", en: "+ Annotation" },
  { kind: "image", zh: "+ 图片", en: "+ Image" },
];

export function ActionButton({ kind, small }: { kind: "text" | "node" | "shape" | "annotation" | "image"; small?: boolean }) {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const hasSpec = useStudioSelector((state) => Boolean(state.spec));
  const meta = BUTTONS.find((button) => button.kind === kind);
  if (!meta) return null;
  return (
    <button
      type="button"
      className={`btn ${small ? "btn-small" : ""}`}
      disabled={!hasSpec}
      onClick={() => store.addElement(kind)}
      title={pick(lang, `向当前场景添加${meta.zh.replace("+ ", "")}元素`, `Add ${meta.en.replace("+ ", "")} element`)}
    >
      {pick(lang, meta.zh, meta.en)}
    </button>
  );
}
