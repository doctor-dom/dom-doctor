import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "notebook-syntax.log");

let initialized = false;
let writable = true;

function tryWrite(fn: () => void) {
	if (!writable) return;
	try {
		fn();
	} catch {
		writable = false;
	}
}

export function resetNotebookSyntaxLog() {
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
) {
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