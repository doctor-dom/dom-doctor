// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { unified } from "@astrojs/markdown-remark";
import { remarkNotebook } from "./src/lib/remark-notebook.ts";
import { remarkNotebookImages } from "./src/lib/remark-notebook-images.ts";
import { resetNotebookSyntaxLog } from "./src/lib/notebook-log.ts";
import { loadPenLegend, resetPenLegendCache } from "./src/lib/notebook-legend.ts";
import {
	notebookMediaVitePlugin,
	publishNotebookFigures,
} from "./src/lib/notebook-figures.ts";

async function prepareNotebook() {
	resetNotebookSyntaxLog();
	resetPenLegendCache();
	loadPenLegend();
	await publishNotebookFigures();
}

export default defineConfig({
	site: "https://dom.doctor",
	adapter: cloudflare({
		imageService: "compile",
	}),
	markdown: {
		processor: unified({
			remarkPlugins: [remarkNotebook, remarkNotebookImages],
		}),
	},
	integrations: [
		{
			name: "dom-doctor-notebook",
			hooks: {
				async "astro:config:setup"({ updateConfig }) {
					updateConfig({
						vite: {
							plugins: [notebookMediaVitePlugin()],
						},
					});
					await prepareNotebook();
				},
				async "astro:build:start"() {
					await prepareNotebook();
				},
				async "astro:server:setup"({ server }) {
					await prepareNotebook();
					server.watcher.add("src/content");
					server.watcher.on("all", async (_event, file) => {
						if (/\.(md|mdx|png|jpe?g|webp|gif|svg)$/i.test(file.replace(/\\/g, "/"))) {
							await publishNotebookFigures();
						}
					});
				},
			},
		},
	],
});
