# Long lists load on scroll without virtual scrolling

## Applies when

A list should load further pages while the user scrolls, and its rows differ in height (expandable details, inline
diffs, day headers). State of `@angular/cdk` 22.2.1 (2026-12), audit page in `modules/audit/`. Observed once.

**Not this if**: every row has the same fixed height. Then `CdkVirtualScrollViewport` with `itemSize` fits and keeps
only the visible rows in the DOM.

## Why not CDK virtual scrolling

CDK 22 ships only the fixed-size strategy (`CdkFixedSizeVirtualScroll`). The autosize strategy lives in
`@angular/cdk-experimental`, which the project does not use. Fixing the row height would mean moving every expandable
part out of the row into a panel or dialog.

## The setup

- **Loading.** An empty element after the last entry (`#sentinel`) is watched by an `IntersectionObserver` with the
  scroll container as `root` and `rootMargin: '0px 0px 800px 0px'`, so the next page loads about a screen before the
  end. After a page arrives, the sentinel is unobserved and observed again: the observer reports changes only, and a
  page that leaves the sentinel in reach would otherwise not load the next one. A failed load shows a retry button
  instead of observing again, so a broken backend is not called in a loop.
- **Rendering.** Each entry carries `content-visibility: auto` with `contain-intrinsic-size: auto 96px`. The browser
  skips layout and paint of entries far outside the view and uses the given size until it draws them; `auto`
  remembers the real size once an entry has been drawn.

## Limits

The entries stay in the DOM. Layout and paint cost stays flat, but memory and change detection grow with every page
loaded. A list that is expected to reach thousands of entries in one session needs real windowing for rows of variable
height, which this setup does not provide.

`content-visibility: auto` implies paint containment, so nothing inside an entry may draw outside its box, such as a
marker or line that overlaps the next entry.
