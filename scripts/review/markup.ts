import type { Nodes, Parent, PhrasingContent, Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { VFile } from "vfile";
import { captureNotebookIssues, type NotebookIssue } from "../../src/lib/notebook-log.ts";
import { remarkNotebook } from "../../src/lib/remark-notebook.ts";
import { finding, isRule, type Draft, type FindingInput } from "./rules.ts";
import type { Mark } from "./types.ts";

const INLINE = /\+\+([^+]+)\+\+|\^\(\(#([A-Za-z][\w-]*)\)\)|\^\(\(([\s\S]+?)\)\)/g;
const MARGIN_START = /^Margin(?:\[([^\]]+)\])?:/;
const MARGIN_ANYWHERE = /(?:^|\n)[ \t]*Margin(?:\[([^\]]+)\])?:/g;
const LEFTOVER = /\+\+|~~|\^\(\(/g;

export type MarkupScope = {
	file: string;
	field: string | null;
	/** Maps a line inside the parsed text to a file position. */
	locate: (line: number, column: number) => { line: number; column: number };
};

export type MarkupResult = { findings: Draft[]; marks: Mark[] };

type At = { line: number; column: number };

function startOf(node: Nodes): At {
	return { line: node.position?.start.line ?? 1, column: node.position?.start.column ?? 1 };
}

function advance(base: At, text: string, offset: number): At {
	const before = text.slice(0, offset);
	const last = before.lastIndexOf("\n");
	if (last < 0) return { line: base.line, column: base.column + offset };
	return { line: base.line + before.split("\n").length - 1, column: offset - last };
}

function childrenOf(node: Nodes): RootContent[] {
	return "children" in node ? ((node as Parent).children as RootContent[]) : [];
}

function raw(source: string, node: Nodes): string {
	const start = node.position?.start.offset;
	const end = node.position?.end.offset;
	return start === undefined || end === undefined ? "" : source.slice(start, end);
}

function around(text: string, index: number, length: number): string {
	const from = Math.max(text.lastIndexOf("\n", index - 1) + 1, index - 30);
	let to = text.indexOf("\n", index);
	if (to < 0) to = text.length;
	return text.slice(from, Math.min(to, index + length + 40)).trim();
}

export function fromParser(issue: NotebookIssue, scope: MarkupScope): Draft {
	const at = scope.locate(issue.line ?? 1, issue.column ?? 1);
	return finding(scope.file, isRule(issue.rule) ? issue.rule : "markup/other", {
		...at,
		field: scope.field,
		snippet: issue.source ?? issue.snippet,
		detail: isRule(issue.rule) ? issue.detail : issue.issue,
		extra: issue.action,
	});
}

function leftovers(text: string): { token: string; index: number }[] {
	const out: { token: string; index: number }[] = [];
	for (const match of text.matchAll(LEFTOVER)) {
		// "C++" is a language name, not an opening mark.
		if (match[0] === "++" && /(?:^|[\s(])C$/.test(text.slice(0, match.index)) && !/^[\w]/.test(text.slice(match.index + 2))) continue;
		out.push({ token: match[0], index: match.index });
	}
	return out;
}

export function checkMarkup(source: string, scope: MarkupScope): MarkupResult {
	const findings: Draft[] = [];
	const add = (rule: Parameters<typeof finding>[1], at: At, input: FindingInput = {}) => {
		findings.push(finding(scope.file, rule, { ...scope.locate(at.line, at.column), field: scope.field, ...input }));
	};
	const suppress = (rule: string, at: At) => `${rule}@${scope.field ?? ""}:${scope.locate(at.line, at.column).line}`;

	const parser = unified().use(remarkParse).use(remarkGfm);
	const tree = parser.parse(source) as Root;
	const carets = new Set<string>();

	visit(tree, "html", (node) => {
		if (/^<!--[\s\S]*-->$/.test(node.value.trim())) return;
		add("html/raw", startOf(node), { snippet: node.value.trim() });
	});

	visit(tree, "delete", (node) => {
		const text = raw(source, node);
		const nested = node.children.some((c) => c.type !== "text" || /\+\+[^+]+\+\+|\^\(\(/.test(c.value));
		if (nested) add("mark/nested", startOf(node), { snippet: text, extra: "flattens the formatting and drops any nested pen marks." });
	});

	visit(tree, (node) => {
		if (node.type !== "paragraph" && node.type !== "heading" && node.type !== "tableCell") return;
		const block = raw(source, node);
		const base = startOf(node);

		if (node.type === "tableCell") {
			visit(node, "text", (text) => {
				const hit = leftovers(text.value)[0];
				if (hit) add("mark/unsupported-place", advance(startOf(text), text.value, hit.index), { snippet: text.value.trim(), detail: hit.token, extra: "a table cell" });
			});
			return;
		}

		if (node.type === "paragraph") {
			const marginLines = [...block.matchAll(MARGIN_ANYWHERE)];
			const startsWithMargin = MARGIN_START.test(block);
			const merged = marginLines.find((m) => m.index > 0);
			if (merged) {
				const offset = merged.index + merged[0].indexOf("Margin");
				const ids = marginLines.map((m) => m[1]?.trim()).filter(Boolean);
				add("margin/merged", advance(base, block, offset), {
					snippet: around(block, offset, 7),
					extra: startsWithMargin ? "folds the following Margin line into the first note." : "shows the Margin line as ordinary text.",
					explains: ids.flatMap((id) => [`margin/unmatched-id:${id}`, `margin/hex-like-id:${id}`]),
				});
			}
			if (startsWithMargin) {
				const nested = node.children.some((c) => c.type !== "text" || /\+\+[^+]+\+\+|\^\(\(/.test(c.value));
				if (nested) add("mark/nested", base, { snippet: block, extra: "flattens the formatting and drops any nested pen marks." });
				const body = block.replace(MARGIN_START, "").trim();
				if (!body) add("margin/empty", base, { snippet: block.trim() });
				return;
			}
		}

		// Marks whose delimiters land in different nodes are never recognized.
		const split: { from: number; to: number }[] = [];
		const textRanges: { from: number; to: number }[] = [];
		const codeRanges: { from: number; to: number }[] = [];
		visit(node, (child) => {
			const from = child.position?.start.offset;
			const to = child.position?.end.offset;
			if (from === undefined || to === undefined) return;
			const range = { from: from - (node.position?.start.offset ?? 0), to: to - (node.position?.start.offset ?? 0) };
			if (child.type === "text") textRanges.push(range);
			if (child.type === "inlineCode" || child.type === "html") codeRanges.push(range);
		});
		const inCode = (i: number) => codeRanges.some((r) => i >= r.from && i < r.to);
		const rangeAt = (i: number) => textRanges.find((r) => i >= r.from && i < r.to);
		for (const match of block.matchAll(INLINE)) {
			const from = match.index;
			const to = from + match[0].length;
			if (inCode(from) || inCode(to - 1)) continue;
			const a = rangeAt(from);
			const b = rangeAt(to - 1);
			if (a && b && a !== b) {
				split.push({ from, to });
				const at = advance(base, block, from);
				add("mark/split", at, { snippet: match[0], explains: [suppress("mark/unclosed", at)] });
			}
		}

		checkPhrasing(node.children as PhrasingContent[]);

		function checkPhrasing(children: PhrasingContent[]) {
			children.forEach((child, i) => {
				if (child.type === "delete") return;
				if (child.type !== "text") {
					if (childrenOf(child).length) checkPhrasing(childrenOf(child) as PhrasingContent[]);
					return;
				}
				const value = child.value;
				const start = startOf(child);
				let rest = value;
				for (const match of value.matchAll(INLINE)) {
					const at = advance(start, value, match.index);
					rest = rest.slice(0, match.index) + match[0].replace(/[^\n]/g, " ") + rest.slice(match.index + match[0].length);
					const [snippet, insertion, id, note] = match;
					if (insertion !== undefined && /\^\(\(/.test(insertion)) {
						add("mark/nested", at, { snippet, extra: "shows the nested caret as typed text." });
					}
					if (insertion !== undefined) continue;
					const detached = match.index > 0 && /\s/.test(value[match.index - 1]);
					if (detached) add("margin/detached", at, { snippet });
					if (id !== undefined) {
						if (carets.has(id)) add("margin/reused-caret", at, { snippet, detail: id, explains: [`margin/unmatched-id:${id}`] });
						carets.add(id);
					} else if (note !== undefined) {
						const token = note.trim();
						if (/^#\S+$/.test(token)) add("margin/invalid-id", at, { snippet, detail: token.slice(1), explains: [`margin/no-caret:${token.slice(1)}`] });
						if (/\+\+/.test(token)) add("mark/nested", at, { snippet, extra: "shows the nested mark as typed text." });
					}
				}
				for (const hit of leftovers(rest)) {
					const at = advance(start, value, hit.index);
					const offset = (child.position?.start.offset ?? 0) - (node.position?.start.offset ?? 0) + hit.index;
					if (split.some((r) => offset >= r.from - 2 && offset <= r.to + 2)) continue;
					add("mark/unclosed", at, { snippet: around(value, hit.index, hit.token.length), detail: hit.token });
				}
			});
		}
	});

	visit(tree, "image", (node, _index, parent) => {
		if (parent?.type !== "paragraph") return;
		const images = parent.children.filter((c) => c.type === "image");
		const alone = parent.children.every((c, i) => {
			if (c.type === "image") return true;
			if (c.type !== "text") return false;
			if (!c.value.trim()) return true;
			return parent.children[i - 1]?.type === "image" && /^\s*\{[^}]*\}\s*$/.test(c.value);
		});
		if (!alone || images.length > 1) add("figure/inline", startOf(node), { snippet: raw(source, node) });
	});

	const { capture } = captureNotebookIssues(() => {
		const processor = unified().use(remarkParse).use(remarkGfm).use(remarkNotebook);
		processor.runSync(processor.parse(source), new VFile({ path: scope.file, value: source }));
	});
	for (const issue of capture.issues) findings.push(fromParser(issue, scope));

	const marks: Mark[] = [...capture.marks]
		.sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0))
		.map((m) => ({
			line: scope.locate(m.line ?? 1, m.column ?? 1).line,
			field: scope.field,
			kind: m.kind,
			pen: m.pen,
			penToken: m.penToken ?? null,
			id: m.id ?? null,
			text: m.text,
		}));
	return { findings, marks };
}

/** Link unmatched carets and Margin lines that sit in different scopes of one entry. */
export function linkCrossField(findings: Draft[]): Draft[] {
	const out: Draft[] = [];
	const where = (f: Draft) => f.field ?? "body";
	for (const caret of findings) {
		if (caret.rule !== "margin/unmatched-id" && caret.rule !== "margin/hex-like-id") continue;
		const margin = findings.find((f) => f.rule === "margin/no-caret" && f.detail === caret.detail && f.field !== caret.field);
		if (!margin) continue;
		out.push(
			finding(caret.file, "margin/cross-field", {
				line: caret.line,
				column: caret.column,
				field: caret.field,
				snippet: caret.snippet,
				detail: caret.detail,
				extra: `${where(caret)} and ${where(margin)}`,
				explains: [`${caret.rule}:${caret.detail}`, `margin/no-caret:${caret.detail}`],
			}),
		);
	}
	return out;
}

export function hasMarkup(text: string): boolean {
	return /\+\+[^+]+\+\+|~~[^~]+~~|\^\(\(/.test(text);
}
