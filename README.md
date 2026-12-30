# OCR

A one-page site that pulls names, dates, IDs and contact details out of medical and legal documents (PDF, JPG or PNG).

Everything happens in the browser tab. Documents are never uploaded, and nothing is written to cookies, browser storage or a server. The OCR engine, language data and font are served with the site, and a content security policy blocks requests to anywhere else.

## Run it

Needs a current version of Node.js.

```bash
npm install
npm run dev
```

`npm test` runs the extraction tests. `npm run build` writes a static site to `dist/`, which any static host can serve.

## Publish it

```bash
npm run deploy
```

This tests and builds the site, then pushes the result to the `gh-pages` branch. GitHub Pages must be set to serve that branch from `/ (root)`.

## How it works

| File | Job |
|---|---|
| `src/read.ts` | Reads text from PDFs directly, including filled-in form fields. Runs OCR on scans and photos. |
| `src/layout.ts` | Rebuilds rows and columns from word positions. |
| `src/extract.ts` | Finds labelled values, case captions, contract parties and contact details. Add new labels to `LABELS`. |
| `src/names.ts` | Splits names into prefix, first, middle, last and suffix. |
| `src/main.ts` | The interface. |

## Limits

- English only, one document at a time, up to 25 MB and 20 pages.
- Handwriting reads poorly, and unusual layouts will miss fields.
- Values marked "Check this" were unclear, but an unmarked value can still be wrong. Check results against the original.

## Credits

[Tesseract.js](https://github.com/naptha/tesseract.js), [PDF.js](https://github.com/mozilla/pdf.js) and the [Outfit](https://fonts.google.com/specimen/Outfit) typeface (SIL Open Font License, see `public/fonts/OFL.txt`).
