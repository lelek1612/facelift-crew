# template: starting point of a demo (no model)

`template/template new <slug> --facts data/businesses/<slug>.md --out <slug>-v1 [--no-map]`

- Reads from the facts file: the `#` heading (name), `- Address:`, `- Town:`, the phone line (label from the language pack), `- Business e-mail:`, `- Hours:`. A missing value stays as `[PLACEHOLDER]` and is listed. No published hours = no hours on the page.
- Texts (buttons, form, footer) come from `demo` in `locales/<lang>.json`; `[...]` markers in the page are for the Designer to write.

## Fixed (do not change; `qa/` and `check/` test it)
`lang`, viewport, `noindex`; skip link, landmarks, one `h1`, `:focus-visible`, reduced motion, touch targets ≥ 44 px; the menu mechanism (`aria-expanded`, `js/main.js`); the demo form (no `action`/`method`, notice, errors, `role=status`); `tel:`/`mailto:` links; map caption and link; the `demo-notice` block; the footer line with © and the year.

## Free (marked `DESIGN HERE`)
`:root` values, local fonts (with the licence noted in the CSS), hero, offer and about sections, motif, photos, extra components.
