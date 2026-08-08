# Fonts — mitair landing

The page uses a **display** face for headings and a **mono** face for labels/stats.

## Use your own experimental font (1001fonts)

The heading font is declared as `MitairDisplay` and loads from this folder if present:

1. Pick a display face from https://www.1001fonts.com/experimental-fonts.html
   (choose one with a bold/heavy weight — headings need weight).
2. Convert it to `.woff2` (e.g. https://cloudconvert.com/ttf-to-woff2) and drop it here as:
   ```
   landing/fonts/display.woff2
   ```
3. Done — the page picks it up automatically (it sits first in the font stack).

Until you add a file, headings fall back to **Fraunces** (a high-contrast
editorial serif, loaded from Google Fonts) so the page always renders. The
headline uses an *italic* accent word — pick a face with a real italic if you
want to keep that. To change the fallback, edit the `--font-display` stack and
the `<link>` in `landing/index.html`.
