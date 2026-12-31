import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "notebook-syntax.log");

let initialized = false;
let writable = true;

export type NotebookIssueMeta = {
	rule: string;
	line?: number;
	column?: number;
	/** Original source text, when the logged snippet is rewritten. */
	source?: string;
	detail?: string;
};

export type NotebookIssue = NotebookIssueMeta & {
	file: string;
	snippet: string;
	issue: string;
	action: string;
};

export type NotebookMark = {
	kind: "strike" | "insertion" | "note" | "caret" | "margin";
	text: string;
	pen: string;
	penToken?: string;
	id?: string;
	line?: number;
	column?: number;
};

export type NotebookCapture = {
	issues: NotebookIssue[];
	marks: NotebookMark[];
};

let capture: NotebookCapture | null = null;

/** While a capture is active, issues are collected in memory and the log file is left alone. */
export function startNotebookCapture(): NotebookCapture {
	capture = { issues: [], marks: [] };
	return capture;
}

export function stopNotebookCapture() {
	capture = null;
}

export function captureNotebookIssues<T>(fn: () => T): { result: T; capture: NotebookCapture } {
	const previous = capture;
	const current = startNotebookCapture();
	try {
		return { result: fn(), capture: current };
	} finally {
		capture = previous;
	}
}

export function recordNotebookMark(mark: NotebookMark) {
	capture?.marks.push(mark);
}

function tryWrite(fn: () => void) {
	if (!writable) return;
	try {
		fn();
	} catch {
		writable = false;
	}
}

export function resetNotebookSyntaxLog() {
	if (capture) return;
	tryWrite(() => {
		fs.mkdirSync(LOG_DIR, { recursive: true });
		fs.writeFileSync(LOG_FILE, "", "utf8");
		initialized = true;
	});
	if (!writable) initialized = true;
}

function ensureLog() {
	if (!initialized) resetNotebookSyntaxLog();
}

export function logNotebookSyntax(
	file: string,
	snippet: string,
	issue: string,
	action: string,
	meta?: NotebookIssueMeta,
) {
	if (capture) {
		capture.issues.push({ rule: "markup/other", ...meta, file, snippet, issue, action });
		return;
	}
	ensureLog();
	if (!writable) return;
	const line = `${file}\t${snippet.replace(/\s+/g, " ").slice(0, 80)}\t${issue}\t${action}\n`;
	tryWrite(() => {
		fs.appendFileSync(LOG_FILE, line, "utf8");
	});
}

export function notebookLogPath() {
	return LOG_FILE;
}
