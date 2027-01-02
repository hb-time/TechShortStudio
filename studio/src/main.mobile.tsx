import { createRoot } from "react-dom/client";
import catalog from "virtual:techshort-mobile-catalog";
import { App } from "./App";
import { setMobileCatalog } from "./mobile/catalog";
import { installMobileDownloadBridge } from "./mobile/downloads";
import { enableMobileHostMode } from "./mobile/mode";
import "./styles.css";
import "./mobile/mobile.css";

enableMobileHostMode();
installMobileDownloadBridge();
setMobileCatalog(catalog);

const container = document.getElementById("root");
if (!container) throw new Error("missing #root");
createRoot(container).render(<App />);
