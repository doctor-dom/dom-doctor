import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { contentSchemas, type CollectionName } from "./lib/content-schemas.ts";

function markdownCollection<Name extends CollectionName>(name: Name) {
	return defineCollection({
		loader: glob({ pattern: "**/*.{md,mdx}", base: `./src/content/${name}` }),
		schema: contentSchemas[name],
	});
}

export const collections = {
	profile: markdownCollection("profile"),
	projects: markdownCollection("projects"),
	reviews: markdownCollection("reviews"),
	notes: markdownCollection("notes"),
	sandboxes: markdownCollection("sandboxes"),
};
