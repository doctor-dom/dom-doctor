import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { figureKeyFromUrl, setNotebookMediaManifest, type MediaAsset } from "../../../src/lib/notebook-figures.ts";
import { renderNotebookProse, unwrapSingleParagraph } from "../../../src/lib/notebook-pipeline.ts";
import { nav } from "../../../src/lib/page-meta.ts";
import { remarkNotebook } from "../../../src/lib/remark-notebook.ts";
import { remarkNotebookImages } from "../../../src/lib/remark-notebook-images.ts";
import { parseEntry } from "../entry.ts";
import { plural, summaryLine } from "../report.ts";
import { displayPath, REPO_ROOT } from "../run.ts";
import type { EntryReview, ReviewResult } from "../types.ts";
import { figureManifest, siteAssets } from "./assets.ts";
import { absolutize, esc, renderPage, type Renderer } from "./templates.ts";

export const PREVIEW_DIR = path.join(REPO_ROOT, ".review");

const UI_CSS = `
.rv-bar,.rv-index{font:14px/1.5 system-ui,sans-serif;color:#1a1a1a;background:#fff}
.rv-bar{border-bottom:2px solid #1f4fd1;padding:8px 16px}
.rv-bar.rv-bad{border-bottom-color:#c2512a}
.rv-bar summary{cursor:pointer}
.rv-bar ul{margin:8px 0;padding-left:20px}
.rv-bar li{margin:6px 0}
.rv-bar p{margin:6px 0}
.rv-error{color:#b3261e;font-weight:700}
.rv-warning{color:#8a5a00;font-weight:700}
.rv-ok{color:#1d6b35;font-weight:700}
.rv-label{font:600 13px system-ui,sans-serif;text-align:center;margin:32px 0 8px;color:#555}
.rv-missing{display:block;border:1px dashed #b3261e;padding:12px;color:#b3261e}
.rv-index{max-width:60rem;margin:2rem auto;padding:0 1rem;background:transparent}
.rv-index table{border-collapse:collapse;width:100%}
.rv-index th,.rv-index td{text-align:left;padding:6px 10px;border-bottom:1px solid #ddd}
`;

let manifest: Record<string, MediaAsset> = {};

/** Swap figures that can't be shown for a placeholder so broken entries still render. */
const placeholderFigures: Plugin<[], Root> = () => (tree) => {
	visit(tree, "image", (node, index, parent) => {
		if (!parent || index === undefined || !node.alt?.trim()) return;
		let key: string | null = null;
		try {
			key = figureKeyFromUrl(node.url);
		} catch {}
		if (key && manifest[key]) return;
		const next = parent.children[index + 1];
		if (next?.type === "text") next.value = next.value.replace(/^\s*\{[^}]*\}/, "");
		(parent.children as unknown[])[index] = { type: "html", value: `<span class="rv-missing">Missing figure: ${esc(node.url)}</span>` };
	});
};

let bodyRenderer: Promise<{ render: (content: string, opts?: { fileURL?: URL }) => Promise<{ code: string }> }> | null = null;

function getBodyRenderer() {
	bodyRenderer ??= import("@astrojs/markdown-remark").then(({ createMarkdownProcessor }) =>
		createMarkdownProcessor({ remarkPlugins: [remarkNotebook, placeholderFigures, remarkNotebookImages] as any }),
	);
	return bodyRenderer;
}

function rendererFor(target: string): Renderer {
	const abs = path.join(REPO_ROOT, target);
	return {
		body: async (source) => (source.trim() ? (await (await getBodyRenderer()).render(source, { fileURL: pathToFileURL(abs) })).code : ""),
		prose: async (source, inline) => {
			if (typeof source !== "string" || !source.trim()) return "";
			const html = await renderNotebookProse(source.trim(), abs, placeholderFigures);
			return inline ? unwrapSingleParagraph(html) : html;
		},
	};
}

function status(entry: EntryReview): string {
	const errors = entry.findings.filter((f) => f.severity === "error").length;
	const warnings = entry.findings.length - errors;
	if (!entry.findings.length) return `<span class="rv-ok">No problems</span>`;
	return [errors && `<span class="rv-error">${plural(errors, "error")}</span>`, warnings && `<span class="rv-warning">${plural(warnings, "warning")}</span>`].filter(Boolean).join(", ");
}

