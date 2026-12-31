import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { startNotebookCapture } from "../../src/lib/notebook-log.ts";
import { inferKind, reviewEntry } from "./entry.ts";
import { writePreviews } from "./preview/index.ts";
import { formatJson, formatText } from "./report.ts";
import { finalize, finding } from "./rules.ts";
import { affectedEntries, loadLegend, REPO_ROOT, selectAndReview, summarize } from "./run.ts";
import type { EntryKind } from "./types.ts";

const FRONT = `---
title: "Lab update"
date: 2026-12-30
setting: "Bench"
status: "research"
summary: "A short summary."
draft: true
---
`;
// Body starts on line 9.

let tmp: string;
let root: string;

before(() => {
	startNotebookCapture();
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), "review-test-"));
	root = path.join(tmp, "repo");
	fs.mkdirSync(path.join(root, "src/content/figures"), { recursive: true });
	fs.mkdirSync(path.join(root, "src/content/notes"), { recursive: true });
	fs.writeFileSync(path.join(root, "src/content/legend.md"), "default: #1f4fd1\nred: #c2512a\n");
	fs.copyFileSync(path.join(REPO_ROOT, "src/content/figures/syntax-specimen.png"), path.join(root, "src/content/figures/plate.png"));
	fs.writeFileSync(path.join(root, "src/content/figures/broken.png"), "not an image");
	fs.writeFileSync(path.join(root, "src/content/figures/doc.bmp"), "x");
	loadLegend(root);
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function check(source: string, kind: EntryKind = "notes", name = "lab.md") {
	const target = kind === "legend" ? "src/content/legend.md" : `src/content/${kind}/${name}`;
	return reviewEntry({ file: target, target, kind, source });
}
const body = (text: string) => check(FRONT + text);
const ids = async (p: ReturnType<typeof check>) => (await p).findings.map((f) => f.rule);

test("valid entry passes and records marks", async () => {
	const entry = await body("I ~~red waited~~ ++shipped++ it^((#a)) and `x`^((fine)).\n\nMargin[a]: red a note\n\n![Plate](../figures/plate.png){width=300 align=left}\n\nUse `++` and C++ here.\n");
	assert.deepEqual(entry.findings, []);
	assert.equal(entry.draft, true);
	assert.deepEqual(entry.marks.map((m) => [m.line, m.kind, m.penToken]), [[9, "strike", "red"], [9, "insertion", null], [9, "caret", null], [9, "note", null], [11, "margin", "red"]]);
});

test("consecutive margin paragraphs are all filled", async () => {
	assert.deepEqual(await ids(body("A^((#a)) B^((#b))\n\nMargin[a]: one\n\nMargin[b]: two\n")), []);
});

test("front matter errors", async () => {
	const cases: [string, string, string][] = [
		['status: "research"', 'status: "lab"', "field/invalid-enum"],
		["date: 2026-12-30", "date: soon", "field/invalid-date"],
		["date: 2026-12-30", "date:", "field/null-date"],
		["draft: true", 'draft: "yes"', "field/invalid-boolean"],
		['setting: "Bench"\n', "", "field/missing"],
		['setting: "Bench"', "setting: 4", "field/invalid-type"],
		["draft: true", "draft: true\ntags: x", "field/unknown"],
		['title: "Lab update"', 'title: "++Lab++"', "field/markup-in-plain"],
		['title: "Lab update"', "title: a: b", "yaml/invalid"],
	];
	for (const [from, to, rule] of cases) assert.deepEqual(await ids(check(FRONT.replace(from, to))), [rule], to);
	assert.deepEqual(await ids(check("Just text")), ["yaml/missing"]);
	assert.deepEqual(await ids(check("---\ntitle: x\n")), ["yaml/unclosed"]);
	const sandbox = "---\ntitle: t\nsummary: s\nvisibility: public\nrepo: https://x.y/z\nlive: nope\nupdated: 2026-01-01\n---\n";
	assert.deepEqual(await ids(check(sandbox, "sandboxes")), ["field/invalid-repo", "field/invalid-url"]);
});

test("body is still checked when YAML is broken", async () => {
	assert.deepEqual(await ids(check("---\ntitle: a: b\n---\nText^((#gone))\n")), ["yaml/invalid", "margin/unmatched-id"]);
});

