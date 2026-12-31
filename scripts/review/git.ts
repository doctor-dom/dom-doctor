import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ReviewError } from "./types.ts";

export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

export function git(args: string[], cwd: string, env?: NodeJS.ProcessEnv): string {
	return execFileSync("git", args, { cwd, env: env ?? process.env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

export function tryGit(args: string[], cwd: string): string | null {
	try {
		return git(args, cwd);
	} catch {
		return null;
	}
}

const split = (out: string) => out.split("\0").filter(Boolean);

/** Content paths changed between two commits. Renames appear as a delete and an add. */
export function changedBetween(base: string, head: string, cwd: string): string[] {
	return split(git(["diff", "--name-only", "--no-renames", "-z", base, head, "--", "src/content"], cwd));
}

export function stagedChanges(cwd: string): string[] {
	return split(git(["diff", "--cached", "--name-only", "--no-renames", "-z", "--", "src/content"], cwd));
}

export function workingChanges(cwd: string): string[] {
	const out = tryGit(["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", "src/content"], cwd);
	if (out === null) throw new ReviewError("--changed needs a git repository.");
	return split(out).map((line) => line.slice(3));
}

export function commitExists(ref: string, cwd: string): boolean {
	return !/^0+$/.test(ref) && tryGit(["cat-file", "-e", `${ref}^{commit}`], cwd) !== null;
}

/** Check out src/content from the index, or from a commit, into a temporary folder. */
export function snapshot(cwd: string, commit?: string): { root: string; dispose: () => void } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dom-doctor-review-"));
	const root = path.join(dir, "tree");
	fs.mkdirSync(path.join(root, "src", "content"), { recursive: true });
	const dispose = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	try {
		let env = process.env;
		if (commit) {
			env = { ...process.env, GIT_INDEX_FILE: path.join(dir, "index") };
			git(["read-tree", commit], cwd, env);
		}
		const files = split(git(["ls-files", "-z", "--", "src/content"], cwd, env));
		if (files.length) {
			execFileSync("git", ["checkout-index", "-z", "--stdin", "-f", `--prefix=${root.replace(/\\/g, "/")}/`], {
				cwd,
				env,
				input: files.join("\0") + "\0",
				stdio: ["pipe", "ignore", "pipe"],
			});
		}
		return { root, dispose };
	} catch (error) {
		dispose();
		throw error;
	}
}
