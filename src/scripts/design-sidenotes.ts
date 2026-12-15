type Side = "left" | "right";
type Ink = "blue" | "red";

const INK_COLOR: Record<Ink, string> = {
	blue: "#1f4fd1",
	red: "#c2512a",
};

function isPhone() {
	return matchMedia("(max-width: 640px)").matches;
}

function lineHeightPx(page: HTMLElement) {
	const lh = Number.parseFloat(getComputedStyle(page).lineHeight);
	if (Number.isFinite(lh) && lh > 8) return lh;
	const font = Number.parseFloat(getComputedStyle(page).fontSize) || 18;
	return font * 1.75;
}

function noteInk(note: HTMLElement, sidenote?: HTMLElement | null): Ink {
	if (note.classList.contains("ink-red")) return "red";
	if (note.classList.contains("ink-blue")) return "blue";
	const fromSidenote = sidenote?.dataset.ink;
	if (fromSidenote === "red" || fromSidenote === "blue") return fromSidenote;
	return "blue";
}

function ensureLayer(page: HTMLElement, className: string, tag: string): HTMLElement {
	let el = page.querySelector(`:scope > .${className}`);
	if (el instanceof HTMLElement || el instanceof SVGElement) return el as HTMLElement;
	el =
		tag === "svg"
			? document.createElementNS("http://www.w3.org/2000/svg", "svg")
			: document.createElement(tag);
	el.setAttribute("class", className);
	if (tag === "svg") el.setAttribute("aria-hidden", "true");
	page.prepend(el);
	return el as HTMLElement;
}

function hoistNotes(page: HTMLElement) {
	const gutter = ensureLayer(page, "sidenote-gutter", "div");
	page.querySelectorAll<HTMLElement>(".sidenote").forEach((sidenote, index) => {
		const body = sidenote.querySelector<HTMLElement>(".sidenote-body");
		if (!body) return;
		body.dataset.sidenoteFor = String(index);
		sidenote.dataset.sidenoteIndex = String(index);
		if (body.parentElement !== gutter) gutter.append(body);
	});
}

function lastRect(el: Element): DOMRect | undefined {
	return [...el.getClientRects()].filter((r) => r.width > 0.5).at(-1);
}

function textEndRect(node: Text): DOMRect | undefined {
	const value = node.textContent ?? "";
	if (!value.trim()) return;
	const range = document.createRange();
	const end = value.trimEnd().length;
	const start = Math.max(0, value.lastIndexOf(" ", end - 1) + 1);
	range.setStart(node, start);
	range.setEnd(node, end);
	return [...range.getClientRects()].filter((r) => r.width > 0.5).at(-1);
}

function anchorRect(sidenote: HTMLElement, mark: HTMLElement): DOMRect {
	const prev = sidenote.previousSibling;
	if (prev instanceof Text) {
		const rect = textEndRect(prev);
		if (rect) return rect;
	}
	if (prev instanceof Element) {
		const rect = lastRect(prev);
		if (rect) return rect;
	}
	return lastRect(mark) ?? mark.getBoundingClientRect();
}

function contentEdges(page: HTMLElement) {
	const style = getComputedStyle(page);
	const padL = Number.parseFloat(style.paddingLeft) || 0;
	const padR = Number.parseFloat(style.paddingRight) || 0;
	return { padL, padR, innerLeft: padL, innerRight: page.offsetWidth - padR };
}

function chooseSide(markMid: number, innerLeft: number, innerRight: number): Side {
	return markMid - innerLeft <= innerRight - markMid ? "left" : "right";
}

type GutterDate = { top: number; bottom: number; side: Side };

function gutterDates(page: HTMLElement, pageBox: DOMRect, padL: number): GutterDate[] {
	return [...page.querySelectorAll<HTMLElement>(".design-gutter-date")].map((el) => {
		const r = el.getBoundingClientRect();
		const mid = r.left + r.width / 2 - pageBox.left;
		return {
			top: r.top - pageBox.top,
			bottom: r.bottom - pageBox.top,
			side: mid <= padL ? "left" : "right",
		};
	});
}

function sideHasDate(dates: GutterDate[], side: Side, top: number, line: number) {
	return dates.some((d) => d.side === side && d.top < top + line && d.bottom > top - 4);
}

