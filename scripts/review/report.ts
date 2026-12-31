import type { Finding, ReviewResult } from "./types.ts";

export type ReportOptions = { color?: boolean; marks?: boolean };

export function useColor(stream: { isTTY?: boolean } = process.stdout): boolean {
	return Boolean(stream.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";
}

export function plural(n: number, one: string, many = `${one}s`) {
	return `${n} ${n === 1 ? one : many}`;
}

function shorten(f: Finding): string {
	const snippet = f.snippet.replace(/\s+/g, " ").trim();
	if (snippet.length <= 80) return f.message;
	return f.message.replace(snippet, () => `${snippet.slice(0, 77)}...`);
}

export function summaryLine(result: ReviewResult): string {
	const { entries, errors, warnings } = result.summary;
	const files = result.entries.filter((e) => e.findings.length).length;
	const checked = `${plural(entries, "entry", "entries")} checked`;
	if (!files) return `${checked}: no problems found.`;
	const counts = [errors && plural(errors, "error"), warnings && plural(warnings, "warning")].filter(Boolean).join(", ");
	return `${checked}: ${counts} in ${plural(files, "file")}.`;
}

export function formatText(result: ReviewResult, opts: ReportOptions = {}): string {
	if (!result.entries.length) return `${result.emptyMessage ?? "No entries to review."}\n`;
	const paint = (code: number, text: string) => (opts.color ? `\x1b[${code}m${text}\x1b[0m` : text);
	const out: string[] = [];

	for (const entry of result.entries) {
		if (!entry.findings.length && !(opts.marks && entry.collection !== "legend")) continue;
		const tags = [entry.collection, entry.draft && "draft", !entry.changed && "unchanged"].filter(Boolean).join(", ");
		out.push(`${paint(1, entry.file)} (${tags})`, "");

		const width = Math.max(6, ...entry.findings.map((f) => `${f.line}:${f.column}`.length + 2));
		const indent = " ".repeat(2 + width);
		for (const f of entry.findings) {
			const loc = `${f.line}:${f.column}`.padEnd(width);
			const sev = paint(f.severity === "error" ? 31 : 33, f.severity.padEnd(9));
			const inField = f.field && !f.rule.startsWith("field/") ? `[${f.field}] ` : "";
			out.push(`  ${loc}${sev}${paint(2, f.rule)}`);
			out.push(`${indent}${inField}${shorten(f)}`);
			out.push(`${indent}Build: ${f.effect}`);
			out.push(`${indent}Fix: ${f.fix}`, "");
		}
		if (opts.marks) {
			out.push(entry.marks.length ? "  Marks:" : "  No marks recognized.");
			for (const m of entry.marks) {
				const pen = `${m.pen} ${m.penToken ? `(${m.penToken})` : "(default)"}`;
				const label = [m.id && `#${m.id}`, m.text.replace(/\s+/g, " ")].filter(Boolean).join(" ");
				out.push(`    ${String(m.line).padEnd(5)}${m.kind.padEnd(11)}${pen.padEnd(20)}${m.field ? `[${m.field}] ` : ""}${label}`);
			}
			out.push("");
		}
		if (entry.preview) out.push(`  Mock-up: ${entry.preview}`, "");
	}

	out.push(`${result.ok ? paint(32, "PASS") : paint(31, "FAIL")}  ${summaryLine(result)}`);
	if (result.preview) out.push(`All mock-ups: ${result.preview}`);
	return `${out.join("\n")}\n`;
}

export function formatJson(result: ReviewResult, opts: ReportOptions = {}): string {
	return `${JSON.stringify(
		{
			version: 1,
			ok: result.ok,
			summary: result.summary,
			preview: result.preview,
			entries: result.entries.map((e) => ({
				file: e.file,
				collection: e.collection,
				draft: e.draft,
				preview: e.preview,
				findings: e.findings,
				...(opts.marks ? { marks: e.marks } : {}),
			})),
		},
		null,
		2,
	)}\n`;
}
