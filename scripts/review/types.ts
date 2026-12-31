import type { CollectionName } from "../../src/lib/content-schemas.ts";
import type { FigureCheck } from "../../src/lib/notebook-figures.ts";

export type Severity = "error" | "warning";
export type EntryKind = CollectionName | "landings" | "legend" | "other";

export type Finding = {
	file: string;
	line: number;
	column: number;
	field: string | null;
	severity: Severity;
	rule: string;
	message: string;
	snippet: string;
	effect: string;
	fix: string;
};

export type Mark = {
	line: number;
	field: string | null;
	kind: string;
	pen: string;
	penToken: string | null;
	id: string | null;
	text: string;
};

export type EntryReview = {
	file: string;
	collection: EntryKind;
	draft: boolean;
	preview: string | null;
	findings: Finding[];
	marks: Mark[];
	/** False for untouched entries during a pre-publish check, whose warnings don't block. */
	changed: boolean;
	source: {
		/** Path the entry has, or would have, inside src/content. */
		target: string;
		name: string;
		data: Record<string, any> | null;
		body: string;
		figures: FigureCheck[];
	};
};

export type ReviewResult = {
	ok: boolean;
	summary: { entries: number; errors: number; warnings: number };
	preview: string | null;
	entries: EntryReview[];
	emptyMessage?: string;
};

export class ReviewError extends Error {}
