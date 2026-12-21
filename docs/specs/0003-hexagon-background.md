# 0003. Hexagon background

**Date**: 2026-12-21
**Status**: Accepted

## Summary

Use the hexagon tile in `assets/pattern-hexagons.svg` as a faint texture on the page background. The texture sits behind the cards and changes colour with the light and dark themes.

## Intent and why

The tile is a calm pattern that suits the page. As it is now it has a solid indigo fill and blue lines, which do not fit the warm paper look. With the fill removed and a quiet line colour, it adds a little local texture without pulling attention from the date, weather, and events.

## Goals

- A faint hexagon texture shows on the page background in both light and dark themes.
- The texture shows around the cards and never inside them.
- The original tile file is kept as the source of the line shapes.

## Non-goals

- No change to card, banner, or text colours.
- No texture on cards, headers, banners, footer, or the `noscript` box.
- No change to page content, scripts, or data.

## Anti-goals

- A texture strong enough to lower text contrast.
- A separate colour per theme that has to be edited in the SVG file.
- Any new dependency, key, or service.

## Constraints

- Plain CSS in `src/styles/global.css`, static output, Astro only.
- Light and dark themes come from CSS variables in `global.css`.
- Card and banner backgrounds stay opaque, so they cover the texture by themselves.
- The page must stay calm and accessible (`AGENTS.md`).

## Approaches

1. **Mask layer (chosen).** One line-only tile file in `public/`. A fixed `body::before` layer is filled with `--hex-line` and uses the tile as a mask. Light and dark each set their own `--hex-line` value. One asset, exact theme control.
2. **Two inline SVG images in CSS.** One data URI per theme with the stroke colour written in. Path data is copied twice and is hard to edit later.
3. **One SVG file with a fixed colour.** Simplest, but one colour cannot be faint on both cream and near-black.

Way 1 was picked because it keeps one copy of the tile and lets the line colour come from the theme variables.

## Decisions

- **Tile file**: copy the `<path>` from `assets/pattern-hexagons.svg` into a new `public/pattern-hexagons.svg` with no `<rect>` fill and one stroke colour (white). Keep the size `88` by `50.5` and the path data unchanged. The source file in `assets/` is not edited.
- **Layer**: `body::before` is fixed to the viewport, fills the screen, repeats the tile at its natural `88px 50.5px` size, and has `pointer-events: none`. It sits below the page content in paint order, so cards cover it.
- **Colour**: the texture uses the existing `--line` theme colour (`#e9dfd0` in light, `#38332d` in dark). The first draft added a separate `--hex-line` with the same values; the review removed it so the texture stays in step with the page hairlines.
- **"Behind cards"**: the texture is on the page background only. Because `.card`, `.alert-banner`, and `.noscript` have opaque backgrounds, it does not show inside them. No extra rules are needed for that, but check it in both themes.
- **No motion and no print change**: leave it as it is. (My call: no separate print rule for now.)

## Left to the builder

- Check in light and dark mode that the lines are visible but faint, and that no text area shows the texture.
- Check on a small screen that the fixed layer does not cause scroll or blur.
- `npm run build` (or `npx astro check`) still passes.
