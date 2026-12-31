import type { Delete, Html, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { VFile } from "vfile";
import {
	loadPenLegend,
	parsePenPrefix,
	penStyle,
	type PenLegend,
} from "./notebook-legend.ts";
import { logNotebookSyntax, recordNotebookMark } from "./notebook-log.ts";

/** `++ink++`, `^((note))`, `^((#id))`. Avoid `[]`/`{}` so Markdown/Astro do not eat the marker. */
const INLINE = /\+\+([^+]+)\+\+|\^\(\(#([A-Za-z][\w-]*)\)\)|\^\(\(([\s\S]+?)\)\)/g;
const HEX_ID_RE = /^[0-9a-fA-F]{6}$/;

type At = { line?: number; column?: number };

/** Source positions of generated nodes, kept off the nodes themselves. */
const positions = new WeakMap<object, At>();

function at(node: { position?: { start: { line: number; column: number } } }): At {
	const start = node.position?.start;
	if (start) return { line: start.line, column: start.column };
	return positions.get(node) ?? {};
}

function offsetAt(base: At, value: string, offset: number): At {
	if (base.line === undefined) return base;
	const before = value.slice(0, offset);
	const lastBreak = before.lastIndexOf("\n");
	if (lastBreak < 0) return { line: base.line, column: (base.column ?? 1) + offset };
	return { line: base.line + before.split("\n").length - 1, column: offset - lastBreak };
}

type Ctx = {
	legend: PenLegend;
	file: string;
	filledSidenoteIds: Set<string>;
};

function filePath(file?: VFile) {
	if (!file?.path) return "(unknown)";
	const cwd = process.cwd().replace(/\\/g, "/");
	const norm = file.path.replace(/\\/g, "/");
	return norm.startsWith(cwd) ? norm.slice(cwd.length + 1) : norm;
}

export const remarkNotebook: Plugin<[], Root> = () => (tree, file) => {
	const legend = loadPenLegend();
	const ctx: Ctx = {
		legend,
		file: filePath(file),
		filledSidenoteIds: new Set(),
	};
	let autoId = 0;

	visit(tree, (node) => {
		if (!("children" in node) || !Array.isArray(node.children)) return;
		if (
			node.type === "paragraph" ||
			node.type === "heading" ||
			node.type === "emphasis" ||
			node.type === "strong"
		) {
			node.children = rewritePhrasing(node.children as PhrasingContent[], ctx, () => {
				autoId += 1;
				return `sn-${autoId}`;
			});
		}
	});

	visit(tree, "delete", (node: Delete, index, parent) => {
		if (!parent || index === undefined) return;
		const raw = phrasingToText(node.children as PhrasingContent[]);
		const snippet = `~~${raw}~~`;
		const where = at(node);
		const { text, hex, token } = parsePenPrefix(raw, legend, ctx.file, snippet, where);
		if (!text.trim()) {
			logNotebookSyntax(ctx.file, snippet, "strike had no text", "omitted", { ...where, rule: "mark/empty" });
			parent.children.splice(index, 1);
			return index;
		}
		recordNotebookMark({ kind: "strike", text, pen: hex, penToken: token, ...where });
		parent.children[index] = {
			type: "html",
			value: `<del${penStyle(hex)}>${escapeHtml(text)}</del>`,
		};
	});

	visit(tree, "paragraph", (node, index, parent) => {
		if (!parent || index === undefined) return;
		const parsed = parseMarginParagraph(node, ctx);
		if (!parsed) return;

		if (parsed.id) {
			if (ctx.filledSidenoteIds.has(parsed.id)) {
				logNotebookSyntax(
					ctx.file,
					`Margin[${parsed.id}]:`,
					"duplicate margin id",
					"shown as hanging note",
					{ ...at(node), rule: "margin/duplicate-id", detail: parsed.id },
				);
				parent.children[index] = looseMarginHtml(parsed.note, parsed.hex);
				return;
			}
			if (fillSidenote(tree, parsed.id, parsed.note, parsed.hex)) {
				ctx.filledSidenoteIds.add(parsed.id);
				parent.children.splice(index, 1);
				return index;
			}
			logNotebookSyntax(
				ctx.file,
				`Margin[${parsed.id}]:`,
				"no caret for id",
				"hanging note, no arrow",
				{ ...at(node), rule: "margin/no-caret", detail: parsed.id },
			);
			parent.children[index] = looseMarginHtml(parsed.note, parsed.hex);
			return;
		}

		const attached = fillNearestPending(parent.children, index, parsed.note, parsed.hex);
		if (attached) {
			parent.children.splice(index, 1);
			return index;
		}

		parent.children[index] = looseMarginHtml(parsed.note, parsed.hex);
	});

	visit(tree, "html", (node: Html) => {
		if (!node.value.includes("data-sidenote-pending")) return;
		const idMatch = /data-sidenote="([^"]+)"/.exec(node.value);
		const id = idMatch?.[1] ?? "";
		if (id && HEX_ID_RE.test(id)) {
			logNotebookSyntax(
				ctx.file,
				`^((#${id}))`,
				"id looks like a color and has no note",
				`caret kept in ${ctx.legend.defaultHex}, no arrow`,
				{ ...at(node), rule: "margin/hex-like-id", detail: id },
			);
		} else {
			logNotebookSyntax(
				ctx.file,
				id ? `^((#${id}))` : "^((#id))",
				"no margin line for id",
				"caret kept, no arrow",
				{ ...at(node), rule: "margin/unmatched-id", detail: id },
			);
		}
	});
};

function rewritePhrasing(
	children: PhrasingContent[],
	ctx: Ctx,
	nextId: () => string,
): PhrasingContent[] {
	const out: PhrasingContent[] = [];

	for (let i = 0; i < children.length; i += 1) {
		const cur = children[i];
		const next = children[i + 1];

		if (cur.type === "text" && next && isExpressionNode(next) && cur.value.endsWith("^")) {
			const note = expressionValue(next).trim();
			if (cur.value.length > 1) {
				out.push({ type: "text", value: cur.value.slice(0, -1) });
			}
			const where = at(next);
			const { text, hex } = parsePenPrefix(note, ctx.legend, ctx.file, `^(${note})`, where);
			if (!text.trim()) {
				logNotebookSyntax(ctx.file, "^((…))", "sidenote had no text", "omitted", { ...where, rule: "mark/empty" });
				i += 1;
				continue;
			}
			out.push({ type: "html", value: sidenoteHtml(nextId(), text, hex) });
			i += 1;
			continue;
		}

		if (cur.type === "text") {
			out.push(...splitText(cur.value, ctx, nextId, at(cur)));
			continue;
		}

		if ("children" in cur && Array.isArray(cur.children)) {
			out.push({
				...cur,
				children: rewritePhrasing(cur.children as PhrasingContent[], ctx, nextId),
			} as PhrasingContent);
			continue;
		}

		out.push(cur);
	}

	return out;
}

function splitText(value: string, ctx: Ctx, nextId: () => string, base: At = {}): PhrasingContent[] {
	if (!/\+\+|\^\(\(/.test(value)) {
		return [{ type: "text", value }];
	}

	const children: PhrasingContent[] = [];
	let last = 0;
	INLINE.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = INLINE.exec(value))) {
		if (match.index > last) {
			children.push({ type: "text", value: value.slice(last, match.index) });
		}

		const where = offsetAt(base, value, match.index);
		const push = (html: string) => {
			const node: Html = { type: "html", value: html };
			positions.set(node, where);
			children.push(node);
		};

		if (match[1] !== undefined) {
			const snippet = `++${match[1]}++`;
			const inner = match[1].trimStart();
			if (/^#[0-9a-fA-F]/.test(inner) && !/^#[0-9a-fA-F]{6}\s/.test(inner)) {
				logNotebookSyntax(
					ctx.file,
					snippet,
					"no space after hex",
					`left as typed text in ${ctx.legend.defaultHex}`,
					{ ...where, rule: "pen/invalid-hex", detail: inner.split(/\s/)[0] },
				);
				recordNotebookMark({ kind: "insertion", text: match[1], pen: ctx.legend.defaultHex, ...where });
				push(`<span class="handwritten"${penStyle(ctx.legend.defaultHex)}>${escapeHtml(match[1])}</span>`);
			} else {
				const { text, hex, token } = parsePenPrefix(match[1], ctx.legend, ctx.file, snippet, where);
				if (!text.trim()) {
					logNotebookSyntax(ctx.file, snippet, "handwritten mark had no text", "omitted", { ...where, rule: "mark/empty" });
				} else {
					recordNotebookMark({ kind: "insertion", text, pen: hex, penToken: token, ...where });
					push(`<span class="handwritten"${penStyle(hex)}>${escapeHtml(text)}</span>`);
				}
			}
		} else if (match[2] !== undefined) {
			recordNotebookMark({ kind: "caret", text: "", id: match[2], pen: ctx.legend.defaultHex, ...where });
			push(sidenoteHtml(match[2], "", ctx.legend.defaultHex, true));
		} else if (match[3] !== undefined) {
			const snippet = `^(( ${match[3]} ))`;
			const located = { ...where, source: match[0] };
			const { text, hex, token } = parsePenPrefix(
				match[3].trim(),
				ctx.legend,
				ctx.file,
				snippet,
				located,
			);
			if (!text.trim()) {
				logNotebookSyntax(ctx.file, "^((…))", "sidenote had no text", "omitted", { ...located, rule: "mark/empty" });
			} else {
				recordNotebookMark({ kind: "note", text, pen: hex, penToken: token, ...where });
				push(sidenoteHtml(nextId(), text, hex));
			}
		}

		last = match.index + match[0].length;
	}

	if (last < value.length) {
		children.push({ type: "text", value: value.slice(last) });
	}

	return children;
}

function isExpressionNode(node: PhrasingContent): boolean {
	const type = (node as { type: string }).type;
	return type === "mdxTextExpression" || type === "mdxJsxTextExpression";
}

function expressionValue(node: PhrasingContent): string {
	if ("value" in node && typeof node.value === "string") return node.value;
	return "";
}

function sidenoteHtml(id: string, note: string, hex: string, pending = false): string {
	const pendingAttr = pending && !note ? ' data-sidenote-pending="true"' : "";
	const penAttr = ` data-pen="${escapeAttr(hex)}"`;
	return `<span class="sidenote"${pendingAttr}${penAttr} data-sidenote="${escapeAttr(id)}"><sup class="sidenote-mark"${penStyle(hex)} aria-hidden="true">^</sup><span class="sidenote-body"${penStyle(hex)}>${escapeHtml(note)}</span></span>`;
}

function looseMarginHtml(note: string, hex: string): Html {
	return {
		type: "html",
		value: `<p class="margin-paragraph"><span class="sidenote-body is-loose"${penStyle(hex)}>${escapeHtml(note)}</span></p>`,
	};
}

function parseMarginParagraph(
	node: Paragraph,
	ctx: Ctx,
): { id?: string; note: string; hex: string } | null {
	const raw = phrasingToText(node.children).trim();
	const labeled = /^Margin\[([^\]]+)\]:\s*(.*)$/s.exec(raw);
	const plain = /^Margin:\s*(.*)$/s.exec(raw);
	const body = labeled ? labeled[2].trim() : plain ? plain[1].trim() : "";
	if (!labeled && !plain) return null;
	const snippet = labeled
		? `Margin[${labeled[1]}]: ${body}`
		: `Margin: ${body}`;
	const where = at(node);
	const { text, hex, token } = parsePenPrefix(body, ctx.legend, ctx.file, snippet, where);
	recordNotebookMark({ kind: "margin", text, pen: hex, penToken: token, id: labeled?.[1].trim(), ...where });
	return {
		id: labeled?.[1].trim(),
		note: text,
		hex,
	};
}

