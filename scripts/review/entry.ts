import path from "node:path";
import { extractFrontmatter, parseFrontmatter } from "astro/markdown";
import { contentSchemas, proseFields, type CollectionName } from "../../src/lib/content-schemas.ts";
import { checkNotebookFigures, type FigureCheck } from "../../src/lib/notebook-figures.ts";
import { parseLegendSource } from "../../src/lib/notebook-legend.ts";
import { captureNotebookIssues } from "../../src/lib/notebook-log.ts";
import { LANDING_PAGES } from "../../src/lib/page-meta.ts";
import { checkMarkup, fromParser, hasMarkup, linkCrossField, type MarkupScope } from "./markup.ts";
import { finalize, finding, isRule, type Draft, type FindingInput, type RuleId } from "./rules.ts";
import { ReviewError, type EntryKind, type EntryReview, type Mark } from "./types.ts";

export const COLLECTIONS = Object.keys(contentSchemas) as CollectionName[];
export const KINDS: EntryKind[] = [...COLLECTIONS, "landings"];

const SIGNATURES: Record<CollectionName, string[]> = {
	notes: ["date"],
	projects: ["audience"],
	reviews: ["tool", "asOf", "category", "stillUsing", "wouldRepeat"],
	sandboxes: ["visibility", "runtime"],
	profile: ["name", "shortBio", "longBio", "orcid", "affiliations"],
};

export function isCollection(kind: string): kind is CollectionName {
	return Object.hasOwn(contentSchemas, kind);
}

function countLines(text: string): number {
	let n = 0;
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) n += 1;
	return n;
}

function positionAt(source: string, offset: number) {
	const before = source.slice(0, offset);
	return { line: countLines(before) + 1, column: offset - before.lastIndexOf("\n") };
}

type Parsed = {
	data: Record<string, any> | null;
	hasFrontmatter: boolean;
	unclosed: boolean;
	openLine: number;
	/** File line of the first line of the raw front matter. */
	rawStart: number;
	raw: string;
	body: string;
	/** Body with front matter blanked out, so offsets match the file. */
	masked: string;
	error?: { message: string; line: number; column: number };
};

export function parseEntry(source: string): Parsed {
	const raw = extractFrontmatter(source);
	const opening = /^(?:\uFEFF?|\s*\n)(---|\+\+\+)[ \t]*\r?(?:\n|$)/.exec(source);
	if (raw == null) {
		return { data: {}, hasFrontmatter: false, unclosed: Boolean(opening), openLine: 1, rawStart: 1, raw: "", body: source, masked: source };
	}
	const start = source.indexOf(raw) - 3;
	const end = start + raw.length + 6;
	const openLine = countLines(source.slice(0, start)) + 1;
	const base = {
		hasFrontmatter: true,
		unclosed: false,
		openLine,
		rawStart: openLine,
		raw,
		body: source.slice(0, start) + source.slice(end),
		masked: source.slice(0, start) + source.slice(start, end).replace(/[^\r\n]/g, " ") + source.slice(end),
	};
	try {
		const parsed = parseFrontmatter(source, { frontmatter: "empty-with-spaces" });
		return { ...base, data: parsed.frontmatter, masked: parsed.content };
	} catch (err: any) {
		const pos = err?.linePos?.[0];
		const message = String(err?.message ?? err).split("\n")[0].replace(/ at line \d+, column \d+:?$/, "") + ".";
		return {
			...base,
			data: null,
			error: { message, line: openLine + (pos?.line ?? err?.line ?? 1) - 1, column: pos?.col ?? err?.column ?? 1 },
		};
	}
}

export function inferKind(file: string, source: string): EntryKind {
	const parts = path.resolve(file).split(/[\\/]/);
	const folder = parts[parts.length - 2]?.toLowerCase();
	if (folder && (KINDS as string[]).includes(folder)) return folder as EntryKind;
	const data = parseEntry(source).data ?? {};
	const matches = COLLECTIONS.filter((c) => SIGNATURES[c].some((key) => Object.hasOwn(data, key)));
	if (matches.length === 1) return matches[0];
	throw new ReviewError(`Can't tell which collection ${file} belongs to. Pass --collection with one of: ${KINDS.join(", ")}.`);
}

type FieldLocator = (key: string, index?: number) => { line: number; column: number; text: string };

