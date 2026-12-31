import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { MAX_FILE_WIDTH, WEBP_QUALITY, type FigureCheck, type MediaAsset } from "../../../src/lib/notebook-figures.ts";
import { REPO_ROOT } from "../run.ts";

let cached: { css: string; js: string } | null = null;

function fontFace(pkg: string, variant: string): string {
	const dir = path.join(REPO_ROOT, "node_modules", pkg);
	const css = fs.readFileSync(path.join(dir, `latin-${variant}.css`), "utf8");
	return css.replace(/src:[^;]+;/, (src) => {
		const file = /url\(([^)]+\.woff2)\)/.exec(src)?.[1];
		if (!file) return src;
		const data = fs.readFileSync(path.join(dir, file)).toString("base64");
		return `src: url(data:font/woff2;base64,${data}) format('woff2');`;
	});
}

export function siteAssets() {
	if (cached) return cached;
	const css = fs
		.readFileSync(path.join(REPO_ROOT, "src/styles/notebook.css"), "utf8")
		.replace(/@import\s+"(@fontsource\/[\w-]+)\/([\w-]+)\.css";/g, (_, pkg, variant) => fontFace(pkg, variant));
	const ts = fs.readFileSync(path.join(REPO_ROOT, "src/scripts/sidenotes.ts"), "utf8");
	const js = stripTypeScriptTypes(ts).replace(/^export /gm, "");
	cached = { css, js };
	return cached;
}

const images = new Map<string, Promise<string>>();

async function encode(abs: string): Promise<string> {
	if (path.extname(abs).toLowerCase() === ".svg") return `data:image/svg+xml;base64,${fs.readFileSync(abs).toString("base64")}`;
	const { default: sharp } = await import("sharp");
	const buffer = await sharp(abs).resize({ width: MAX_FILE_WIDTH, withoutEnlargement: true }).webp({ quality: WEBP_QUALITY }).toBuffer();
	return `data:image/webp;base64,${buffer.toString("base64")}`;
}

export async function figureManifest(figures: FigureCheck[]): Promise<Record<string, MediaAsset>> {
	const manifest: Record<string, MediaAsset> = {};
	for (const fig of figures) {
		if (fig.error || !fig.abs || !fig.key || fig.aspect === undefined) continue;
		let src = images.get(fig.abs);
		if (!src) images.set(fig.abs, (src = encode(fig.abs)));
		manifest[fig.key] = { src: await src, aspect: fig.aspect };
	}
	return manifest;
}
