# dom.doctor

Physician-scientist lab notebook: about page, project catalog, tool reviews, and a dated journal. Markdown in `src/content/`; Astro + Cloudflare Workers for deploy.

## Edit content

- `src/content/profile/index.md` — home and about
- `src/content/projects/*.md` — repository catalog
- `src/content/reviews/*.md` — first-person tool notes
- `src/content/notes/*.md` — journal / build log
- `src/content/legend.md` — pen names (`red`, `blue`, …) mapped to hex colors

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

Pen and margin typos do not fail the build. Issues are listed in `logs/notebook-syntax.log` (gitignored). A bad front-matter field still fails `astro build`.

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