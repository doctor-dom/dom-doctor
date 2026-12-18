import fs from "node:fs";
import path from "node:path";
import { logNotebookSyntax } from "./notebook-log.ts";

export const COLUMN_LAYOUT_WIDTH = 864;
export const MAX_FILE_WIDTH = 1800;
export const WEBP_QUALITY = 80;
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
export const BYTE_BUDGET = 200 * 1024;

export type FigureAlign = "left" | "center" | "right";

export type MediaAsset = {
	src: string;
	aspect: number;
};

export type FigureAttrs = {
	width?: number;
	align: FigureAlign;
};

type FigureRef = {
	markdownFile: string;
	url: string;
	alt: string;
	attrs: FigureAttrs;
	snippet: string;
};

export class NotebookImageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "NotebookImageError";
	}
}

const IMAGE_RE = /!\[([^\]]*)\]\((<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\)(\{[^}]*\})?/g;
const WIKI_RE = /!\[\[[^\]]+\]\]/;
const RASTER_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

let manifest: Record<string, MediaAsset> = {};

export function setNotebookMediaManifest(next: Record<string, MediaAsset>) {
	manifest = next;
}

export function getNotebookMediaManifest() {
	return manifest;
}

function loadManifestFromDisk(): Record<string, MediaAsset> {
	const file = path.join(mediaRoot(), "manifest.json");
	if (!fs.existsSync(file)) return {};
	try {
		return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, MediaAsset>;
	} catch {
		return {};
	}
}

export function lookupNotebookMedia(key: string): MediaAsset | undefined {
	if (manifest[key]) return manifest[key];
	const disk = loadManifestFromDisk();
	if (disk[key]) {
		manifest = { ...manifest, ...disk };
		return disk[key];
	}
	return undefined;
}

export function contentRoot() {
	return path.resolve(process.cwd(), "src/content");
}

export function figuresRoot() {
	return path.resolve(contentRoot(), "figures");
}

export function mediaRoot() {
	return path.resolve(process.cwd(), "public/media");
}

export function stripFileHash(file: string) {
	return file.split("#")[0] || file;
}

export function parseFigureAttrs(raw: string | undefined, file: string, snippet: string): FigureAttrs {
	const attrs: FigureAttrs = { align: "center" };
	if (!raw) return attrs;
	const body = raw.replace(/^\{/, "").replace(/\}$/, "").trim();
	if (!body) return attrs;

	for (const token of body.split(/\s+/)) {
		const eq = token.indexOf("=");
		if (eq < 1) {
			logNotebookSyntax(file, snippet, `ignored figure token ${token}`, "dropped");
			continue;
		}
		const key = token.slice(0, eq).toLowerCase();
		const value = token.slice(eq + 1).replace(/^["']|["']$/g, "");
		if (key === "width") {
			const width = Number(value);
			if (!Number.isFinite(width) || width <= 0) {
				logNotebookSyntax(file, snippet, "width was not a positive number", `using ${COLUMN_LAYOUT_WIDTH}`);
				continue;
			}
			attrs.width = Math.round(width);
		} else if (key === "align") {
			if (value === "left" || value === "center" || value === "right") {
				attrs.align = value;
			} else {
				logNotebookSyntax(file, snippet, `align ${value} is not left, center, or right`, "using center");
			}
		} else {
			logNotebookSyntax(file, snippet, `ignored figure token ${key}`, "dropped");
		}
	}
	return attrs;
}

export function layoutWidthFor(attrs: FigureAttrs) {
	return Math.min(attrs.width ?? COLUMN_LAYOUT_WIDTH, COLUMN_LAYOUT_WIDTH);
}

function assertInsideFigures(abs: string) {
	const root = figuresRoot();
	const rel = path.relative(root, abs);
	if (rel.startsWith("..") || path.isAbsolute(rel)) {
		throw new NotebookImageError(
			`${abs} is outside src/content/figures. Use a path such as ../figures/file.png from the markdown file.`,
		);
	}
	return rel.replace(/\\/g, "/");
}

export function figureKeyFromUrl(url: string) {
	const trimmed = url.replace(/^<|>$/g, "").trim().replace(/\\/g, "/");
	const marker = "/figures/";
	const index = trimmed.indexOf(marker);
	if (index >= 0) return decodeURIComponent(trimmed.slice(index + marker.length));
	return null;
}

export function resolveFigureUrl(url: string, markdownFile: string, snippet: string) {
	const trimmed = url.replace(/^<|>$/g, "").trim();
	if (!trimmed) {
		throw new NotebookImageError(`${markdownFile}: empty image path in ${snippet}`);
	}
	if (trimmed.includes("[[") || trimmed.includes("]]")) {
		throw new NotebookImageError(
			`${markdownFile}: Obsidian wikilink images are not used. Write ![alt](../figures/file.png).`,
		);
	}
	if (/^(https?:)?\/\//i.test(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
		throw new NotebookImageError(`${markdownFile}: remote image URLs are not used. Save the file in src/content/figures.`);
	}
	if (trimmed.startsWith("/")) {
		throw new NotebookImageError(
			`${markdownFile}: root paths such as ${trimmed} are not used. Write ../figures/file.png.`,
		);
	}

	const from = path.resolve(process.cwd(), stripFileHash(markdownFile));
	const abs = path.resolve(path.dirname(from), trimmed);
	const key = assertInsideFigures(abs);
	return { abs, key };
}

export function figureHtml(opts: {
	src: string;
	alt: string;
	layoutWidth: number;
	layoutHeight: number;
	align: FigureAlign;
}) {
	const alt = escapeHtml(opts.alt);
	return `<figure class="notebook-figure is-${opts.align}"><img src="${escapeAttr(opts.src)}" alt="${alt}" width="${opts.layoutWidth}" height="${opts.layoutHeight}" /><figcaption>${alt}</figcaption></figure>`;
}

function escapeHtml(input: string) {
	return input
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function escapeAttr(input: string) {
	return escapeHtml(input);
}

function walkMarkdown(dir: string, out: string[] = []) {
	if (!fs.existsSync(dir)) return out;
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		const next = path.join(dir, ent.name);
		if (ent.isDirectory()) walkMarkdown(next, out);
		else if (/\.mdx?$/i.test(ent.name)) out.push(next);
	}
	return out;
}

function scanMarkdownFile(absFile: string): FigureRef[] {
	const relFile = path.relative(process.cwd(), absFile).replace(/\\/g, "/");
	const source = fs.readFileSync(absFile, "utf8");
	if (WIKI_RE.test(source)) {
		throw new NotebookImageError(
			`${relFile}: Obsidian wikilink images are not used. Write ![alt](../figures/file.png).`,
		);
	}

	const refs: FigureRef[] = [];
	IMAGE_RE.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = IMAGE_RE.exec(source))) {
		const alt = match[1] ?? "";
		const rawUrl = (match[2] ?? "").replace(/^<|>$/g, "");
		const snippet = match[0].replace(/\s+/g, " ").slice(0, 80);
		refs.push({
			markdownFile: relFile,
			url: rawUrl,
			alt,
			attrs: parseFigureAttrs(match[3], relFile, snippet),
			snippet,
		});
	}
	return refs;
}

