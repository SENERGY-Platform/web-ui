# A page that grows scrolls inside its own host

## Applies when

A page whose content has no natural end (a log, a feed, a list that loads more) shows the browser's scrollbar next to
the toolbar, runs past the bottom of the white surface, or shifts sideways once its content gets taller than the
window. Seen on the audit page (`modules/audit/`) in 2026-12, Angular 22, Material 22. Observed once.

**Not this if**: a list page with a table, which bounds its height through `.table-container` in `styles.css` and
scrolls the table only, see [list-pages-follow-one-pattern.md](list-pages-follow-one-pattern.md).

## Why the window scrolls

`mat-sidenav-content` has no fixed height, so a page taller than the window makes the document scroll. The scrollbar
then spans the whole window, toolbar included, and the page leaves the rounded `.app-surface` at the bottom. When the
content grows past the window during loading, the scrollbar appears and takes its width from the page, so a centred
column moves sideways.

A `scrollbar-gutter` on `mat-sidenav-content` does nothing for the same reason: that element never scrolls.

## The setup

The component's host becomes the scroll container, with the height the full-height pages use:

```css
:host {
    display: block;
    height: calc(var(--app-page-height, 100vh) - 64px);
    overflow-y: auto;
    scrollbar-gutter: stable;
}
```

`scrollbar-gutter: stable` reserves the scrollbar's width before there is anything to scroll, so the column does not
shift when the content grows.

Centre the content in an inner wrapper (`.page` with `max-width` and `margin: 0 auto`), not on the host. The route
animation (`animations/fade-in.animation.ts`) positions the entering host absolutely while it fades in, where auto
margins on the host do not centre; a centred host starts at the left and jumps to the middle when the animation ends.

Anything that watches scrolling has to watch the host, not the window. An `IntersectionObserver` that loads more
entries takes the host as `root`: with the default root (the viewport), its `rootMargin` widens the viewport, which the
host clips anyway, so the next page would only load once the end is already visible. See
[long-lists-load-on-scroll-without-virtual-scrolling.md](long-lists-load-on-scroll-without-virtual-scrolling.md).
