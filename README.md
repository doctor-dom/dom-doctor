# dom.doctor

Physician-scientist lab notebook: about page, project catalog, tool reviews, and a dated journal. Markdown in `src/content/`; Astro + Cloudflare Workers for deploy.

## Edit content

- `src/content/profile/index.md` — home and about
- `src/content/projects/*.md` — repository catalog
- `src/content/reviews/*.md` — first-person tool notes
- `src/content/notes/*.md` — journal / build log
- `src/content/sandboxes/*.md` — doctor-dom repos for future runners (sandbox tab)
- `src/content/legend.md` — pen names (`red`, `blue`, …) mapped to hex colors
- `src/content/figures/` — pictures for any entry or landing page
- `src/content/landings/*.md` — optional markdown at the top of home and section indexes (`home.md`, `notes.md`, `projects.md`, `reviews.md`, `sandbox.md`)

Set `draft: true` in front matter until an entry should appear on the home page and indexes.

See [DESIGN.md](./DESIGN.md) for typography and the [michellelinmd.com](https://michellelinmd.com/) style reference. For every markdown mark with before/after HTML, open [docs/notebook-syntax.html](./docs/notebook-syntax.html) (regenerate with `npm run generate:syntax`).

### How to write an entry

**Typed text** is ordinary markdown: Literata, black, on the ruled lines. Paragraphs, `**bold**`, and links stay typed.

**Handwritten insertions** use `++ ++`, for example `++shipped++`.

**Struck typed words** use `~~ ~~`, for example `~~might delay~~`. The words stay visible with a line through them.

**Arrow origin** is `^((…))` with no space before it, stuck to the word the caret leaves from. The words inside become a gutter note; the script draws the arrow from the caret.

**Long notes** use `^((#id))` at the caret and a following line `Margin[id]: the note`. The `id` never appears on the page. Color goes on the margin line, not in the `^((#id))` slot.

**Hanging notes** with no arrow: a paragraph `Margin: the note`.

**Pen color** is an optional first word on a pen mark: a name from `src/content/legend.md`, or a six-digit hex such as `#c2512a`, then a space, then the text. No token uses the legend’s `default` pen. Example:

```md
Today I ~~red might delay~~ ++blue shipped++ the scaffold.

Swap this file^((red replace this when ready))

Add live^((#url)) in front matter.

Margin[url]: blue check the URL when deployed
```

The same marks work in YAML string fields that render as prose (`longBio`, `shortBio`, `summary`, `affiliations`, `disclosures`). They run through the notebook parser at build, same as the markdown body. Quote the YAML value when it contains `:` or `"`. Titles, dates, URLs, and enums stay plain text.

**Images** are CommonMark, with the path relative to the markdown file:

```md
![Mitochondria plate](../figures/mito.png){width=480 align=center}
```

Save the file in `src/content/figures/` and commit it with the markdown. Optional subfolders are filing only (`../figures/journal/plate.png`). `{width}` is the layout width in CSS pixels, capped at the writing column (about 864px). `{align}` is `left`, `center`, or `right`. Omit the `{…}` trailer and the image uses the full column, centered. The same line works in YAML prose; resolve it from the content file that holds the field.

The build turns each referenced raster into a WebP at twice the layout width (retina), never wider than 1800px, and aims for under 200 KB. SVG is copied as SVG. The live URL is `/media/…` on the Worker. A source file over 25 MiB fails `astro build` (the Worker’s per-file asset cap). A version may hold 20,000 asset files on the Free plan and 100,000 on Paid. Requests for `/media/` do not add Worker request charges.

Pen and margin typos do not fail the build. An empty `![]()` is omitted and logged. Issues are listed in `logs/notebook-syntax.log` (gitignored). A bad front-matter field, a missing picture, or a path outside `src/content/figures/` still fails `astro build`.

### Add a tab

1. Add `{ href: "/path", label: "label", key: "key" }` to the `nav` array in `src/layouts/BaseLayout.astro`. Header tabs stay in the same window.
2. Add `src/pages/...` with `<BaseLayout current="key">`.
3. If the tab lists markdown entries, define a collection in `src/content.config.ts` and add files under `src/content/...`.

### Sandbox entries

Files live in `src/content/sandboxes/`. Fields: `title`, `summary`, `updated`, `draft`, `visibility` (`public` | `private`), `repo` (name only, under `doctor-dom`), optional `live`, `runtime` (`link` until a runner exists). The owner is fixed in `src/lib/sandbox-source.ts`. `repo` and `live` on `/sandbox` render through `SiteLink`, which opens a new window by default. Pass `newWindow={false}` on `SiteLink` only when a link should replace the notebook page.

A sandbox body is ordinary notebook markdown. Pens, strikes, carets, and `Margin` lines use the same parser as other entries (`src/lib/remark-notebook.ts`, `src/content/legend.md`, [docs/notebook-syntax.html](./docs/notebook-syntax.html)).

### Point a sandbox Worker at a repo

No new GitHub or Cloudflare token is required for this catalog.

1. Add `src/content/sandboxes/<name>.md`. Set `repo` to the repository name on `doctor-dom` only (for example `repo: dom-doctor`). Leave `runtime: link`. Set `draft: true` until the row should appear.
2. The owner is already `doctor-dom` in `src/lib/sandbox-source.ts`. Do not add a GitHub token, GitHub App key, or Cloudflare API token to this site for sandboxes.
3. When a runner Worker exists, point that Worker at `doctor-dom/<repo>` from the same `repo` field. Cloudflare Sandbox is the shell for that Worker; it is not installed with the notebook Worker.
4. After the runner has a URL, set `live` and `draft: false`. The notebook does not clone the repo. `visibility: private` hides the GitHub link on the public list; use Cloudflare Access on `live` if the running app should stay private.

### Publish

1. Edit markdown under `src/content/`.
2. Check locally: `npm run dev`.
3. Open a pull request or push to `main`.

Merging to `main` runs [.github/workflows/deploy.yml](./.github/workflows/deploy.yml): `npm run build`, then `wrangler deploy` to the `dom-doctor` Worker (same pattern as [physiscalcs](https://physiscalcs.dev)). Do not also enable dashboard **Workers Builds** on this repo, or each merge would deploy twice.

Manual deploy from your machine:

```bash
npm run deploy
```

## Local dev

```bash
npm install
cp .env.example .env
cp .dev.vars.example .dev.vars   # add secrets locally; never commit
npm run dev
```

## Cloudflare

Worker name: `dom-doctor`. Preview: `https://dom-doctor.dfilingeri.workers.dev`. Production apex: `https://dom.doctor` (see [docs/cloudflare-setup.md](./docs/cloudflare-setup.md) if DNS already points elsewhere).

**GitHub Actions secrets:** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_TURNSTILE_SITEKEY`, optional `PUBLIC_CF_WEB_ANALYTICS_TOKEN`.

**Worker secrets** (dashboard only, not in git): `TURNSTILE_SECRET`, `CONTACT_TO`.

Interactive tools with their own repos deploy as separate Workers on subdomains; link them from project `live` URLs.