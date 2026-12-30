# Design guidelines for demos

Change these to your taste; the agents read this file, and `qa/` and `check/` test the measurable points.

1. Static HTML/CSS (small JavaScript for the menu and the demo form). No external resources, fonts or scripts: everything is local and paths are relative.
2. The demo is a proposal, not the official website: keep the `demo-notice` block and `noindex`. The last footer line is just © and the current year.
3. Facts only: no invented prices, numbers, reviews, opening hours or service scope. No published hours = no hours.
4. Photos: only from the business's own website (no people, logos or watermarks), each `<img>` preceded by `<!-- PHOTO-FROM-BUSINESS-SITE: original-url -->`, listed under Materials in the facts file. With `width`, `height`, a descriptive `alt`, `loading="lazy"` below the first screen. No upscaling, no AI images or stock. Directory ≤ 4 MB, file ≤ 300 KB.
5. Scope: up to about 5 subpages build all; more: home plus 2 representative subpages. No dead links.
6. Mobile first: 360-390 px, then 768 and 1280+. No horizontal scroll. Touch targets ≥ 44×44 px.
7. Contrast ≥ 4.5:1 (large headings ≥ 3:1), measured with a tool.
8. First screen: name, what the business does, phone, opening hours when published.
9. No carousels, pop-ups or heavy animation; honour `prefers-reduced-motion`.
10. Map: static image from `mapimg/` with the OpenStreetMap credit and link. No iframes or Google Maps.
11. Demo form: no `action`/`method`, permanent "demo form" notice, inline errors, nothing is sent.
