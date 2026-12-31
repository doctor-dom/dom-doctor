import fs from "node:fs";
import path from "node:path";
import { captureNotebookIssues, logNotebookSyntax, type NotebookIssue } from "./notebook-log.ts";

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
	attrRaw?: string;
	offset: number;
	source: string;
};

export class NotebookImageError extends Error {
	rule: string;

	constructor(message: string, rule = "figure/invalid-path") {
		super(message);
		this.name = "NotebookImageError";
		this.rule = rule;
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

let projectRoot: string | null = null;

/** Point figure resolution at another checkout, such as a git snapshot. */
export function setFiguresProjectRoot(root: string | null) {
	projectRoot = root;
}

export function contentRoot() {
	return path.resolve(projectRoot ?? process.cwd(), "src/content");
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
			logNotebookSyntax(file, snippet, `ignored figure token ${token}`, "dropped", { rule: "figure/unknown-attr", detail: token });
			continue;
		}
		const key = token.slice(0, eq).toLowerCase();
		const value = token.slice(eq + 1).replace(/^["']|["']$/g, "");
		if (key === "width") {
			const width = Number(value);
			if (!Number.isFinite(width) || width <= 0) {
				logNotebookSyntax(file, snippet, "width was not a positive number", `using ${COLUMN_LAYOUT_WIDTH}`, { rule: "figure/invalid-width", detail: value });
				continue;
			}
			attrs.width = Math.round(width);
		} else if (key === "align") {
			if (value === "left" || value === "center" || value === "right") {
				attrs.align = value;
			} else {
				logNotebookSyntax(file, snippet, `align ${value} is not left, center, or right`, "using center", { rule: "figure/invalid-align", detail: value });
			}
		} else {
			logNotebookSyntax(file, snippet, `ignored figure token ${key}`, "dropped", { rule: "figure/unknown-attr", detail: key });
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
			"figure/outside",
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
			"figure/wikilink",
		);
	}
	if (/^(https?:)?\/\//i.test(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
		throw new NotebookImageError(`${markdownFile}: remote image URLs are not used. Save the file in src/content/figures.`, "figure/remote");
	}
	if (trimmed.startsWith("/")) {
		throw new NotebookImageError(
			`${markdownFile}: root paths such as ${trimmed} are not used. Write ../figures/file.png.`,
			"figure/root-path",
		);
	}

	const from = path.resolve(projectRoot ?? process.cwd(), stripFileHash(markdownFile));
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
			"figure/wikilink",
		);
	}
	return scanFigureRefs(source, relFile);
}

function scanFigureRefs(source: string, relFile: string): FigureRef[] {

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
			attrRaw: match[3],
			offset: match.index,
			source: match[0],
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

export type FigureCheck = {
	offset: number;
	source: string;
	url: string;
	alt: string;
	attrs: FigureAttrs;
	abs?: string;
	key?: string;
	aspect?: number;
	/** Rule id of a problem that fails the build. */
	error?: string;
	issues: NotebookIssue[];
};

const aspectCache = new Map<string, Promise<number | null>>();

function readAspect(abs: string, stat: fs.Stats): Promise<number | null> {
	const cacheKey = `${abs}:${stat.size}:${stat.mtimeMs}`;
	let pending = aspectCache.get(cacheKey);
	if (!pending) {
		pending = import("sharp")
			.then(({ default: sharp }) => sharp(abs).metadata())
			.then((meta) => (meta.height || 1) / (meta.width || 1))
			.catch(() => null);
		aspectCache.set(cacheKey, pending);
	}
	return pending;
}

/** Windows ignores filename case, but the Linux deploy runner does not. */
function hasExactCase(key: string): boolean {
	let dir = figuresRoot();
	for (const part of key.split("/")) {
		if (!fs.readdirSync(dir).includes(part)) return false;
		dir = path.join(dir, part);
	}
	return true;
}

/** Run the build's figure checks on markdown source without writing media or logs. */
export async function checkNotebookFigures(source: string, markdownFile: string): Promise<FigureCheck[]> {
	const checks: FigureCheck[] = [];
	const wiki = WIKI_RE.exec(source);
	if (wiki) {
		checks.push({
			offset: wiki.index,
			source: wiki[0],
			url: "",
			alt: "",
			attrs: { align: "center" },
			error: "figure/wikilink",
			issues: [],
		});
	}

	const { result: refs } = captureNotebookIssues(() => scanFigureRefs(source, markdownFile));
	for (const ref of refs) {
		const { capture } = captureNotebookIssues(() => parseFigureAttrs(ref.attrRaw, markdownFile, ref.snippet));
		const check: FigureCheck = {
			offset: ref.offset,
			source: ref.source,
			url: ref.url,
			alt: ref.alt,
			attrs: ref.attrs,
			issues: capture.issues,
		};
		checks.push(check);
		if (!ref.alt.trim()) continue;

		try {
			Object.assign(check, resolveFigureUrl(ref.url, markdownFile, ref.snippet));
		} catch (error) {
			if (!(error instanceof NotebookImageError)) throw error;
			check.error = error.rule;
			continue;
		}
		const abs = check.abs as string;
		const key = check.key as string;
		const stat = fs.statSync(abs, { throwIfNoEntry: false });
		if (!stat || !hasExactCase(key)) {
			check.error = "figure/missing";
			continue;
		}
		if (stat.size > MAX_SOURCE_BYTES) {
			check.error = "figure/too-large";
			continue;
		}
		const ext = path.extname(abs).toLowerCase();
		if (!stat.isFile()) {
			check.error = "figure/unreadable";
			continue;
		}
		if (ext !== ".svg" && !RASTER_EXT.has(ext)) {
			check.error = "figure/unsupported";
			continue;
		}
		const aspect = await readAspect(abs, stat);
		if (aspect === null) check.error = "figure/unreadable";
		else check.aspect = aspect;
	}
	return checks;
}
