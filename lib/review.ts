import { describeBroken, describeCollapsed, describeCutOff, describeOverlap, type Probe } from "./health";

// Visual self-review: the builder screenshots the running preview (desktop and phone) and asks
// the model to look at it like a designer and fix real visual defects.

/** Largest page height captured (pixels); very long pages are cut off here. */
export const REVIEW_MAX_HEIGHT = 3200;
/** Output width of a review screenshot (pixels). Narrower previews are not scaled up. */
export const REVIEW_WIDTH = 900;

/** Pixel ratio that keeps a screenshot at most REVIEW_WIDTH wide. */
export const reviewPixelRatio = (viewportWidth: number) => Math.min(1, REVIEW_WIDTH / Math.max(1, viewportWidth));

export const isReviewShot = (v: unknown): v is string =>
  typeof v === "string" && v.startsWith("data:image/jpeg;base64,") && v.length <= 1_500_000;

export type ProbeAt = { label: string; probe: Probe | null };

/** The measured layout problems of the live page at each width, as text for the review prompt ("" when clean). */
export function reviewFindings(probes: ProbeAt[]): string {
  const lines: string[] = [];
  // Broken images are the same at every width: report each once.
  const broken = new Set(probes.flatMap(({ probe }) => (probe?.brokenImages ?? []).map(describeBroken)));
  for (const b of broken) lines.push(`- This image is broken: ${b}. The project has no image files: use a different photo URL copied exactly from your instructions (the path starts with photo-), or a styled text wordmark or lucide icon for a logo.`);
  for (const c of new Set(probes.flatMap(({ probe }) => (probe?.collapsedImages ?? []).map(describeCollapsed)))) lines.push(`- Missing picture: ${c}.`);
  for (const { label, probe } of probes) {
    if (!probe) continue;
    for (const o of probe.overlaps ?? []) lines.push(`- At ${label} width ${describeOverlap(o)}.`);
    if (probe.scrollWidth > probe.clientWidth + 1) {
      lines.push(`- At ${label} width the page scrolls sideways (content is ${probe.scrollWidth}px wide on a ${probe.clientWidth}px screen).`);
    }
    for (const c of probe.cutOff ?? []) lines.push(`- At ${label} width this sticks out past the screen edge: ${describeCutOff(c)}`);
    for (const g of probe.lonelyGrids ?? []) {
      lines.push(
        `- At ${label} width the grid class="${g.cls}" has ${g.cols} columns but only ONE child that holds ${g.items} items, so they all stack in a single narrow column. Put the grid classes on the element that directly contains the items (if it is a Stagger, give the Stagger the grid classes).`
      );
    }
    for (const r of probe.raggedRows ?? []) {
      lines.push(
        `- At ${label} width row ${r.row} of the grid class="${r.cls}" leaves a ${r.emptyPx}px hole. Make the column spans in every row add up to the number of columns (or change the column count), so each row is completely filled.`
      );
    }
    for (const e of probe.emptySides ?? []) {
      lines.push(
        `- At ${label} width the section "${e.title || "(untitled)"}" only uses ${e.side === "right" ? "the left" : "the right"} ${e.usedPercent}% of the screen and leaves the other side empty. Center its container (mx-auto w-full max-w-7xl) and make its grid fill the width.`
      );
    }
  }
  return lines.join("\n");
}

/** Sent by the "Fix layout" button after an edit that left measurable problems on the page. */
export const layoutFixPrompt = (findings: string) =>
  "The running page was measured and has these layout problems. Fix every one of them with small <edit> blocks, " +
  `keeping the content and the visual direction exactly as they are:\n${findings}`;

export function visualReviewPrompt(shots: number, findings = ""): string {
  const what =
    shots >= 2
      ? "Attached are two screenshots of the current site: the first at desktop width and the second at phone width."
      : "Attached is a screenshot of the current site.";
  return (
    `Do a visual design review. ${what} Look at them the way a careful designer would and find REAL visual defects: ` +
    "overlapping or clipped text, unreadable contrast, broken or missing images, awkward empty gaps, cramped or misaligned sections, " +
    "elements that overflow or get cut off at phone width, and inconsistent spacing. " +
    "Fix only what is actually wrong, with small <edit> blocks on the existing files, and keep the content and the visual direction exactly as they are. " +
    "Start with one sentence listing the defects you found. If you find none, say so in one sentence and change nothing." +
    (findings ? `\n\nThe running page was also measured, and these layout problems were found. Fix them first:\n${findings}` : "")
  );
}
