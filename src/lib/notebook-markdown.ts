import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { VFile } from "vfile";
import "./notebook-media-bootstrap.ts";
import legendSource from "../content/legend.md?raw";
import { loadPenLegend } from "./notebook-legend.ts";
import { remarkNotebook } from "./remark-notebook.ts";
import { remarkNotebookImages } from "./remark-notebook-images.ts";

export async function renderNotebookMarkdown(source: string, file = "(yaml)"): Promise<string> {
	const text = source.trim();
	if (!text) return "";

	loadPenLegend(legendSource);

	const vfile = new VFile({ path: file, value: text });
	const result = await unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkNotebook)
		.use(remarkNotebookImages)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true })
		.process(vfile);

	return String(result);
}

/** Drop a single wrapping `<p>` so YAML can sit inside another paragraph or `.meta`. */
export function unwrapSingleParagraph(html: string): string {
	const trimmed = html.trim();
	const match = /^<p>([\s\S]*)<\/p>$/.exec(trimmed);
	if (!match) return trimmed;
	if (/<p[ >]/i.test(match[1])) return trimmed;
	return match[1];
}