test("markup warnings", async () => {
	const cases: [string, string][] = [
		["A ++#c2512 word++ b", "pen/invalid-hex"],
		["A ~~#12 word~~ b", "pen/invalid-hex"],
		["A ++ ++ b", "mark/empty"],
		["A ++open mark", "mark/unclosed"],
		["A ~~open mark", "mark/unclosed"],
		["A^((open note", "mark/unclosed"],
		["A ++very **bold** move++ b", "mark/split"],
		["| a |\n| - |\n| ++b++ |", "mark/unsupported-place"],
		["A ~~very **bold**~~ b", "mark/nested"],
		["A^((see ++this++)) b", "mark/nested"],
		["A^((#x)) b", "margin/unmatched-id"],
		["A^((#abcdef)) b", "margin/hex-like-id"],
		["Margin[x]: note", "margin/no-caret"],
		["A^((#x))\n\nMargin[x]: one\n\nMargin[x]: two", "margin/duplicate-id"],
		["A^((#x)) B^((#x))\n\nMargin[x]: one", "margin/reused-caret"],
		["A^((#1x))\n\nMargin[1x]: one", "margin/invalid-id"],
		["A^((#x)) B^((#y))\n\nMargin[x]: one\nMargin[y]: two", "margin/merged"],
		["A^((#x))\nMargin[x]: one", "margin/merged"],
		["A ^((note)) b", "margin/detached"],
		["Margin:", "margin/empty"],
		["See <repo> here", "html/raw"],
	];
	for (const [text, rule] of cases) assert.deepEqual(await ids(body(text)), [rule], text);
});

test("prose fields", async () => {
	const entry = await check(FRONT.replace("A short summary.", "Summary^((#x))") + "Margin[x]: note\n");
	assert.deepEqual(entry.findings.map((f) => [f.rule, f.field, f.line]), [["margin/cross-field", "summary", 6]]);
	const profile = await check("---\nname: A\naffiliations:\n  - fine\n  - see <b>this\n---\n", "profile", "index.md");
	assert.deepEqual(profile.findings.map((f) => [f.field, f.line]), [["affiliations[1]", 5]]);
});

test("figure problems", async () => {
	const cases: [string, string][] = [
		["![a](../figures/none.png)", "figure/missing"],
		["![a](../figures/Plate.png)", "figure/missing"],
		["![a](https://example.com/a.png)", "figure/remote"],
		["![a](/a.png)", "figure/root-path"],
		["![a](./a.png)", "figure/outside"],
		["![[a.png]]", "figure/wikilink"],
		["![a](../figures/doc.bmp)", "figure/unsupported"],
		["![a](../figures/broken.png)", "figure/unreadable"],
		["![](../figures/plate.png)", "figure/empty-alt"],
		["![a](../figures/plate.png){width=big}", "figure/invalid-width"],
		["![a](../figures/plate.png){align=top}", "figure/invalid-align"],
		["![a](../figures/plate.png){size=3}", "figure/unknown-attr"],
		["Text ![a](../figures/plate.png) more", "figure/inline"],
	];
	for (const [text, rule] of cases) assert.deepEqual(await ids(body(text)), [rule], text);
});

test("file and legend problems", async () => {
	assert.deepEqual(await ids(check(FRONT, "notes", "lab.mdx")), ["file/mdx"]);
	assert.deepEqual(await ids(check("Hello", "landings", "about.md")), ["file/unknown-landing"]);
	assert.deepEqual(await ids(check("Hello", "landings", "home.md")), []);
	assert.deepEqual(await ids(check("red: nope\nblue: #000000\nblue: #111111\n", "legend")), ["legend/invalid-line", "legend/duplicate-pen"]);
	assert.deepEqual(await ids(check("", "legend")), ["legend/missing"]);
});

test("line numbers with Windows line endings", async () => {
	const source = (FRONT.replace('"research"', '"lab"') + "First\nsecond^((#x))\n\n![a](../figures/none.png)\n").replace(/\n/g, "\r\n");
	const entry = await check(source);
	assert.deepEqual(entry.findings.map((f) => [f.line, f.column]), [[5, 9], [10, 7], [12, 1]]);
	const broken = await check("---\r\na: 1\r\nb: c: d\r\n---\r\n");
	assert.equal(broken.findings[0].line, 3);
});

