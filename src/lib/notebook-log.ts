import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "notebook-syntax.log");

let initialized = false;

export function resetNotebookSyntaxLog() {
	fs.mkdirSync(LOG_DIR, { recursive: true });
	fs.writeFileSync(LOG_FILE, "", "utf8");
	initialized = true;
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
	const line = `${file}\t${snippet.replace(/\s+/g, " ").slice(0, 80)}\t${issue}\t${action}\n`;
	fs.appendFileSync(LOG_FILE, line, "utf8");
}

export function notebookLogPath() {
	return LOG_FILE;
}