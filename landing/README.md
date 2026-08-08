# mitair — landing page

Static, self-contained landing page for **mitair**, with the Android app bundled
for direct download.

```
landing/
  index.html      ← the page (open it in a browser)
  Mitair.apk      ← the app, linked from the Download buttons
  fonts/          ← drop a 1001fonts display face here (see fonts/README.md)
  images/         ← product screenshots used in the gallery
```

## Run / deploy

- **Preview:** open `index.html` in any browser.
- **Deploy:** upload the whole `landing/` folder to any static host (Vercel,
  Netlify, GitHub Pages, S3). The APK download and all links are relative, so it
  works as-is. Ensure the host serves `.apk` as a downloadable file.

## Product screenshots

The Screens section uses the product captures stored in `images/`. Add or replace
gallery images there and update their paths, alt text, and captions in `index.html`.

## Fonts

Headings use *Fraunces* and body copy uses *Manrope*, loaded from Google Fonts
with local system fallbacks.

## Brand tokens (already applied)

- Eco green `#4E9F3D`, Trace sea-blue `#0077B6`, deep ink `#102C3D`, green→blue
  gradient, and the AQI colour scale as an accent band.
- Logo is the real mitair leaf/wing mark, inlined as SVG (no image dependency).
