# Design mockups

Exploration only. Site code was left as it is.

The pictures use the notebook already in the repo: Literata, Caveat, paper `#faf8f4`, ballpoint `#1f4fd1`, and the profile and example entries in `src/content/`. Red pen, which the stylesheet does not define yet, is `#c2512a`. Copy that strikes a phrase is there to show the pen. It is not a proposed rewrite of the bio.

[michellelinmd.com](https://michellelinmd.com/) reads, as of this pass, as a warm sheet on a beige field. The name is large. A red strike corrects the lede, with a dated note in the same hand. An interval note opens the current work. Dates sit beside journal lines. The header is a short list of links. The page is not ruled on every line.

dom.doctor already rules only the writing column and leaves both gutters blank (`src/styles/notebook.css`, `DESIGN.md`). These four sheets keep that system, and take the reference’s living-document habits — two pens, a dated interval, dates in the margin, a short header — and seat them on the ruling.

## Bench page

![Home page as one ruled sheet: name, red-pen correction, interval note, catalog, journal date in the gutter](design-mockups/01-bench-page-composition.png)

`design-mockups/01-bench-page-composition.png`

The home page is a bar, then the name, a bio, a bordered status table, and a dashed list. The table’s borders and the list’s padding step off the 1.75rem ruling.

Here the bench is one sheet. The name, role, and bio sit on the rules. The focus line, taken from `src/content/profile/index.md`, shows the two-pen lede the reference uses: “clinical vibecoding” struck in red, a blue Caveat insertion beside it, and a dated red note in the nearer gutter. A “Now” line carries an interval date. The catalog is three cells on one rule — project, status, updated — with audience folded into the status words so the row stays a single line. The journal date is handwritten in the left gutter, and a blue note points at the example entry.

## Margin notes and arrows

![Project page with a red note in the left gutter, a blue note in the right, and a hanging note](design-mockups/02-margin-notes-and-arrows.png)

`design-mockups/02-margin-notes-and-arrows.png`

Project pages already accept `~~strike~~`, `++insertion++`, and `^((note))`. The CSS paints every one of those in blue, and the home and index pages never show a note.

This sheet follows the closer-gutter rule in `DESIGN.md`. A caret after “example”, on the left half of the line, takes a red dated note in the left gutter. A caret after “live”, on the right half, takes a blue working note in the right gutter. Each arrow leaves the caret, travels in the gap between rules, and enters that gutter, so the stroke stays off the words. The body shows a blue strike and a Caveat insertion, which is the markup already in `src/content/projects/example-repo.md`. A third note, “canonical code stays on GitHub”, has no arrow: that is the lone `Margin:` paragraph. The gutters stay blank. A vertical margin line would be the barrier `DESIGN.md` rules out.

## Type on the ruling

![Journal entry and catalog row with every baseline on the tan rule](design-mockups/03-type-on-the-ruling.png)

`design-mockups/03-type-on-the-ruling.png`

The ruling is a repeating gradient nudged by `--baseline: 1.28rem`. Several blocks then leave that grid. `.notebook-meta` is 0.9rem. `.entry-list` adds padding and a dashed border. `.status-table` adds its own rules and cell padding. A 1.4rem heading inside a 1.75rem line can meet a rule through the letters.

Every row here is one 32px line box. The tan rule is placed on Literata’s baseline, so descenders cross the line and the next line’s capitals stay clear. The date is the same size as the body and only changes color. The section label is small caps at that same size, so it shares the baseline. The catalog row has no border of its own; the paper rule is the row line. The Caveat word “shipped” sits just above the baseline, the way a pen rests on ruled paper.

## Quiet navigation

![Journal page with a short header, a gutter date, and subscribe written on the rules](design-mockups/04-quiet-navigation-chrome.png)

`design-mockups/04-quiet-navigation-chrome.png`

`src/layouts/BaseLayout.astro` puts seven links in a bar with a solid bottom border: bench, about, projects, reviews, journal, contact, colophon. The bar sits above the ruled page. Subscribe is a bordered panel and a filled blue button (`.form-panel` in `notebook.css`). The reference keeps the header to a few links and lets the page be the notebook.

The sheet sits on a warm desk (`#efe8da`). Ruling stays inside the writing column. The running head is “dom.doctor”, which is the bench. Four links remain up top — journal, projects, reviews, about — and the current one is blue. Contact and colophon move to the foot of the sheet. Nothing rules off the header. The opened date is Caveat in the left gutter. Subscribe is two ruled lines: an italic address on the paper rule, and “Request confirmation” in blue Caveat, with a margin note on the promise of one note per entry.