function drawDefs(svg: SVGSVGElement, inks: Set<Ink>) {
	const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
	for (const ink of inks) {
		for (const kind of ["", "-phone"] as const) {
			const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
			const size = kind ? 8 : 7;
			marker.setAttribute("id", `design-arrowhead-${ink}${kind}`);
			marker.setAttribute("markerWidth", String(size));
			marker.setAttribute("markerHeight", String(size));
			marker.setAttribute("refX", String(size - 0.8));
			marker.setAttribute("refY", String(size / 2));
			marker.setAttribute("orient", "auto");
			const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
			head.setAttribute("d", `M0 0 L${size} ${size / 2} L0 ${size} Z`);
			head.setAttribute("fill", INK_COLOR[ink]);
			marker.append(head);
			defs.append(marker);
		}
	}
	svg.append(defs);
}

function appendStroke(svg: SVGSVGElement, d: string, ink: Ink, phone = false) {
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("d", d);
	path.setAttribute("fill", "none");
	path.setAttribute("stroke", INK_COLOR[ink]);
	path.setAttribute("stroke-width", phone ? "1.7" : "1.4");
	path.setAttribute("stroke-linecap", "round");
	path.setAttribute("stroke-linejoin", "round");
	path.setAttribute("marker-end", `url(#design-arrowhead-${ink}${phone ? "-phone" : ""})`);
	svg.append(path);
}

