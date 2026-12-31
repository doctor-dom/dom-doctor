import fs from "node:fs";
import path from "node:path";
import { logNotebookSyntax, type NotebookIssueMeta } from "./notebook-log.ts";

const FALLBACK_DEFAULT = "#1f4fd1";
const LEGEND_PATH = path.join(process.cwd(), "src/content/legend.md");
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export type PenLegend = {
	defaultHex: string;
	names: Map<string, string>;
};

let cached: PenLegend | null = null;

export function resetPenLegendCache() {
	cached = null;
}

export function parseLegendSource(raw: string): PenLegend {
	const names = new Map<string, string>();
	let defaultHex = FALLBACK_DEFAULT;

	const lines = raw.split(/\r?\n/);
	for (let i = 0; i < lines.length; i += 1) {
		const trimmed = lines[i].trim();
		const at = { line: i + 1, column: 1 };
		if (!trimmed || /^#\s/.test(trimmed)) continue;
		const match = /^([A-Za-z][\w-]*)\s*:\s*(#[0-9a-fA-F]{6})\s*$/i.exec(trimmed);
		if (!match) {
			if (/^[A-Za-z][\w-]*\s*:/.test(trimmed)) {
				logNotebookSyntax(
					"src/content/legend.md",
					trimmed,
					"invalid legend line",
					"line skipped",
					{ rule: "legend/invalid-line", ...at },
				);
			}
			continue;
		}
		const name = match[1].toLowerCase();
		const hex = normalizeHex(match[2]);
		if (!hex) continue;
		if (name === "default") {
			defaultHex = hex;
			continue;
		}
		if (names.has(name)) {
			logNotebookSyntax(
				"src/content/legend.md",
				`${name}: ${hex}`,
				"duplicate pen name",
				"kept later definition",
				{ rule: "legend/duplicate-pen", detail: name, ...at },
			);
		}
		names.set(name, hex);
	}

	if (!HEX_RE.test(defaultHex)) {
		logNotebookSyntax(
			"src/content/legend.md",
			`default: ${defaultHex}`,
			"invalid default pen",
			`using ${FALLBACK_DEFAULT}`,
			{ rule: "legend/invalid-line" },
		);
		defaultHex = FALLBACK_DEFAULT;
	}

	return { defaultHex, names };
}

function readLegendFile(): string | null {
	try {
		if (fs.existsSync(LEGEND_PATH)) return fs.readFileSync(LEGEND_PATH, "utf8");
	} catch {
		return null;
	}
	return null;
}

export function loadPenLegend(rawOverride?: string): PenLegend {
	if (rawOverride) {
		cached = parseLegendSource(rawOverride);
		return cached;
	}
	if (cached) return cached;

	const fromDisk = readLegendFile();
	if (!fromDisk) {
		logNotebookSyntax(
			"src/content/legend.md",
			"(missing)",
			"legend file missing",
			`using default ${FALLBACK_DEFAULT}`,
			{ rule: "legend/missing" },
		);
		cached = { defaultHex: FALLBACK_DEFAULT, names: new Map() };
		return cached;
	}

	cached = parseLegendSource(fromDisk);
	return cached;
}

export function normalizeHex(input: string): string | null {
	const hex = input.startsWith("#") ? input : `#${input}`;
	if (!HEX_RE.test(hex)) return null;
	return hex.toLowerCase();
}

export type PenParseResult = {
	text: string;
	hex: string;
	usedPenToken: boolean;
	token?: string;
};

export function parsePenPrefix(
	raw: string,
	legend: PenLegend,
	file: string,
	snippet: string,
	at?: Omit<NotebookIssueMeta, "rule">,
): PenParseResult {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { text: "", hex: legend.defaultHex, usedPenToken: false };
	}

	const space = trimmed.indexOf(" ");
	if (space === -1) {
		return { text: trimmed, hex: legend.defaultHex, usedPenToken: false };
	}

	const first = trimmed.slice(0, space);
	const rest = trimmed.slice(space + 1);

	if (first.startsWith("#")) {
		const hex = normalizeHex(first);
		if (hex) {
			return { text: rest, hex, usedPenToken: true, token: first };
		}
		logNotebookSyntax(
			file,
			snippet,
			"invalid hex pen",
			`defaulted to ${legend.defaultHex}`,
			{ ...at, rule: "pen/invalid-hex", detail: first },
		);
		return { text: trimmed, hex: legend.defaultHex, usedPenToken: false };
	}

	const named = legend.names.get(first.toLowerCase());
	if (named) {
		return { text: rest, hex: named, usedPenToken: true, token: first };
	}

	return { text: trimmed, hex: legend.defaultHex, usedPenToken: false };
}

export function penStyle(hex: string): string {
	return ` style="--pen:${hex}"`;
}