import virtualManifest from "virtual:notebook-media";
import { setNotebookMediaManifest, type MediaAsset } from "./notebook-figures.ts";

setNotebookMediaManifest(virtualManifest as Record<string, MediaAsset>);
