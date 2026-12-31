import { DISCLAIMER, noteMeta, profileLinks, profileMeta, projectMeta, reviewMeta, sectionPages, SITE_URL } from "../../../src/lib/page-meta.ts";
import { sandboxGitHubUrl } from "../../../src/lib/sandbox-source.ts";
import type { EntryReview } from "../types.ts";

export type Renderer = {
	body: (source: string) => Promise<string>;
	prose: (source: unknown, inline?: boolean) => Promise<string>;
};

export type Page = { title: string; current: string; main: string; extra?: { current: string; label: string; main: string }; notes: string[] };

export function esc(value: unknown): string {
	return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const missing = (key: string) => `[missing ${key}]`;

function text(data: Record<string, any>, key: string): string {
	const v = data[key];
	return v === undefined || v === null || v === "" ? missing(key) : String(v);
}

/** Fill a metadata template, then escape it. Missing dates become placeholders. */
function meta(data: Record<string, any>, dateKey: string, keys: string[], format: (d: any) => string): string {
	const filled: Record<string, any> = {};
	for (const k of keys) filled[k] = text(data, k);
	const date = data[dateKey] == null ? new Date(NaN) : new Date(data[dateKey]);
	const valid = !Number.isNaN(date.valueOf());
	filled[dateKey] = valid ? date : new Date(0);
	const out = format(filled);
	return esc(valid ? out : out.replace("1970-01-01", missing(dateKey)));
}

const disclaimer = `<p class="disclaimer">${esc(DISCLAIMER)}</p>`;
const prose = (html: string) => `<div class="notebook-prose">${html}</div>`;
const link = (href: string, label: string) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;

export async function renderPage(entry: EntryReview, r: Renderer, context: { profile?: Record<string, any> } = {}): Promise<Page> {
	const { data, body, name } = entry.source;
	const notes: string[] = [];
	const current = entry.collection === "profile" ? "about" : entry.collection === "sandboxes" ? "sandbox" : entry.collection;

	if (!data) {
		return { title: name, current, main: prose(await r.body(body)), notes: ["Front matter couldn't be read, so only the body is shown."] };
	}

	switch (entry.collection) {
		case "notes": {
			const title = text(data, "title");
			return {
				title, current, notes,
				main: `<h1>${esc(title)}</h1><p class="notebook-meta">${meta(data, "date", ["status", "setting"], noteMeta)}</p>${await r.prose(data.summary)}${prose(await r.body(body))}${disclaimer}`,
			};
		}
		case "projects": {
			const title = text(data, "title");
			const links = [["repo", "Repository"], ["live", "Live demo"], ["docs", "Documentation"]]
				.filter(([k]) => data[k])
				.map(([k, label]) => `<li><a href="${esc(data[k])}">${label}</a></li>`)
				.join("");
			return {
				title, current, notes,
				main: `<h1>${esc(title)}</h1><p class="notebook-meta">${meta(data, "updated", ["status", "audience", "role"], projectMeta)}</p>${await r.prose(data.summary)}<ul>${links}</ul>${prose(await r.body(body))}`,
			};
		}
		case "reviews": {
			const tool = text(data, "tool");
			const repeat = typeof data.wouldRepeat === "boolean" ? (data.wouldRepeat ? "yes" : "no") : missing("wouldRepeat");
			return {
				title: `Review · ${tool}`, current, notes,
				main:
					`<h1>${esc(tool)}</h1><p class="notebook-meta">${meta(data, "asOf", ["category", "setting", "stillUsing"], reviewMeta)}</p>` +
					`<p><strong>Summary.</strong> ${await r.prose(data.summary, true)}</p>` +
					`<p><strong>Would repeat?</strong> ${repeat} · <strong>Conflicts:</strong> ${esc(data.conflicts ?? "none")}</p>` +
					`${prose(await r.body(body))}${disclaimer}`,
			};
		}
		case "sandboxes": {
			const title = text(data, "title");
			const isPublic = data.visibility === "public";
			let details = "";
			if (isPublic) {
				const repo = text(data, "repo");
				let gh = "";
				try {
					gh = ` · ${link(sandboxGitHubUrl(repo), "GitHub")}`;
				} catch {}
				details = `${esc(data.runtime ?? "link")} · doctor-dom/${esc(repo)}${gh}${data.live ? ` · ${link(data.live, "live")}` : ""} · `;
			}
			if (body.trim()) notes.push("The live site shows only this row. The body of a sandbox entry isn't displayed.");
			const page = sectionPages.sandbox;
			return {
				title: page.heading, current, notes,
				main: `<h1>${page.heading}</h1><p class="notebook-meta">${esc(page.meta)}</p><ul class="entry-list"><li>${data.live ? link(data.live, title) : `<strong>${esc(title)}</strong>`} <span class="meta">${details}${await r.prose(data.summary, true)}</span></li></ul>`,
			};
		}
		case "profile": {
			const list = async (heading: string, items: unknown) => {
				if (!Array.isArray(items) || !items.length) return "";
				const rows: string[] = [];
				for (const item of items) rows.push(`<li>${await r.prose(item, true)}</li>`);
				return `<h2>${heading}</h2><ul>${rows.join("")}</ul>`;
			};
			const links = profileLinks(data);
			const about =
				`<h1>About</h1><p class="notebook-meta">${esc(data.role)}</p>` +
				((await r.prose(data.longBio)) || `<p>Add <code>longBio</code> in <code>src/content/profile/index.md</code>.</p>`) +
				(await list("Affiliations", data.affiliations)) +
				(await list("Disclosures", data.disclosures)) +
				(links.length ? `<h2>Canonical profiles</h2><ul>${links.map((l) => `<li><a href="${esc(l.href)}">${l.label}</a></li>`).join("")}</ul>` : "") +
				`${prose(await r.body(body))}${disclaimer}`;
			const home =
				homeHead(data) +
				((await r.prose(data.shortBio)) || `<p>Short introduction goes in <code>src/content/profile/index.md</code> (<code>shortBio</code>).</p>`) +
				(links.length ? `<p>${links.map((l) => `<a href="${esc(l.href)}">${l.label}</a>`).join(" · ")}</p>` : "");
			return { title: data.name ? `About · ${data.name}` : "About", current, main: about, extra: { current: "home", label: "Home page (profile section)", main: home }, notes };
		}
		default: {
			const content = body.trim() ? prose(await r.prose(body)) : "";
			notes.push("Only the top of the page is shown.");
			if (name === "home") return { title: "dom.doctor", current: "home", main: homeHead(context.profile ?? {}) + content, notes };
			const page = sectionPages[name as keyof typeof sectionPages];
			if (!page) return { title: name, current: "", main: content, notes: [] };
			return { title: page.heading, current: name, main: `<h1>${page.heading}</h1><p class="notebook-meta">${esc(page.meta)}</p>${content}`, notes };
		}
	}
}

function homeHead(data: Record<string, any>) {
	return `<h1>${esc(data.name || "Name (fill in profile)")}</h1><p class="notebook-meta">${esc(profileMeta({ role: data.role ?? "", focus: data.focus ?? "" }))}</p>`;
}

export function absolutize(html: string): string {
	return html.replace(/(<a\b[^>]*?\shref=")\/(?!\/)/g, `$1${SITE_URL}/`);
}