function fieldLocator(parsed: Parsed): FieldLocator {
	const lines = parsed.raw.split(/\r?\n/);
	return (key, index) => {
		const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const re = new RegExp(`^["']?${escaped}["']?\\s*[:=]`);
		const i = lines.findIndex((l) => re.test(l));
		if (i < 0) return { line: parsed.openLine, column: 1, text: "" };
		if (index !== undefined) {
			let seen = -1;
			for (let j = i + 1; j < lines.length; j += 1) {
				if (/^\S/.test(lines[j]) && !lines[j].startsWith("-")) break;
				if (/^\s*-(\s|$)/.test(lines[j]) && (seen += 1) === index) {
					return { line: parsed.rawStart + j, column: lines[j].indexOf("-") + 1, text: lines[j].trim() };
				}
			}
		}
		const sep = lines[i].search(/[:=]/);
		const after = lines[i].slice(sep + 1);
		return { line: parsed.rawStart + i, column: sep + 2 + (after.length - after.trimStart().length), text: lines[i].trim() };
	};
}

function describe(value: unknown): string {
	if (value instanceof Date) return Number.isNaN(value.valueOf()) ? "invalid date" : value.toISOString().slice(0, 10);
	if (value === null) return "";
	return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function orList(values: unknown[]): string {
	const items = values.map(String);
	return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

function exampleFor(schema: any): string {
	const def = schema?.def ?? {};
	if (def.type === "enum") return Object.values(def.entries)[0] as string;
	if (def.type === "date") return "2026-12-30";
	if (def.type === "boolean") return "false";
	return '"..."';
}

function checkFields(file: string, kind: CollectionName, parsed: Parsed, data: Record<string, any>, locate: FieldLocator) {
	const schema = contentSchemas[kind];
	const shape = schema.shape as Record<string, any>;
	const findings: Draft[] = [];
	const add = (rule: RuleId, key: string, input: FindingInput = {}, index?: number) => {
		const at = locate(key, index);
		findings.push(finding(file, rule, { line: at.line, column: at.column, field: key, snippet: at.text, ...input }));
	};

	const result = schema.safeParse(data);
	if (!parsed.hasFrontmatter) {
		const required = Object.keys(shape).filter((k) => !shape[k].safeParse(undefined).success);
		if (parsed.unclosed) findings.push(finding(file, "yaml/unclosed", { snippet: "---" }));
		else if (required.length) findings.push(finding(file, "yaml/missing", { extra: required.join(", ") }));
		return { findings, data };
	}

	if (!result.success) {
		for (const issue of result.error.issues as any[]) {
			const key = String(issue.path[0] ?? "");
			const value = data[key];
			const detail = describe(value);
			if (value === undefined) {
				findings.push(finding(file, "field/missing", { line: parsed.openLine, field: key, extra: exampleFor(shape[key]) }));
			} else if (issue.code === "invalid_value") add("field/invalid-enum", key, { detail, extra: orList(issue.values) });
			else if (issue.expected === "date") add("field/invalid-date", key, { detail });
			else if (issue.expected === "boolean") add("field/invalid-boolean", key, { detail });
			else if (issue.format === "url") add("field/invalid-url", key, { detail });
			else if (kind === "sandboxes" && key === "repo" && typeof value === "string") add("field/invalid-repo", key, { detail });
			else {
				const index = typeof issue.path[1] === "number" ? issue.path[1] : undefined;
				const actual = index === undefined ? value : value[index];
				const shown = actual === null ? "empty" : typeof actual === "string" ? "text" : `a ${Array.isArray(actual) ? "list" : typeof actual} (${describe(actual)})`;
				add("field/invalid-type", key, { detail: shown, extra: issue.expected === "array" ? "a list" : issue.expected === "string" ? "text" : String(issue.expected ?? "valid") }, index);
			}
		}
	}

	for (const [key, value] of Object.entries(data)) {
		if (!Object.hasOwn(shape, key)) {
			if (key !== "slug") add("field/unknown", key, { extra: Object.keys(shape).join(", ") });
			continue;
		}
		if (value === null && shape[key].def?.type === "date") add("field/null-date", key);
		if (!proseFields[kind].includes(key) && typeof value === "string" && hasMarkup(value)) {
			add("field/markup-in-plain", key, { snippet: value });
		}
	}
	return { findings, data: result.success ? (result.data as Record<string, any>) : data };
}

function figureFindings(file: string, source: string, figures: FigureCheck[], bodyStart: number): Draft[] {
	const out: Draft[] = [];
	for (const fig of figures) {
		const at = positionAt(source, fig.offset);
		let field: string | null = null;
		if (fig.offset < bodyStart) field = /^([\w-]+)\s*:/.exec(source.split(/\r?\n/)[at.line - 1])?.[1] ?? null;
		const base = { ...at, field, snippet: fig.source };
		if (fig.error) out.push(finding(file, isRule(fig.error) ? fig.error : "figure/invalid-path", { ...base, detail: fig.key ?? fig.url }));
		else if (!fig.alt.trim()) out.push(finding(file, "figure/empty-alt", base));
		for (const issue of fig.issues) {
			out.push(finding(file, isRule(issue.rule) ? issue.rule : "markup/other", { ...base, detail: issue.detail ?? issue.issue, extra: issue.action }));
		}
	}
	return out;
}

export type EntryInput = {
	/** Path shown in the report. */
	file: string;
	/** Path inside src/content used to resolve figures. */
	target: string;
	kind: EntryKind;
	source: string;
	changed?: boolean;
};

export async function reviewEntry(input: EntryInput): Promise<EntryReview> {
	const { file, target, kind, source } = input;
	const name = target.replace(new RegExp(`^src/content/${kind}/`), "").replace(/\.mdx?$/i, "");
	const findings: Draft[] = [];
	const marks: Mark[] = [];
	const identity = (line: number, column: number) => ({ line, column });
	const bodyScope: MarkupScope = { file, field: null, locate: identity };

	if (kind === "legend") {
		if (!source.trim()) findings.push(finding(file, "legend/missing"));
		else for (const issue of captureNotebookIssues(() => parseLegendSource(source)).capture.issues) findings.push(fromParser(issue, bodyScope));
	}

	const figures = await checkNotebookFigures(source, target);
	const parsed = kind === "legend" || kind === "other" ? null : parseEntry(source);
	const bodyStart = parsed?.hasFrontmatter ? source.indexOf(parsed.raw) + parsed.raw.length : 0;
	findings.push(...figureFindings(file, source, figures, bodyStart));

	let data: Record<string, any> | null = parsed?.data ?? null;
	const draft = data?.draft === true;

	if (kind === "other") findings.push(finding(file, "file/stray", { extra: KINDS.join(", ") }));

	if (parsed) {
		if (/\.mdx$/i.test(target)) findings.push(finding(file, "file/mdx"));
		if (parsed.error) findings.push(finding(file, "yaml/invalid", { line: parsed.error.line, column: parsed.error.column, detail: parsed.error.message }));

		if (isCollection(kind) && data) {
			const locate = fieldLocator(parsed);
			const checked = checkFields(file, kind, parsed, data, locate);
			findings.push(...checked.findings);
			data = checked.data;
			for (const key of proseFields[kind]) {
				const value = parsed.data?.[key];
				const items: [unknown, number | undefined][] = Array.isArray(value) ? value.map((v, i) => [v, i]) : [[value, undefined]];
				for (const [item, index] of items) {
					if (typeof item !== "string" || !item.trim()) continue;
					const at = locate(key, index);
					const result = checkMarkup(item.trim(), {
						file,
						field: index === undefined ? key : `${key}[${index}]`,
						locate: () => ({ line: at.line, column: at.column }),
					});
					findings.push(...result.findings);
					marks.push(...result.marks);
				}
			}
		}
		if (kind === "landings" && !(LANDING_PAGES as readonly string[]).includes(name)) {
			findings.push(finding(file, "file/unknown-landing", { detail: `${name}.md`, extra: orList(LANDING_PAGES.map((p) => `${p}.md`)) }));
		}
		const result = checkMarkup(parsed.masked, bodyScope);
		findings.push(...result.findings);
		marks.push(...result.marks);
		findings.push(...linkCrossField(findings));
	}

	return {
		file,
		collection: kind,
		draft,
		preview: null,
		findings: finalize(findings),
		marks,
		changed: input.changed ?? true,
		source: { target, name, data, body: parsed?.body ?? "", figures },
	};
}
