import type { Finding, Severity } from "./types.ts";

type Rule = { severity: Severity; message: string; effect: string; fix: string };

const error = (message: string, fix: string, effect = "fails."): Rule => ({ severity: "error", message, effect, fix });
const warning = (message: string, effect: string, fix: string): Rule => ({ severity: "warning", message, effect, fix });

const FIGURE_FIX = 'save the image in src/content/figures/ and write "![caption](../figures/file.png)".';

/** Placeholders: {s} snippet, {f} field, {d} detail, {x} extra. */
export const rules = {
	"yaml/invalid": error("Front matter can't be parsed: {d}", 'quote values that contain ":" or "#" and check the indentation.'),
	"yaml/unclosed": error("Front matter has no closing --- line.", "add --- on its own line after the last field."),
	"yaml/missing": error("This entry has no front matter.", "start the file with the required fields between --- lines: {x}."),

	"field/missing": error('Required field "{f}" is missing.', "add {f}: {x} to the front matter."),
	"field/invalid-enum": error('{f} "{d}" is not an allowed value.', "use {x}."),
	"field/invalid-date": error('{f} "{d}" is not a valid date.', "use a date such as 2026-12-30."),
	"field/invalid-boolean": error('{f} "{d}" is not true or false.', "use true or false without quotes."),
	"field/invalid-url": error('{f} "{d}" is not a valid URL.', "use a full URL starting with https://, or remove the field."),
	"field/invalid-repo": error('{f} "{d}" is not a plain repository name.', 'use only the name under doctor-dom, such as "dom-doctor".'),
	"field/invalid-type": error("{f} should be {x}, but is {d}.", "write {f} as {x}."),
	"field/unknown": warning('Unknown field "{f}".', "ignores the field.", "remove it or rename it to one of: {x}."),
	"field/markup-in-plain": warning("{f} contains notebook markup: {s}", "shows the markup as typed.", "remove the markup or move it to a prose field or the body."),
	"field/null-date": warning("{f} is empty.", "treats it as 1970-01-01.", "use a date such as 2026-12-30."),

	"file/mdx": warning("MDX files are not supported.", "skips the file because no MDX integration is installed.", "rename the file to .md."),
	"file/unknown-landing": warning('"{d}" is not a landing page.', "ignores the file.", "name it {x}."),
	"file/stray": warning("This file is outside every collection.", "ignores the file.", "move it into one of: {x}."),

	"legend/missing": warning("The pen legend is missing or empty.", "uses the fallback blue pen.", "add src/content/legend.md with a default: #rrggbb line."),
	"legend/invalid-line": warning('"{s}" is not a valid pen definition.', "skips the line.", "write it as name: #rrggbb."),
	"legend/duplicate-pen": warning('Pen "{d}" is defined more than once.', "keeps the later definition.", "remove one of the definitions."),

	"pen/invalid-hex": warning('"{d}" in {s} is not a valid hex pen.', "uses the default pen and shows the token as text.", "use six hex digits followed by a space, such as #c2512a."),
	"mark/empty": warning("{s} has no text.", "omits the mark.", "add text inside the mark or remove it."),
	"mark/unclosed": warning("Unmatched {d} in: {s}", "shows the markup as typed.", "close the mark, or put literal characters in backticks."),
	"mark/split": warning("{s} contains formatting that breaks the mark.", "shows the markup as typed.", "keep only plain text inside the mark."),
	"mark/unsupported-place": warning("{d} markup in {x} is not processed: {s}", "shows the markup as typed.", "move the mark into a paragraph or heading."),
	"mark/nested": warning("{s} contains nested markup.", "{x}", "keep only plain text inside the mark."),
	"markup/other": warning("{s}: {d}", "{x}.", "check the markup against docs/notebook-syntax.html."),

	"margin/unmatched-id": warning("^((#{d})) has no matching Margin[{d}]: line.", "keeps the caret and draws no arrow.", 'add "Margin[{d}]: your note" as its own paragraph below.'),
	"margin/hex-like-id": warning("^((#{d})) looks like a color and has no note.", "keeps the caret and draws no arrow.", 'write "^((#{d} your note))" for a colored note, or add a Margin[{d}]: line.'),
	"margin/no-caret": warning("Margin[{d}]: has no matching ^((#{d})) caret.", "shows a hanging note with no arrow.", "add ^((#{d})) in the text or fix the id."),
	"margin/duplicate-id": warning("Margin[{d}]: is defined more than once.", "shows the extra note as a hanging note.", "give each note its own id."),
	"margin/reused-caret": warning("The caret id ^((#{d})) is used more than once.", "fills only the first caret.", "give each caret its own id."),
	"margin/invalid-id": warning('"{d}" is not a valid caret id.', "shows the id itself as the note.", "start the id with a letter and use only letters, digits, - and _."),
	"margin/cross-field": warning('The caret ^((#{d})) and its Margin[{d}]: line are in different places ({x}).', "can't connect them.", "keep both in the same field or both in the body, or use an inline ^((note))."),
	"margin/merged": warning("A Margin line shares a paragraph with other text: {s}", "{x}", "put a blank line before and after each Margin line."),
	"margin/detached": warning("There is a space before {s}.", "anchors the arrow to the caret instead of the word.", "remove the space so ^(( touches the word."),
	"margin/empty": warning("{s} has no note text.", "renders an empty note.", "add the note after the colon."),

	"html/raw": warning("Raw HTML {s} in the content.", "passes it through as HTML, so unknown tags disappear.", "put literal angle brackets in backticks, or use markdown."),

	"figure/wikilink": error("{s} is an Obsidian image link.", FIGURE_FIX),
	"figure/remote": error("{s} points to a remote image.", FIGURE_FIX),
	"figure/root-path": error("{s} uses a root path.", FIGURE_FIX),
	"figure/outside": error("{s} points outside src/content/figures/.", FIGURE_FIX),
	"figure/invalid-path": error("{s} has an invalid image path.", FIGURE_FIX),
	"figure/missing": error("Figure {d} was not found in src/content/figures/.", "add the file there or correct the path, including upper and lower case."),
	"figure/too-large": error("Figure {d} is larger than 25 MiB.", "shrink or compress the source image."),
	"figure/unsupported": error("Figure {d} uses an unsupported format.", "use png, jpeg, webp, gif, or svg."),
	"figure/unreadable": error("Figure {d} can't be read as an image.", "replace it with a valid image file."),
	"figure/empty-alt": warning("{s} has no alt text.", "omits the figure.", "add a caption inside the square brackets."),
	"figure/unknown-attr": warning('Unknown figure option "{d}" in {s}.', "ignores the option.", "use width=<pixels> and align=left|center|right."),
	"figure/invalid-width": warning('Figure width "{d}" is not a positive number.', "uses the full column width.", "use a number of pixels, such as width=480."),
	"figure/invalid-align": warning('Figure alignment "{d}" is not valid.', "centers the figure.", "use left, center, or right."),
	"figure/inline": warning("{s} shares a paragraph with other content.", "doesn't render it as a notebook figure.", "put the image on its own line with a blank line before and after."),
} satisfies Record<string, Rule>;

