import fs from "node:fs";
import path from "node:path";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Html, Root, RootContent } from "mdast";
import { remarkNotebook } from "../src/lib/remark-notebook.ts";
import { remarkNotebookImages } from "../src/lib/remark-notebook-images.ts";
import { publishNotebookFigures } from "../src/lib/notebook-figures.ts";
import { resetNotebookSyntaxLog } from "../src/lib/notebook-log.ts";
import { loadPenLegend, resetPenLegendCache } from "../src/lib/notebook-legend.ts";

type Specimen = {
	title: string;
	markdown: string;
	file?: string;
};

const specimens: Specimen[] = [
	{
		title: "Typed body",
		markdown: "Ordinary paragraph with **bold** and [a link](https://example.com).",
	},
	{
		title: "Strike (default pen)",
		markdown: "Today I ~~might delay~~ shipping.",
	},
	{
		title: "Strike (legend red)",
		markdown: "Today I ~~red might delay~~ shipping.",
	},
	{
		title: "Strike (raw hex)",
		markdown: "Today I ~~#c2512a might delay~~ shipping.",
	},
	{
		title: "Handwritten (default)",
		markdown: "Today I ++shipped++ the scaffold.",
	},
	{
		title: "Handwritten (legend blue)",
		markdown: "Today I ++blue shipped++ the scaffold.",
	},
	{
		title: "Handwritten (raw hex)",
		markdown: "Today I ++#1f4fd1 shipped++ the scaffold.",
	},
	{
		title: "Inline arrow note",
		markdown: "Add live^((check the URL when deployed)) in front matter.",
	},
	{
		title: "Inline arrow (red pen)",
		markdown: "Swap this file^((red replace the example when ready)) soon.",
	},
	{
		title: "Inline arrow (hex pen)",
		markdown: "Swap this file^((#c2512a replace the example when ready)) soon.",
	},
	{
		title: "Split margin (pending caret)",
		markdown: "Add `live`^((#url)) in front matter.",
	},
	{
		title: "Split margin (after fill)",
		markdown: "Add `live`^((#url)) in front matter.\n\nMargin[url]: blue check the URL when deployed",
	},
	{
		title: "Two arrows in one paragraph",
		markdown:
			"Ship on workers.dev^((#preview)) first, then attach the apex^((#apex)) after DNS is clear.\n\nMargin[preview]: red keep this URL for collaborators\n\nMargin[apex]: blue wait until the A record is free",
	},
	{
		title: "Hanging margin (no arrow)",
		markdown: "Margin: red canonical code stays on GitHub",
	},
	{
		title: "Bad hex (soft error)",
		markdown: "Today I ++#c2512 shipped++ the scaffold.",
	},
	{
		title: "Figure (column, centered)",
		file: "src/content/notes/example-journal-entry.md",
		markdown: "![Syntax specimen](../figures/syntax-specimen.png){width=480 align=center}",
	},
	{
		title: "Figure with empty alt (omitted)",
		file: "src/content/notes/example-journal-entry.md",
		markdown: "![](../figures/syntax-specimen.png)",
	},
];

function collectHtml(tree: Root): string {
	const parts: string[] = [];
	const walk = (nodes: RootContent[]) => {
		for (const node of nodes) {
			if (node.type === "html") {
				parts.push((node as Html).value);
			} else if ("children" in node && Array.isArray(node.children)) {
				walk(node.children as RootContent[]);
			}
		}
	};
	walk(tree.children);
	return parts.join("\n");
}

function renderMarkdown(markdown: string, file = "docs/syntax-specimen.md"): string {
	const processor = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkNotebook)
		.use(remarkNotebookImages);
	const tree = processor.runSync(processor.parse(markdown), {
		path: path.join(process.cwd(), file),
	});
	return collectHtml(tree as Root);
}

function escHtml(s: string) {
	return s
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function layoutSection(spec: Specimen) {
	const html = renderMarkdown(spec.markdown, spec.file);
	return `    <section>
      <h2>${escHtml(spec.title)}</h2>
      <h3>Markdown</h3>
      <pre class="src">${escHtml(spec.markdown)}</pre>
      <h3>After remark-notebook</h3>
      <pre class="out">${escHtml(html || "(no html nodes)")}</pre>
      <h3>Browser layout (sidenotes.ts)</h3>
      <p class="hint">Notes with a caret are hoisted into <code>.sidenote-gutter</code>; arrows are <code>path</code> elements in <code>.sidenote-arrows</code> with <code>stroke</code> and marker fill set to the note's <code>--pen</code> / <code>data-pen</code> hex.</p>
    </section>`;
}

async function main() {
	resetNotebookSyntaxLog();
	resetPenLegendCache();
	loadPenLegend();
	await publishNotebookFigures();

	const body = specimens.map(layoutSection).join("\n");
	const logPath = path.join(process.cwd(), "logs/notebook-syntax.log");
	const logBlock = fs.existsSync(logPath)
		? `<section><h2>notebook-syntax.log (this run)</h2><pre class="log">${escHtml(fs.readFileSync(logPath, "utf8"))}</pre></section>`
		: "";

	const page = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>dom.doctor notebook syntax</title>
  <style>
    :root { --paper: #faf8f4; --ink: #1a1a1a; --muted: #555; }
    body { font-family: system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; background: var(--paper); color: var(--ink); line-height: 1.5; }
    h1 { font-size: 1.5rem; }
    h2 { margin-top: 2rem; font-size: 1.15rem; border-top: 1px solid #cfc4b2; padding-top: 1rem; }
    h3 { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 0.35rem; }
    pre { background: #fff; border: 1px solid #cfc4b2; padding: 0.75rem 1rem; overflow-x: auto; font-size: 0.85rem; white-space: pre-wrap; word-break: break-word; }
    pre.src { font-family: ui-monospace, monospace; }
    pre.out { font-family: ui-monospace, monospace; color: #1f4fd1; }
    .hint { font-size: 0.9rem; color: var(--muted); }
    p { margin: 0 0 0.75rem; }
  </style>
</head>
<body>
  <h1>Notebook markdown → HTML</h1>
  <p>Generated by <code>npm run generate:syntax</code>. Pen names come from <code>src/content/legend.md</code>. Open this file in a browser; it is not deployed as a route.</p>
${body}
${logBlock}
</body>
</html>
`;

	const outPath = path.join(process.cwd(), "docs/notebook-syntax.html");
	fs.mkdirSync(path.dirname(outPath), { recursive: true });
	fs.writeFileSync(outPath, page, "utf8");
	console.log(`Wrote ${outPath}`);
}

await main();