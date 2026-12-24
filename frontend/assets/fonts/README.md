# Web typography

The WOFF2 files are unmodified Latin subsets from the official Google Fonts
CSS API, downloaded on 2026-12-21. `next/font/local` serves them from the app;
builds and visitors do not need a Google Fonts connection.

| Family | Role | Weights/styles | Source |
| --- | --- | --- | --- |
| Bodoni Moda | Public hero, section and information-page headings | 400–900, upright and italic, variable optical size | https://github.com/googlefonts/Bodoni |
| Anton | Short, condensed headline leads on the homepage only | 400 upright | https://github.com/googlefonts/AntonFont |
| Cormorant Garamond | Smaller editorial headings, workspace titles, album details | 500–600, upright and italic | https://github.com/googlefonts/Cormorant |
| Great Vibes | Short headline accents, invitation names and keepsake captions | 400 upright | https://github.com/googlefonts/great-vibes |
| Plus Jakarta Sans | Body, navigation, controls; 300 for public wordmarks | 200–800 upright | https://github.com/tokotype/PlusJakartaSans |

Full SIL Open Font License notices are in `public/fonts/*-OFL.txt` and are
referenced by `scripts/licenses.mjs`. Keep those notices with the assets.
System fallbacks cover characters outside the Latin subset.

Use Bodoni only at display sizes and retain its real italic face. Keep script
out of navigation, controls and paragraphs. Allow space for italic overhangs
and script ascenders/descenders. The public wordmark uses the existing brand
icon with geometric text, rather than an image of lettering.

Use `text-gold` sparingly on dark backgrounds for metallic highlights. Its
shared gradient lives in `app/globals.css`; the utility includes a solid-colour
fallback and a forced-colours override. Keep light-paper captions in dark ink.

`NotoSans-Regular.ttf` is the existing PDF font and is independent of the web
typography above.

The homepage headline pairs a bold condensed Anton lead with a gold Bodoni
italic focal word and a shorter handwritten finish. Anton repeats only in the
closing headline; its single 400 face is already heavy, so do not add synthetic
bold or italic. It is loaded by `frontend/fonts/home-headline-font.ts` on the homepage only.
Size the composition relative to its column and preserve the gap around the
rotated signature. Main section headings pair 700-weight upright Bodoni with
600-weight italic. Keep navigation, body text and controls in Jakarta.
The celebration strip uses light (300) uppercase Jakarta at display size,
inspired by travel-editorial titles. Keep this lighter treatment out of small
labels and controls. Hero line boxes may overlap to compensate for the fonts'
built-in whitespace; check the visible lettering at mobile and desktop sizes.
