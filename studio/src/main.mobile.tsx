import { createRoot } from "react-dom/client";
import catalog from "virtual:techshort-mobile-catalog";
import { App } from "./App";
import { setMobileCatalog } from "./mobile/catalog";
import "./styles.css";
import "./mobile/mobile.css";

setMobileCatalog(catalog);

const container = document.getElementById("root");
if (!container) throw new Error("missing #root");
createRoot(container).render(<App />);