function shell(current: string, main: string) {
	const links = nav.map((n) => `<a href="${n.href}"${n.key === current ? ' aria-current="page"' : ""}>${n.label}</a>`).join("");
	return `<div class="site-shell"><header class="site-header"><div class="site-title"><a href="/">dom.doctor</a></div><nav class="site-nav" aria-label="Primary">${links}</nav></header><main class="notebook-page">${main}</main></div>`;
}

function doc(title: string, css: string, body: string, js = "") {
	return `<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${css}${UI_CSS}</style></head><body>${body}${js ? `<script>\n${js}\n</script>` : ""}</body></html>\n`;
}

export async function renderPreview(entry: EntryReview, context: { profile?: Record<string, any>; indexHref?: string } = {}): Promise<string> {
	manifest = await figureManifest(entry.source.figures);
	setNotebookMediaManifest(manifest);
	const page = await renderPage(entry, rendererFor(entry.source.target), context);
	const notes = [...(entry.draft ? ["This is a draft and stays hidden on the live site until draft is false."] : []), ...page.notes];
	const items = entry.findings
		.map((f) => `<li><span class="rv-${f.severity}">${f.severity}</span> line ${f.line}${f.field && !f.rule.startsWith("field/") ? ` (${esc(f.field)})` : ""}: ${esc(f.message)}<br>Build: ${esc(f.effect)} Fix: ${esc(f.fix)}</li>`)
		.join("");
	const bar =
		`<details class="rv-bar${entry.findings.length ? " rv-bad" : ""}"${entry.findings.length ? " open" : ""}>` +
		`<summary>Mock-up of <strong>${esc(entry.file)}</strong>${entry.draft ? " (draft)" : ""} · ${status(entry)}${notes.length && !entry.findings.length ? ` · ${esc(notes.join(" "))}` : ""}</summary>` +
		(items ? `<ul>${items}</ul>${notes.map((n) => `<p>${esc(n)}</p>`).join("")}` : "") +
		(context.indexHref ? `<p><a href="${esc(context.indexHref)}">All mock-ups</a></p>` : "") +
		`</details>`;
	const extra = page.extra ? `<p class="rv-label">${esc(page.extra.label)}</p>${shell(page.extra.current, page.extra.main)}` : "";
	const { css, js } = siteAssets();
	return doc(`Mock-up: ${page.title}`, css, bar + absolutize(shell(page.current, page.main) + extra), js);
}

export function clearPreviews(dir = PREVIEW_DIR) {
	fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}

export async function writePreviews(result: ReviewResult, opts: { root?: string; dir?: string; only?: (e: EntryReview) => boolean } = {}) {
	const dir = opts.dir ?? PREVIEW_DIR;
	const root = opts.root ?? REPO_ROOT;
	clearPreviews(dir);
	if (!result.entries.length) return;
	fs.mkdirSync(dir, { recursive: true });

	const profileFile = path.join(root, "src/content/profile/index.md");
	const profile = fs.existsSync(profileFile) ? (parseEntry(fs.readFileSync(profileFile, "utf8")).data ?? {}) : {};
	const used = new Set<string>();
	const rows: string[] = [];

	for (const entry of result.entries) {
		let cell = esc(entry.file);
		const renderable = entry.collection !== "legend" && entry.collection !== "other" && (opts.only?.(entry) ?? true);
		if (renderable) {
			let rel = `${entry.collection}/${entry.source.name}.html`;
			for (let n = 2; used.has(rel.toLowerCase()); n += 1) rel = `${entry.collection}/${entry.source.name}-${n}.html`;
			used.add(rel.toLowerCase());
			const out = path.join(dir, rel);
			fs.mkdirSync(path.dirname(out), { recursive: true });
			const indexHref = "../".repeat(rel.split("/").length - 1) + "index.html";
			fs.writeFileSync(out, await renderPreview(entry, { profile, indexHref }));
			entry.preview = displayPath(out);
			cell = `<a href="${esc(encodeURI(rel))}">${cell}</a>`;
		}
		rows.push(`<tr><td>${cell}</td><td>${esc(entry.collection)}</td><td>${entry.draft ? "draft" : ""}</td><td>${status(entry)}</td></tr>`);
	}

	const index = path.join(dir, "index.html");
	fs.writeFileSync(
		index,
		doc("Entry review", "body{background:#faf8f4}", `<div class="rv-index"><h1>Entry review: <span class="${result.ok ? "rv-ok" : "rv-error"}">${result.ok ? "PASS" : "FAIL"}</span></h1><p>${esc(summaryLine(result))}</p><table><thead><tr><th>File</th><th>Collection</th><th></th><th>Result</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`),
	);
	result.preview = displayPath(index);
}
