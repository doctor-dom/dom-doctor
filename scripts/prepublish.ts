import fs from "node:fs";
import { parseArgs } from "node:util";
import { startNotebookCapture } from "../src/lib/notebook-log.ts";
import { changedBetween, commitExists, EMPTY_TREE, git, snapshot, stagedChanges, tryGit, workingChanges } from "./review/git.ts";
import { writePreviews } from "./review/preview/index.ts";
import { formatText, useColor } from "./review/report.ts";
import { affectedEntries, contentInput, LEGEND, listContent, loadLegend, REPO_ROOT, reviewAll, summarize } from "./review/run.ts";
import { ReviewError } from "./review/types.ts";

const GUARDED = /^refs\/heads\/(main|master)$/;

type Job = { label: string; changed: string[]; commit?: string; staged?: boolean };

/** Review a snapshot of content. Errors block anywhere; warnings block in affected entries. */
async function runGate(job: Job, preview: boolean): Promise<boolean> {
	if (!job.changed.length) {
		console.log(`Pre-publish (${job.label}): no content changes.`);
		return true;
	}
	const snap = job.staged || job.commit ? snapshot(REPO_ROOT, job.commit) : { root: REPO_ROOT, dispose() {} };
	try {
		startNotebookCapture();
		loadLegend(snap.root);
		const affected = affectedEntries(snap.root, job.changed);
		const files = listContent(snap.root);
		const inputs = files.map((f) => contentInput(snap.root, f, affected.has(f)));
		if (!files.includes(LEGEND)) inputs.push({ file: LEGEND, target: LEGEND, kind: "legend", source: "", changed: affected.has(LEGEND) });

		const reviewed = await reviewAll(inputs);
		const result = summarize(reviewed.filter((e) => e.changed || e.findings.length));
		result.summary.entries = reviewed.filter((e) => e.collection !== "legend").length;

		startNotebookCapture();
		if (preview) await writePreviews(result, { root: snap.root, only: (e) => e.changed || e.findings.some((f) => f.severity === "error") });

		console.log(`Pre-publish check (${job.label})\n`);
		process.stdout.write(result.entries.length ? formatText(result, { color: useColor() }) : "PASS  No remaining entries are affected.\n");
		if (!result.ok) console.error(`\nPre-publish check failed. Fix the problems above, then try again.`);
		return result.ok;
	} finally {
		snap.dispose();
	}
}

function baseFor(ref: string | undefined): string | null {
	if (ref && commitExists(ref, REPO_ROOT)) return ref;
	return null;
}

function pushJobs(stdin: string): Job[] {
	const jobs: Job[] = [];
	for (const line of stdin.split(/\r?\n/)) {
		const [, local, remoteRef, remote] = line.trim().split(/\s+/);
		if (!remoteRef || !GUARDED.test(remoteRef) || /^0+$/.test(local)) continue;
		// A new remote branch publishes everything. An unknown remote tip will be rejected by git anyway.
		const base = /^0+$/.test(remote) ? EMPTY_TREE : baseFor(remote);
		if (!base) continue;
		jobs.push({ label: `push to ${remoteRef.replace("refs/heads/", "")}`, changed: changedBetween(base, local, REPO_ROOT), commit: local });
	}
	return jobs;
}

async function main(): Promise<number> {
	let values;
	try {
		({ values } = parseArgs({
			options: {
				hook: { type: "string" },
				ci: { type: "boolean" },
				base: { type: "string" },
				"no-preview": { type: "boolean" },
			},
		}));
	} catch (error: any) {
		throw new ReviewError(error.message);
	}
	const preview = !values["no-preview"];
	let jobs: Job[];

	if (values.hook === "pre-commit") {
		const branch = tryGit(["symbolic-ref", "-q", "HEAD"], REPO_ROOT)?.trim() ?? "";
		if (!GUARDED.test(branch)) return 0;
		jobs = [{ label: `commit on ${branch.replace("refs/heads/", "")}`, changed: stagedChanges(REPO_ROOT), staged: true }];
	} else if (values.hook === "pre-push") {
		jobs = pushJobs(fs.readFileSync(0, "utf8"));
	} else if (values.hook) {
		throw new ReviewError(`Unknown hook "${values.hook}".`);
	} else if (values.ci) {
		const head = git(["rev-parse", "HEAD"], REPO_ROOT).trim();
		const base = baseFor(values.base);
		if (base) jobs = [{ label: "CI", changed: changedBetween(base, head, REPO_ROOT), commit: head }];
		else {
			// Without a known base, check every entry for errors only.
			console.log("Pre-publish: no base commit, so only errors will block.");
			jobs = [{ label: "CI", changed: ["(unknown base)"], commit: head }];
		}
	} else {
		const upstream = tryGit(["merge-base", "HEAD", "@{upstream}"], REPO_ROOT)?.trim();
		const changed = new Set([...workingChanges(REPO_ROOT), ...(upstream ? changedBetween(upstream, "HEAD", REPO_ROOT) : [])]);
		jobs = [{ label: "unpushed and uncommitted changes", changed: [...changed] }];
	}

	let ok = true;
	for (const job of jobs) {
		if (values.hook && !job.changed.length) continue;
		ok = (await runGate(job, preview)) && ok;
	}
	return ok ? 0 : 1;
}

main().then(
	(code) => {
		process.exitCode = code;
	},
	(error) => {
		console.error(`Pre-publish check couldn't run: ${error instanceof ReviewError ? error.message : (error?.stack ?? error)}`);
		process.exitCode = 2;
	},
);
