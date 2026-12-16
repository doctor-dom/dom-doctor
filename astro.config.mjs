// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { unified } from "@astrojs/markdown-remark";
import { remarkNotebook } from "./src/lib/remark-notebook.ts";
import { resetNotebookSyntaxLog } from "./src/lib/notebook-log.ts";
import { loadPenLegend, resetPenLegendCache } from "./src/lib/notebook-legend.ts";

export default defineConfig({
	site: "https://dom.doctor",
	adapter: cloudflare({
		imageService: "compile",
	}),
	markdown: {
		processor: unified({
			remarkPlugins: [remarkNotebook],
		}),
	},
	integrations: [
		{
			name: "dom-doctor-notebook",
			hooks: {
				"astro:build:start"() {
					resetNotebookSyntaxLog();
					resetPenLegendCache();
					loadPenLegend();
				},
				"astro:server:start"() {
					resetNotebookSyntaxLog();
					resetPenLegendCache();
					loadPenLegend();
				},
			},
		},
	],
});