import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveFigureUrl, setFiguresProjectRoot } from "../../src/lib/notebook-figures.ts";
import { loadPenLegend } from "../../src/lib/notebook-legend.ts";
import { inferKind, KINDS, parseEntry, reviewEntry, type EntryInput } from "./entry.ts";
import { ReviewError, type EntryKind, type EntryReview, type Finding, type ReviewResult } from "./types.ts";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const LEGEND = "src/content/legend.md";

export const slash = (p: string) => p.replace(/\\/g, "/");

export function displayPath(abs: string, root = REPO_ROOT): string {
	const rel = path.relative(root, abs);
	return slash(rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel);
}

export function listContent(root: string): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		if (!fs.existsSync(dir)) return;
		for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
			const next = path.join(dir, ent.name);
			if (ent.isDirectory()) walk(next);
			else if (/\.mdx?$/i.test(ent.name)) out.push(slash(path.relative(root, next)));
		}
	};
	walk(path.join(root, "src/content"));
	return out.sort();
}

export function kindOf(rel: string): EntryKind {
	if (rel === LEGEND) return "legend";
	const parts = rel.split("/").slice(2);
	const [folder] = parts;
	if (parts.length < 2 || parts.some((p) => p.startsWith("."))) return "other";
	if (!/\.mdx?$/.test(rel)) return "other";
	if (folder === "landings" && (parts.length > 2 || !rel.endsWith(".md"))) return "other";
	return (KINDS as string[]).includes(folder) ? (folder as EntryKind) : "other";
}

export function loadLegend(root: string) {
	const file = path.join(root, LEGEND);
	const raw = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
	loadPenLegend(raw.trim() ? raw : "# empty");
	setFiguresProjectRoot(root);
}

function read(root: string, rel: string) {
	return fs.readFileSync(path.join(root, rel), "utf8");
}

export function contentInput(root: string, rel: string, changed = true): EntryInput {
	return { file: rel, target: rel, kind: kindOf(rel), source: read(root, rel), changed };
}

function usesFigure(rel: string, source: string, changedFigures: Set<string>): boolean {
	for (const match of source.matchAll(/!\[[^\]]*\]\((<[^>]+>|[^)\s]+)/g)) {
		try {
			const { key } = resolveFigureUrl(match[1], rel, "");
			if (changedFigures.has(`src/content/figures/${key}`.toLowerCase())) return true;
		} catch {
			// Reported by the figure check.
		}
	}
	return false;
}

/** Entries affected by a set of changed content paths. */
export function affectedEntries(root: string, changed: string[]): Set<string> {
	const set = new Set(changed);
	const all = listContent(root);
	if (set.has(LEGEND)) return new Set([LEGEND, ...all]);
	const figures = new Set(changed.filter((f) => f.startsWith("src/content/figures/")).map((f) => f.toLowerCase()));
	return new Set(all.filter((rel) => set.has(rel) || (figures.size > 0 && usesFigure(rel, read(root, rel), figures))));
}

export async function reviewAll(inputs: EntryInput[]): Promise<EntryReview[]> {
	const out: EntryReview[] = [];
	for (const input of inputs) out.push(await reviewEntry(input));
	return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

export type Selection = { files: string[]; drafts?: boolean; changed?: string[]; collection?: EntryKind };

export async function selectAndReview(root: string, sel: Selection): Promise<EntryReview[]> {
	loadLegend(root);
	let inputs: EntryInput[];
	if (sel.files.length) {
		inputs = sel.files.map((arg) => {
			const abs = path.resolve(arg);
			if (!fs.statSync(abs, { throwIfNoEntry: false })?.isFile()) throw new ReviewError(`File not found: ${arg}`);
			const rel = displayPath(abs, root);
			if (rel.startsWith("src/content/") && !sel.collection) return contentInput(root, rel);
			const source = fs.readFileSync(abs, "utf8");
			const kind = sel.collection ?? inferKind(abs, source);
			const inside = rel.startsWith(`src/content/${kind}/`);
			return { file: rel, target: inside ? rel : `src/content/${kind}/${path.basename(abs)}`, kind, source };
		});
	} else {
		const files = sel.changed ? [...affectedEntries(root, sel.changed)] : listContent(root);
		if (!sel.changed && !files.includes(LEGEND)) files.push(LEGEND);
		inputs = files.map((rel) =>
			rel === LEGEND && !fs.existsSync(path.join(root, rel))
				? { file: rel, target: rel, kind: "legend" as const, source: "" }
				: contentInput(root, rel),
		);
		if (sel.collection) inputs = inputs.filter((i) => i.kind === sel.collection);
	}
	if (sel.drafts) inputs = inputs.filter((i) => i.kind !== "legend" && parseEntry(i.source).data?.draft === true);
	return reviewAll(inputs);
}

export function isBlocking(entry: EntryReview, f: Finding, allowWarnings = false): boolean {
	return f.severity === "error" || (!allowWarnings && entry.changed);
}

export function summarize(entries: EntryReview[], opts: { allowWarnings?: boolean; emptyMessage?: string } = {}): ReviewResult {
	const all = entries.flatMap((e) => e.findings);
	return {
		ok: !entries.some((e) => e.findings.some((f) => isBlocking(e, f, opts.allowWarnings))),
		summary: {
			entries: entries.filter((e) => e.collection !== "legend").length,
			errors: all.filter((f) => f.severity === "error").length,
			warnings: all.filter((f) => f.severity === "warning").length,
		},
		preview: null,
		entries,
		emptyMessage: opts.emptyMessage,
	};
}
