import "./notebook-media-bootstrap.ts";
import legendSource from "../content/legend.md?raw";
import { loadPenLegend } from "./notebook-legend.ts";
import { renderNotebookProse } from "./notebook-pipeline.ts";

export { unwrapSingleParagraph } from "./notebook-pipeline.ts";

export async function renderNotebookMarkdown(source: string, file = "(yaml)"): Promise<string> {
	const text = source.trim();
	if (!text) return "";

	loadPenLegend(legendSource);
	return renderNotebookProse(text, file);
}
