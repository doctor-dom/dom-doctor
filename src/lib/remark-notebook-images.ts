import type { Html, Image, Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { VFile } from "vfile";
import { logNotebookSyntax } from "./notebook-log.ts";
import {
	figureHtml,
	figureKeyFromUrl,
	layoutWidthFor,
	lookupNotebookMedia,
	parseFigureAttrs,
	stripFileHash,
	type FigureAlign,
} from "./notebook-figures.ts";

function filePath(file?: VFile) {
	if (!file?.path) return "(unknown)";
	const cwd = process.cwd().replace(/\\/g, "/");
	const norm = file.path.replace(/\\/g, "/");
	return norm.startsWith(cwd) ? norm.slice(cwd.length + 1) : norm;
}

function isAttrsText(value: string) {
	return /^\s*\{[^}]*\}\s*$/.test(value);
}

function consumeAttrs(children: Root["children"][number][] | undefined, index: number) {
	if (!children) return { raw: undefined as string | undefined, consumed: 0 };
	const next = children[index + 1];
	if (next?.type === "text" && isAttrsText(next.value)) {
		return { raw: next.value.trim(), consumed: 1 };
	}
	if (next?.type === "text" && next.value.trimStart().startsWith("{")) {
		const match = /^\s*(\{[^}]*\})/.exec(next.value);
		if (match) {
			next.value = next.value.slice(match[0].length);
			return { raw: match[1], consumed: 0 };
		}
	}
	return { raw: undefined, consumed: 0 };
}

function imageToFigure(image: Image, markdownFile: string, attrRaw: string | undefined): Html | null {
	const snippet = `![${image.alt ?? ""}](${image.url})${attrRaw ?? ""}`;
	if (!image.alt?.trim()) {
		logNotebookSyntax(markdownFile, snippet, "image alt was empty", "omitted");
		return null;
	}

	const attrs = parseFigureAttrs(attrRaw, markdownFile, snippet);
	const key = figureKeyFromUrl(image.url);
	if (!key) {
		throw new Error(
			`${markdownFile}: ${snippet} must point at src/content/figures with a relative path such as ../figures/file.png.`,
		);
	}
	const asset = lookupNotebookMedia(key);
	if (!asset) {
		throw new Error(`${markdownFile}: ${key} was not published under /media. Save it in src/content/figures.`);
	}

	const layoutWidth = layoutWidthFor(attrs);
	const layoutHeight = Math.max(1, Math.round(layoutWidth * asset.aspect));
	return {
		type: "html",
		value: figureHtml({
			src: asset.src,
			alt: image.alt.trim(),
			layoutWidth,
			layoutHeight,
			align: attrs.align as FigureAlign,
		}),
	};
}

export const remarkNotebookImages: Plugin<[], Root> = () => (tree, file) => {
	const markdownFile = stripFileHash(filePath(file));

	visit(tree, "paragraph", (node, index, parent) => {
		if (!parent || index === undefined) return;
		const children = node.children;
		const onlyWhitespaceAndImage =
			children.length > 0 &&
			children.every((child, i) => {
				if (child.type === "image") return true;
				if (child.type === "text" && (i > 0 && children[i - 1]?.type === "image") && isAttrsText(child.value)) {
					return true;
				}
				if (child.type === "text" && !child.value.trim()) return true;
				return false;
			});

		if (!onlyWhitespaceAndImage) return;

		const image = children.find((child) => child.type === "image") as Image | undefined;
		if (!image) return;
		const imageIndex = children.indexOf(image);
		const { raw } = consumeAttrs(children, imageIndex);
		const html = imageToFigure(image, markdownFile, raw);
		if (!html) {
			parent.children.splice(index, 1);
			return;
		}
		parent.children[index] = html;
	});

	visit(tree, "image", (node, index, parent) => {
		if (!parent || index === undefined) return;
		if (parent.type === "paragraph") return;
		const { raw, consumed } = consumeAttrs(parent.children as Root["children"], index);
		const html = imageToFigure(node, markdownFile, raw);
		if (!html) {
			parent.children.splice(index, 1 + consumed);
			return;
		}
		parent.children.splice(index, 1 + consumed, html);
	});
};
