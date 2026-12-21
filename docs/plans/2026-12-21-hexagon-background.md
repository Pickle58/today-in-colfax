# Plan: hexagon background (spec 0003)

**Date**: 2026-12-21

## Steps

1. **Tile file.** Add `public/pattern-hexagons.svg`: the `<path>` from `assets/pattern-hexagons.svg`, no background fill, `stroke="#ffffff"`, same `88` × `50.5` size and path data. Keep `assets/pattern-hexagons.svg` unchanged.
2. **Colour variable.** The texture uses the existing `--line` theme colour, so light and dark each give it the right tone.
3. **Mask layer.** Add `body::before`: fixed, fills the screen, `z-index: -1`, `background-color: var(--line)`, tile as `mask` repeated at its natural 88 × 50.5 size, `pointer-events: none`. Include a `-webkit-mask` copy for Safari.
4. **Check.**
   - Run `npm run build` and confirm it passes.
   - Start the dev server and look at the page in light mode, dark mode, and at a small screen width. Confirm the lines show around the cards, not inside them, and do not cause scrollbars.
   - Confirm the texture is faint enough that text contrast is not lowered.
