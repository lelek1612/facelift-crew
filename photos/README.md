# tools/photos

Downloads and resizes photos from a business website for a demo. No model, deterministic, built on `sharp` (local, in `tools/photos/node_modules`, `npm ci` on first run).

## 1. fetch

    tools/photos/photos fetch --facts ~/wiki-local-web/businesses/<slug>.md --out <notes-dir>/photos/ [--max-edge 1920] [--quality 82]

- URLs from the "Materials" section (or Polish "Materiały") of the facts file; items not starting with a URL (e.g. "Excluded:") and URLs containing `logo`/`fotolia` are skipped.
- URL with a `-WIDTHxHEIGHT` suffix (e.g. `DAF-1600x900.jpg`): first tried without the suffix (original), then with it (then a note appears in the table).
- Allowed domains: from "Website:"/"Site:" (or "Strona:") and from the photo URLs in the file; redirects to other domains are rejected.
- Result: `orig/` (originals unchanged, with EXIF and GPS: do not put them in the demo), `demo/` (WebP quality 82, long edge ≤ 1920, never upscales, EXIF rotation applied and EXIF removed together with GPS; JPEG when WebP is larger than the original), `manifest.json`, a table on stdout.
- "note" column: `original < 1280 px: do not use at full width`, `possibly blurry` (heuristic: Laplacian variance, `BLUR_STDEV` threshold in `photos.mjs`), `only the size-suffixed version`.
- Exit code 1 when some photo could not be downloaded (the rest are saved).
- The script does not look at the photos: whether they show people is checked by a human/Designer.

## 2. comments

    tools/photos/photos comments --manifest <notes>/photos/manifest.json --pick daf,img-6212 --to <demo>/img/

Copies the chosen files from `demo/` to `--to` and prints `<!-- PHOTO-FROM-BUSINESS-SITE: original-url -->` plus `<img ... width height>` to paste.

## 3. budget

    tools/photos/photos budget --dir <demo>/img --limit-mb 4

When the total > limit, in turn: quality 78 → 74 → 70, then long edge 1800 → 1700 → 1600 (quality 70). Never below 1280 px width for files that already have it. Every step is computed from the loaded files; files are written only when the limit is met (no file changes on failure). Changed files are printed with their new `width`/`height`: fix the attributes in the HTML after `budget`. When the limit is still exceeded: code 1 and a list of the largest files (a human decides which to drop). Hard hosting limit: 10 MB.

## Tests

    cd tools/photos && npm test   # offline, local test server