test("duplicates and explained findings are dropped", () => {
	const out = finalize([
		finding("f", "margin/unmatched-id", { line: 2, detail: "x" }),
		finding("f", "margin/merged", { line: 4, explains: ["margin/unmatched-id:x"] }),
		finding("f", "html/raw", { line: 3 }),
		finding("f", "html/raw", { line: 3, column: 9 }),
	]);
	assert.deepEqual(out.map((f) => f.rule), ["html/raw", "margin/merged"]);
	assert.equal("explains" in out[0], false);
});

test("collection inference", () => {
	assert.equal(inferKind("/tmp/x.md", FRONT), "notes");
	assert.equal(inferKind("/tmp/x.md", "---\ntool: a\n---\n"), "reviews");
	assert.equal(inferKind("/tmp/projects/x.md", "text"), "projects");
	assert.throws(() => inferKind("/tmp/x.md", "text"));
});

test("changed figures and legend pull in dependents", () => {
	fs.writeFileSync(path.join(root, "src/content/notes/a.md"), FRONT + "![a](../figures/plate.png)\n");
	fs.writeFileSync(path.join(root, "src/content/notes/b.md"), FRONT);
	assert.deepEqual([...affectedEntries(root, ["src/content/figures/plate.png"])], ["src/content/notes/a.md"]);
	assert.equal(affectedEntries(root, ["src/content/legend.md"]).size, 3);
});

test("reports and gating", async () => {
	const warn = await body("Text^((#url))\n");
	const clean = await check(FRONT, "notes", "ok.md");
	const result = summarize([warn, clean]);
	assert.equal(result.ok, false);
	assert.equal(summarize([warn], { allowWarnings: true }).ok, true);
	assert.equal(summarize([{ ...warn, changed: false }]).ok, true);

	const text = formatText(result);
	assert.match(text, /src\/content\/notes\/lab\.md \(notes, draft\)/);
	assert.match(text, /9:5\s+warning\s+margin\/unmatched-id/);
	assert.match(text, /FAIL {2}2 entries checked: 1 warning in 1 file\./);
	assert.doesNotMatch(text, /ok\.md|\x1b/);
	assert.match(formatText(result, { marks: true }), /ok\.md/);
	assert.equal(formatText(summarize([], { emptyMessage: "Nothing." })), "Nothing.\n");

	const json = JSON.parse(formatJson(result));
	assert.deepEqual(json.summary, { entries: 2, errors: 0, warnings: 1 });
	assert.deepEqual(Object.keys(json.entries[0]), ["file", "collection", "draft", "preview", "findings"]);
});

test("mock-ups render valid and broken entries", async () => {
	const good = await body("Text^((note))\n\n![a](../figures/plate.png)\n");
	const bad = await check(FRONT.replace('title: "Lab update"\n', "").replace("2026-12-30", "soon") + "![a](../figures/none.png)\n", "notes", "bad.md");
	const dir = path.join(tmp, "out");
	const result = summarize([good, bad]);
	await writePreviews(result, { root, dir });
	const html = fs.readFileSync(path.join(dir, "notes/lab.html"), "utf8");
	assert.match(html, /data:image\/webp;base64/);
	assert.match(html, /class="sidenote"/);
	assert.match(html, /href="https:\/\/dom\.doctor\/notes" aria-current="page"/);
	const broken = fs.readFileSync(path.join(dir, "notes/bad.html"), "utf8");
	assert.match(broken, /\[missing title\]/);
	assert.match(broken, /\[missing date\]/);
	assert.match(broken, /Missing figure/);
	assert.ok(fs.existsSync(path.join(dir, "index.html")));
});

test("repository content is clean", async () => {
	const entries = await selectAndReview(REPO_ROOT, { files: [] });
	loadLegend(root);
	assert.deepEqual(entries.flatMap((e) => e.findings), []);
});

test("exit codes", () => {
	const run = (...args: string[]) =>
		spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", path.join(REPO_ROOT, "scripts/review-entries.ts"), "--no-preview", ...args], { encoding: "utf8" });
	const good = path.join(tmp, "good.md");
	const bad = path.join(tmp, "bad.md");
	fs.writeFileSync(good, FRONT);
	fs.writeFileSync(bad, FRONT + "Text^((#x))\n");
	assert.equal(run(good).status, 0);
	assert.equal(run(bad).status, 1);
	const missing = run(path.join(tmp, "nope.md"));
	assert.equal(missing.status, 2);
	assert.match(missing.stderr, /File not found/);
	assert.equal(run("--bogus").status, 2);
});
