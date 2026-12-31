import { spawn } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import { startNotebookCapture } from "../src/lib/notebook-log.ts";
import { KINDS } from "./review/entry.ts";
import { workingChanges } from "./review/git.ts";
import { writePreviews } from "./review/preview/index.ts";
import { formatJson, formatText, useColor } from "./review/report.ts";
import { REPO_ROOT, selectAndReview, summarize } from "./review/run.ts";
import { ReviewError, type EntryKind } from "./review/types.ts";

const HELP = `Usage: npm run review -- [files...] [options]

Checks notebook entries and writes HTML mock-ups to .review/.
With no files, every entry in src/content/ is checked.

  --drafts              Only entries marked draft: true
  --changed             Only entries changed in git
  --collection <name>   One of: ${KINDS.join(", ")}
  --marks               List each recognized mark and its pen
  --json                Machine-readable output (use npm run --silent review -- --json)
  --allow-warnings      Fail only on errors
  --open                Open the mock-ups in a browser
  --no-preview          Skip the mock-ups

Exit codes: 0 passed, 1 problems found, 2 the review couldn't run.
`;

function openInBrowser(file: string) {
	const [cmd, args]: [string, string[]] =
		process.platform === "win32" ? ["explorer.exe", [file]] : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
	spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

async function main(): Promise<number> {
	let parsed;
	try {
		parsed = parseArgs({
			allowPositionals: true,
			options: {
				drafts: { type: "boolean" },
				changed: { type: "boolean" },
				collection: { type: "string" },
				marks: { type: "boolean" },
				json: { type: "boolean" },
				"allow-warnings": { type: "boolean" },
				open: { type: "boolean" },
				"no-preview": { type: "boolean" },
				help: { type: "boolean", short: "h" },
			},
		});
	} catch (error: any) {
		throw new ReviewError(`${error.message}\nRun npm run review -- --help for usage.`);
	}
	const { values, positionals } = parsed;
	if (values.help) {
		process.stdout.write(HELP);
		return 0;
	}
	if (values.collection && !(KINDS as string[]).includes(values.collection)) {
		throw new ReviewError(`Unknown collection "${values.collection}". Use one of: ${KINDS.join(", ")}.`);
	}
	if (values.changed && positionals.length) throw new ReviewError("Use --changed or file paths, not both.");
	if (values.open && values["no-preview"]) throw new ReviewError("Use --open or --no-preview, not both.");

	startNotebookCapture();
	const entries = await selectAndReview(REPO_ROOT, {
		files: positionals,
		drafts: values.drafts,
		changed: values.changed ? workingChanges(REPO_ROOT) : undefined,
		collection: values.collection as EntryKind | undefined,
	});
	const result = summarize(entries, {
		allowWarnings: values["allow-warnings"],
		emptyMessage: values.changed ? "No changed entries to review." : values.drafts ? "No draft entries to review." : undefined,
	});

	startNotebookCapture();
	if (!values["no-preview"]) await writePreviews(result);

	process.stdout.write(values.json ? formatJson(result, { marks: values.marks }) : formatText(result, { marks: values.marks, color: useColor() }));
	if (values.open && result.preview) {
		const previews = entries.filter((e) => e.preview);
		openInBrowser(path.resolve(REPO_ROOT, previews.length === 1 ? previews[0].preview! : result.preview));
	}
	return result.ok ? 0 : 1;
}

main().then(
	(code) => {
		process.exitCode = code;
	},
	(error) => {
		console.error(error instanceof ReviewError ? error.message : `Review failed to run: ${error?.stack ?? error}`);
		process.exitCode = 2;
	},
);
