import { createRoot } from "react-dom/client";
import { RenderHarness } from "./render/RenderHarness";

const container = document.getElementById("render-root");
if (!container) throw new Error("missing #render-root");
createRoot(container).render(<RenderHarness />);