function phrasingToText(children: PhrasingContent[]): string {
	return children
		.map((child) => {
			if (child.type === "text") return child.value;
			if (child.type === "html") return "";
			if ("value" in child && typeof child.value === "string") return child.value;
			if ("children" in child && Array.isArray(child.children)) {
				return phrasingToText(child.children as PhrasingContent[]);
			}
			return "";
		})
		.join("");
}

function fillSidenote(tree: Root, id: string, note: string, hex: string): boolean {
	let found = false;
	visit(tree, "html", (node: Html) => {
		if (found) return;
		if (!node.value.includes(`data-sidenote="${escapeAttr(id)}"`)) return;
		node.value = injectNote(node.value, note, hex);
		found = true;
	});
	return found;
}

function fillNearestPending(
	siblings: RootContent[],
	beforeIndex: number,
	note: string,
	hex: string,
): boolean {
	for (let i = beforeIndex - 1; i >= 0; i -= 1) {
		const sib = siblings[i];
		if (sib.type === "html" && sib.value.includes("data-sidenote-pending")) {
			sib.value = injectNote(sib.value, note, hex);
			return true;
		}
		if (sib.type === "paragraph") {
			const html = findPendingHtml(sib.children);
			if (html) {
				html.value = injectNote(html.value, note, hex);
				return true;
			}
		}
	}
	return false;
}

function findPendingHtml(children: PhrasingContent[]): Html | undefined {
	for (let i = children.length - 1; i >= 0; i -= 1) {
		const child = children[i];
		if (child.type === "html" && child.value.includes("data-sidenote-pending")) return child;
	}
	return undefined;
}

function injectNote(html: string, note: string, hex: string): string {
	const penAttr = ` data-pen="${escapeAttr(hex)}"`;
	let out = html.replace(' data-sidenote-pending="true"', "");
	if (!out.includes("data-pen=")) {
		out = out.replace('<span class="sidenote"', `<span class="sidenote"${penAttr}`);
	}
	out = out.replace(
		/<sup class="sidenote-mark"([^>]*)>/,
		`<sup class="sidenote-mark"${penStyle(hex)}>`,
	);
	return out.replace(
		/<span class="sidenote-body"([^>]*)>[\s\S]*?<\/span><\/span>$/,
		`<span class="sidenote-body"${penStyle(hex)}>${escapeHtml(note)}</span></span>`,
	);
}

function escapeHtml(input: string): string {
	return input
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function escapeAttr(input: string): string {
	return escapeHtml(input);
}