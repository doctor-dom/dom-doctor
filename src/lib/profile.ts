import { getCollection } from "astro:content";

export { profileLinks, type ProfileLinks } from "./page-meta.ts";

export async function getProfile() {
	const entries = await getCollection("profile");
	const entry = entries[0];
	if (!entry) {
		throw new Error("Missing src/content/profile/index.md");
	}
	return entry;
}
