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

Pen and margin typos do not fail `astro build`, but the pre-publish check below stops them. An empty `![]()` is omitted and logged. Issues are listed in `logs/notebook-syntax.log` (gitignored). A bad front-matter field, a missing picture, or a path outside `src/content/figures/` still fails `astro build`.

### Review entries before publishing

`npm run review` checks front matter, pen marks, margin notes, and figures without building the site. It includes drafts, which `npm run dev` hides.

```bash
npm run review                          # every entry
npm run review -- --drafts              # only draft: true
npm run review -- --changed             # only uncommitted changes
npm run review -- path/to/entry.md      # any file, even outside the repo
npm run review -- entry.md --collection notes
```

Other options: `--marks` lists each recognized mark and its pen, `--allow-warnings` fails only on errors, `--open` opens the mock-ups, `--no-preview` skips them, and `--help` shows everything. For JSON, run `npm run --silent review -- --json`. The exit code is 0 for a pass, 1 for problems, and 2 if the review couldn't run.

Each run replaces the mock-ups in `.review/` (gitignored). Open `.review/index.html` in a browser to see how each page will look, with any problems listed above it. The files are self-contained, so you can share one on its own.

**Automatic check.** `npm install` adds git hooks that run this check when you commit on `main` or `master` and when you push to either branch. They read exactly what is staged or being pushed. An error anywhere in `src/content/`, or a warning in an entry you changed, stops the commit or push. Run `npm run pre-publish` to try the same check by hand, or `npm run hooks:install` to reinstall the hooks.

GitHub runs the check too. [.github/workflows/review.yml](./.github/workflows/review.yml) checks pull requests and attaches the mock-ups to the run as `entry-mockups`. The deploy workflow checks again before building.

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

An entry goes live when the files under `src/content/` are on `main` and the `dom-doctor` Worker has built that commit. The usual path starts on the PC. The other path starts from a Project page and a Cloud Agent, then the PC catches up with a pull.

#### Where the work lives

**Library (Project page).** In Cursor, this project’s Library is the Project store. A page there is a working note for you and the agents: the entry you want posted, which figures, whether it is still a draft. The notebook Worker does not read the Library. Saving a page does not change the website.

**Local checkout (PC).** A clone of this repo on your computer. Edit `src/content/` here when you are posting from the desk, and run `npm run dev` before you push. After a change lands on `main` from anywhere else, `git pull` makes this checkout match GitHub.

**GitHub.** [doctor-dom/dom-doctor](https://github.com/doctor-dom/dom-doctor) is the source of the site. A push or merge to `main` is what starts a deploy.

**Cloud Agent.** A virtual machine with a checkout of this repo and this project’s Library mounted next to it. The agent can read a Project page, write the markdown and images into `src/content/`, commit, and open a pull request. It does not upload the Worker. GitHub Actions does that after the commit is on `main`.

#### Current workflow: PC ↔ GitHub ↔ Worker

1. On the PC, edit markdown under `src/content/` and save pictures in `src/content/figures/`. Set `draft: true` until the entry should appear.
2. Check it: `npm run review -- --changed --open`. For published entries you can also use `npm run dev`.
3. Commit those files and push to `main`, or open a pull request and merge it. The pre-publish check runs on its own.
4. That push or merge runs [.github/workflows/deploy.yml](./.github/workflows/deploy.yml): the pre-publish check, `npm run build`, then `wrangler deploy` to the `dom-doctor` Worker (same pattern as [physiscalcs](https://physiscalcs.dev)). That upload is the webpage.

Do not also enable dashboard **Workers Builds** on this repo, or each merge would deploy twice.

Manual deploy from the PC, which publishes the working tree without waiting for GitHub:

```bash
npm run deploy
```

#### Intended workflow: Project → Cloud Agent → GitHub / Worker → PC

Use this when the entry starts as a Project page and a Cloud Agent should carry it onto the site. The PC is updated from GitHub after the webpage deploy, rather than being where the edit began.

1. Write the brief on a Project page in the Library: the entry text, the figures, and whether it is still `draft: true`. That page stays a note. It is not the live entry.
2. The Cloud Agent reads the page, writes the files into `src/content/` on its checkout, runs `npm run review -- --changed`, and pushes a branch to GitHub with a pull request. The pull request's review run includes downloadable mock-ups.
3. Merge the pull request to `main`. Actions deploys the `dom-doctor` Worker. That is the webpage update.
4. On the PC, bring the local checkout in line with what just deployed:

```bash
git checkout main
git pull origin main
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