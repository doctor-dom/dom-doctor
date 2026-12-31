/** Page text shared by the Astro pages and the review mock-ups. */

export const SITE_URL = "https://dom.doctor";

export const nav = [
	{ href: "/", label: "bench", key: "home" },
	{ href: "/about", label: "about", key: "about" },
	{ href: "/projects", label: "projects", key: "projects" },
	{ href: "/sandbox", label: "sandbox", key: "sandbox" },
	{ href: "/reviews", label: "reviews", key: "reviews" },
	{ href: "/notes", label: "journal", key: "notes" },
	{ href: "/contact", label: "contact", key: "contact" },
	{ href: "/colophon", label: "colophon", key: "colophon" },
];

export const DISCLAIMER =
	"These pages record my own experience. They are not medical advice and not an institutional position. Listed conflicts appear on each entry. Do not include patient information in forms or correspondence.";

export const sectionPages = {
	notes: { heading: "Journal", meta: "Dated build logs when a formal review would be too heavy." },
	projects: { heading: "Projects", meta: "Catalog of repositories worth showing. Canonical code stays on GitHub." },
	reviews: { heading: "Reviews", meta: "First-person notes on tools I actually use. Not endorsements." },
	sandbox: {
		heading: "Sandbox",
		meta: "Repos on doctor-dom listed for future runners. The notebook does not clone or run them yet.",
	},
};

export const LANDING_PAGES = ["home", "notes", "projects", "reviews", "sandbox"] as const;
export type LandingPage = (typeof LANDING_PAGES)[number];

export function isoDate(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export function noteMeta(data: { date: Date; status: string; setting: string }): string {
	return `${isoDate(data.date)} · ${data.status} · ${data.setting}`;
}

export function projectMeta(data: { status: string; audience: string; role: string; updated: Date }): string {
	return `${data.status} · ${data.audience} · ${data.role} · updated ${isoDate(data.updated)}`;
}

export function reviewMeta(data: { category: string; setting: string; asOf: Date; stillUsing: string }): string {
	return `${data.category} · ${data.setting} · as of ${isoDate(data.asOf)} · still using: ${data.stillUsing}`;
}

export function profileMeta(data: { role: string; focus: string }): string {
	return `${data.role || "Role"}${data.focus ? ` · ${data.focus}` : ""}`;
}

export type ProfileLinks = {
	orcid?: string;
	github?: string;
	scholar?: string;
	institution?: string;
};

export function profileLinks(data: ProfileLinks) {
	return [
		{ label: "ORCID", href: data.orcid },
		{ label: "GitHub", href: data.github },
		{ label: "Google Scholar", href: data.scholar },
		{ label: "Institution", href: data.institution },
	].filter((link): link is { label: string; href: string } => Boolean(link.href));
}
