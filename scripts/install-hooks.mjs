// Copies .githooks into the repository's hooks folder. Never changes git config.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MARKER = "# dom-doctor-prepublish";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function git(...args) {
	try {
		return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

function writeHook(file, content) {
	fs.writeFileSync(file, content.replace(/\r\n/g, "\n"), { mode: 0o755 });
	fs.chmodSync(file, 0o755);
}

function install() {
	if (process.env.CI) return;
	const top = git("rev-parse", "--show-toplevel");
	if (!top || fs.realpathSync(top) !== fs.realpathSync(root)) return;

	let hooksDir = path.resolve(root, git("rev-parse", "--git-common-dir"), "hooks");
	const custom = git("config", "--get", "core.hooksPath");
	let dispatcherDir = null;

	if (custom) {
		const customDir = path.resolve(root, custom);
		const original = path.join(customDir, ".cursor-original-hooks-path");
		if (!fs.existsSync(original) || !fs.existsSync(path.join(customDir, ".dispatcher"))) {
			console.warn(`dom-doctor: core.hooksPath is set to ${custom}, so the pre-publish hooks were not installed.`);
			return;
		}
		dispatcherDir = customDir;
		hooksDir = path.resolve(root, fs.readFileSync(original, "utf8").trim());
	}

	fs.mkdirSync(hooksDir, { recursive: true });
	for (const name of fs.readdirSync(path.join(root, ".githooks"))) {
		const target = path.join(hooksDir, name);
		if (fs.existsSync(target) && !fs.readFileSync(target, "utf8").includes(MARKER)) {
			console.warn(`dom-doctor: kept the existing ${name} hook at ${target}. The pre-publish hook was not installed.`);
			continue;
		}
		writeHook(target, fs.readFileSync(path.join(root, ".githooks", name), "utf8"));

		if (dispatcherDir) {
			const entry = path.join(dispatcherDir, name);
			if (!fs.existsSync(entry)) writeHook(entry, fs.readFileSync(path.join(dispatcherDir, ".dispatcher"), "utf8"));
		}
	}
}

try {
	install();
} catch (error) {
	console.warn(`dom-doctor: couldn't install the pre-publish hooks (${error.message}).`);
}