export type RuleId = keyof typeof rules;

export type FindingInput = {
	line?: number;
	column?: number;
	field?: string | null;
	snippet?: string;
	detail?: string;
	extra?: string;
	/** Internal key used to suppress findings explained by a more specific one. */
	explains?: string[];
};

export type Draft = Finding & { detail: string; explains: string[] };

export function isRule(id: string): id is RuleId {
	return Object.hasOwn(rules, id);
}

export function finding(file: string, rule: RuleId, input: FindingInput = {}): Draft {
	const def: Rule = rules[rule];
	const snippet = input.snippet ?? "";
	const values: Record<string, string> = {
		s: snippet.replace(/\s+/g, " ").trim(),
		f: input.field ?? "",
		d: input.detail ?? "",
		x: input.extra ?? "",
	};
	const fill = (text: string) => text.replace(/\{([sfdx])\}/g, (_, key: string) => values[key]);
	return {
		file,
		line: input.line ?? 1,
		column: input.column ?? 1,
		field: input.field ?? null,
		severity: def.severity,
		rule,
		message: fill(def.message),
		snippet,
		effect: fill(def.effect),
		fix: fill(def.fix),
		detail: input.detail ?? "",
		explains: input.explains ?? [],
	};
}

export function finalize(drafts: Draft[]): Finding[] {
	const explained = new Set(drafts.flatMap((d) => d.explains));
	const seen = new Set<string>();
	return drafts
		.filter((d) => !explained.has(`${d.rule}:${d.detail}`) && !explained.has(`${d.rule}@${d.field ?? ""}:${d.line}`))
		.sort((a, b) => a.line - b.line || a.column - b.column)
		.filter((d) => {
			const key = `${d.file}:${d.line}:${d.field ?? ""}:${d.rule}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.map(({ detail: _detail, explains: _explains, ...rest }) => rest);
}