async function publishOne(
	abs: string,
	key: string,
	fileWidth: number,
	sharp: typeof import("sharp"),
): Promise<MediaAsset> {
	const stat = fs.statSync(abs);
	if (stat.size > MAX_SOURCE_BYTES) {
		throw new NotebookImageError(
			`${key} is larger than 25 MiB (${stat.size} bytes). Worker static assets must stay at or under 25 MiB.`,
		);
	}

	const ext = path.extname(abs).toLowerCase();
	const destRel = ext === ".svg" ? key : key.replace(/\.[^.]+$/, ".webp");
	const destAbs = path.join(mediaRoot(), destRel);
	fs.mkdirSync(path.dirname(destAbs), { recursive: true });

	const meta = await sharp(abs).metadata();
	const sourceWidth = meta.width || 1;
	const sourceHeight = meta.height || 1;
	const aspect = sourceHeight / sourceWidth;

	if (ext === ".svg") {
		fs.copyFileSync(abs, destAbs);
		return { src: `/media/${destRel.replace(/\\/g, "/")}`, aspect };
	}

	if (!RASTER_EXT.has(ext)) {
		throw new NotebookImageError(`${key}: use png, jpeg, webp, gif, or svg.`);
	}

	const targetWidth = Math.min(fileWidth, sourceWidth, MAX_FILE_WIDTH);
	const buffer = await sharp(abs)
		.resize({ width: targetWidth, withoutEnlargement: true })
		.webp({ quality: WEBP_QUALITY })
		.toBuffer();

	if (buffer.byteLength > BYTE_BUDGET) {
		logNotebookSyntax(
			key,
			path.basename(abs),
			`encoded WebP is ${buffer.byteLength} bytes (budget ${BYTE_BUDGET})`,
			"deployed as encoded",
		);
	}

	fs.writeFileSync(destAbs, buffer);
	return { src: `/media/${destRel.replace(/\\/g, "/")}`, aspect };
}

export async function publishNotebookFigures() {
	const next: Record<string, MediaAsset> = {};
	const needed = new Map<string, { abs: string; fileWidth: number }>();
	const files = walkMarkdown(contentRoot());

	for (const file of files) {
		for (const ref of scanMarkdownFile(file)) {
			if (!ref.alt.trim()) continue;
			const { abs, key } = resolveFigureUrl(ref.url, ref.markdownFile, ref.snippet);
			if (!fs.existsSync(abs)) {
				throw new NotebookImageError(`${ref.markdownFile}: missing ${key} for ${ref.snippet}`);
			}
			const fileWidth = Math.min(layoutWidthFor(ref.attrs) * 2, MAX_FILE_WIDTH);
			const prev = needed.get(key);
			if (!prev || fileWidth > prev.fileWidth) {
				needed.set(key, { abs, fileWidth });
			}
		}
	}

	if (needed.size > 0) {
		const sharp = (await import("sharp")).default;
		for (const [key, item] of needed) {
			next[key] = await publishOne(item.abs, key, item.fileWidth, sharp);
		}
	}

	const dest = mediaRoot();
	if (fs.existsSync(dest)) {
		fs.writeFileSync(path.join(dest, "manifest.json"), `${JSON.stringify(next, null, 2)}\n`, "utf8");
	} else if (needed.size > 0) {
		fs.mkdirSync(dest, { recursive: true });
		fs.writeFileSync(path.join(dest, "manifest.json"), `${JSON.stringify(next, null, 2)}\n`, "utf8");
	}

	setNotebookMediaManifest(next);
	return next;
}

export function notebookMediaVitePlugin() {
	return {
		name: "notebook-media-manifest",
		resolveId(id: string) {
			if (id === "virtual:notebook-media") return "\0virtual:notebook-media";
			return undefined;
		},
		load(id: string) {
			if (id === "\0virtual:notebook-media") {
				return `export default ${JSON.stringify(getNotebookMediaManifest())};`;
			}
			return undefined;
		},
	};
}
