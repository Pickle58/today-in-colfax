# 0002. Favicon and link preview

**Date**: 2026-12-20
**Status**: In Progress

## Summary

Give Today in Colfax a proper icon and link preview so a shared link looks finished in chat, search, and on a phone home screen. The site stays static and uses only its own files, with no new service and no keys.

## Requirements

**User stories**:

- As the owner, I want the browser tab and home screen icon to show a clear local mark, so the site is easy to find again.
- As anyone sharing the link, I want chat and search previews to show the right title, description, and image, so the link reads well before it is opened.

**Acceptance criteria**:

- **AC-1**: The site serves a favicon (SVG and ICO fallback), an apple touch icon, and 192 and 512 pixel app icons. No icon request fails.
- **AC-2**: The page head has a title, a description, and Open Graph and Twitter card tags. Each uses the live address `https://today-in-colfax.vercel.app` and the preview image `/og-image.png` (1200 by 630).
- **AC-3**: `/site.webmanifest` lists the app name, start path, theme colors, and icons, so the page can be added to a phone home screen.
- **AC-4**: The assets are plain files in `public/` and the page stays a static build with no new dependency or service.

## Decision

Use hand made SVG and PNG art that matches the page colors (`#faf6ee` paper, `#a35230` sun, `#322f2a` and `#6d645a` hills). Put the files in `public/` and add the head tags in `src/layouts/Layout.astro`. Use one constant live URL for the preview tags. No analytics, no CDN, and no external image host.

## Consequences

- Sharing the link in chat, social apps, and search shows a calm preview instead of bare text.
- Phones can add the page to the home screen with a real icon.
- The preview image and icons are static files that must be kept in step with the site colors if the theme changes.

## Follow-up

None.