/** Rise into the line gap, run to the gutter, then curve to the note. Turns stay in the gutter. */
function roundedDesktopPath(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	side: Side,
	edgeX: number,
	gapY: number,
): string {
	const dir = side === "left" ? -1 : 1;
	const rise = 12;
	const corner = 14;
	const along = x1 + dir * rise;
	const beforeCorner = edgeX - dir * corner;
	const down = gapY + Math.sign(y2 - gapY || 1) * corner;
	return [
		`M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
		`Q ${x1.toFixed(1)} ${gapY.toFixed(1)}, ${along.toFixed(1)} ${gapY.toFixed(1)}`,
		`L ${beforeCorner.toFixed(1)} ${gapY.toFixed(1)}`,
		`Q ${edgeX.toFixed(1)} ${gapY.toFixed(1)}, ${edgeX.toFixed(1)} ${down.toFixed(1)}`,
		`Q ${edgeX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
	].join(" ");
}

/** Rounded L: leave the caret, run in the gap, point at the handwritten line. */
function roundedPhonePath(x1: number, y1: number, x2: number, y2: number): string {
	const gapY = y1 + Math.min(8, Math.max(4, (y2 - y1) * 0.28));
	const dx = x2 - x1;
	const dir = Math.sign(dx) || 1;
	const corner = Math.min(10, Math.abs(dx) / 2 || 10, Math.max(6, (y2 - gapY) * 0.8));
	const along = x1 + dir * corner;
	const before = x2 - dir * corner;
	const down = gapY + Math.min(corner, Math.max(4, y2 - gapY));
	if (Math.abs(dx) < 10) {
		return [
			`M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
			`Q ${x1.toFixed(1)} ${gapY.toFixed(1)}, ${(x1 + dir * 8).toFixed(1)} ${gapY.toFixed(1)}`,
			`Q ${x2.toFixed(1)} ${gapY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
		].join(" ");
	}
	return [
		`M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
		`Q ${x1.toFixed(1)} ${gapY.toFixed(1)}, ${along.toFixed(1)} ${gapY.toFixed(1)}`,
		`L ${before.toFixed(1)} ${gapY.toFixed(1)}`,
		`Q ${x2.toFixed(1)} ${gapY.toFixed(1)}, ${x2.toFixed(1)} ${down.toFixed(1)}`,
		`L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
	].join(" ");
}

function placePhoneNote(note: HTMLElement, host: HTMLElement) {
	if (note.dataset.phonePlaced === "1" && note.previousElementSibling === host) return;
	host.after(note);
	note.dataset.phonePlaced = "1";
	note.classList.add("is-placed");
	note.style.top = "";
	note.style.left = "";
	note.style.right = "";
}

function restoreGutterNote(gutter: HTMLElement, note: HTMLElement) {
	if (note.parentElement !== gutter) gutter.append(note);
	note.dataset.phonePlaced = "";
}

function layoutPage(page: HTMLElement) {
	hoistNotes(page);
	const svg = ensureLayer(page, "sidenote-arrows", "svg") as unknown as SVGSVGElement;
	const pageBox = page.getBoundingClientRect();
	const gutter = page.querySelector<HTMLElement>(":scope > .sidenote-gutter");
	if (!gutter) return;
	const { padL, innerLeft, innerRight } = contentEdges(page);
	const phone = isPhone();
	const line = lineHeightPx(page);

	svg.replaceChildren();
	svg.setAttribute("width", String(page.offsetWidth));
	svg.setAttribute("height", String(page.offsetHeight));
	svg.setAttribute("viewBox", `0 0 ${page.offsetWidth} ${page.offsetHeight}`);
	drawDefs(svg, new Set<Ink>(["blue", "red"]));

	const lastBottom: Record<Side, number> = { left: 0, right: 0 };
	const dates = gutterDates(page, pageBox, padL);

	for (const loose of page.querySelectorAll<HTMLElement>(".sidenote-body.is-loose")) {
		loose.classList.add("is-left", "is-loose", "is-placed");
		if (phone) {
			if (loose.dataset.phonePlaced === "1") continue;
			const para = loose.closest(".margin-paragraph");
			if (para instanceof HTMLElement) placePhoneNote(loose, para);
			continue;
		}
		restoreGutterNote(gutter, loose);
		const para = page.querySelector(".margin-paragraph");
		const anchor = para?.previousElementSibling?.getBoundingClientRect();
		const top = anchor ? anchor.top - pageBox.top : 0;
		loose.style.top = `${Math.max(0, top)}px`;
	}

	const notes = [...gutter.querySelectorAll<HTMLElement>(".sidenote-body"), ...page.querySelectorAll<HTMLElement>(".sidenote-body")];
	const seen = new Set<HTMLElement>();

	for (const note of notes) {
		if (seen.has(note) || !note.textContent?.trim()) continue;
		seen.add(note);
		if (note.classList.contains("is-loose")) continue;

		const index = note.dataset.sidenoteFor;
		const sidenote = page.querySelector<HTMLElement>(`.sidenote[data-sidenote-index="${index}"]`);
		const mark = sidenote?.querySelector<HTMLElement>(".sidenote-mark");
		if (!sidenote || !mark) continue;

		const ink = noteInk(note, sidenote);
		const from = anchorRect(sidenote, mark);
		const markRect = lastRect(mark) ?? mark.getBoundingClientRect();
		const caretX =
			Math.abs(markRect.left - from.right) < 48 && Math.abs(markRect.top - from.top) < 28
				? markRect.left + markRect.width / 2 - pageBox.left
				: from.right - pageBox.left + 3;
		const caretTop = from.top - pageBox.top;
		const y1 = caretTop - 2;
		const gapY = Math.min(y1 - 10, caretTop - line * 0.38);

		if (phone) {
			placePhoneNote(note, sidenote);
			const noteBox = note.getBoundingClientRect();
			const leaveY = from.bottom - pageBox.top;
			const y2 = noteBox.top + Math.min(8, noteBox.height * 0.28) - pageBox.top;
			const x2 = noteBox.left + Math.min(22, Math.max(12, noteBox.width * 0.08)) - pageBox.left;
			appendStroke(svg, roundedPhonePath(caretX, leaveY, x2, y2), ink, true);
			continue;
		}

		restoreGutterNote(gutter, note);
		let side = chooseSide(caretX, innerLeft, innerRight);
		if (sideHasDate(dates, side, caretTop, line)) {
			const other: Side = side === "left" ? "right" : "left";
			if (!sideHasDate(dates, other, caretTop, line)) side = other;
		}
		note.classList.toggle("is-left", side === "left");
		note.classList.toggle("is-right", side === "right");

		let top = caretTop - 2;
		if (top < lastBottom[side] + 8) top = lastBottom[side] + 8;
		if (top < 0) top = 0;
		note.style.top = `${top}px`;
		note.classList.add("is-placed");
		lastBottom[side] = top + note.offsetHeight;

		const noteBox = note.getBoundingClientRect();
		const x2 = (side === "left" ? noteBox.right + 4 : noteBox.left - 4) - pageBox.left;
		const y2 = noteBox.top + Math.min(12, noteBox.height * 0.35) - pageBox.top;
		const edgeX = side === "left" ? Math.min(padL - 10, x2 + 2) : Math.max(innerRight + 10, x2 - 2);

		appendStroke(svg, roundedDesktopPath(caretX, y1, x2, y2, side, edgeX, gapY), ink);
	}
}

function initDesignSidenotes() {
	const pages = [...document.querySelectorAll<HTMLElement>(".design-sheet")];
	const run = () => pages.forEach(layoutPage);

	run();
	requestAnimationFrame(run);
	document.fonts?.ready.then(run);
	addEventListener("resize", run);
	for (const page of pages) {
		new ResizeObserver(run).observe(page);
	}
}

initDesignSidenotes();
