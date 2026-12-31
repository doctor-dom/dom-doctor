import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type Plugin } from "unified";
import type { Root } from "mdast";
import { VFile } from "vfile";
import { remarkNotebook } from "./remark-notebook.ts";
import { remarkNotebookImages } from "./remark-notebook-images.ts";

/** Render already-trimmed prose. The pen legend must be loaded first. */
export async function renderNotebookProse(text: string, file: string, beforeImages?: Plugin<[], Root>): Promise<string> {
	const vfile = new VFile({ path: file, value: text });
	const processor = unified().use(remarkParse).use(remarkGfm).use(remarkNotebook);
	if (beforeImages) processor.use(beforeImages);
	const result = await processor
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
