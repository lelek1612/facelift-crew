# publish: demos on this machine (no model)

1. `publish/demo publish <slug> <dir> [--allow-js] [--check]`: validates (file types, no external resources or absolute paths, ≤ 10 MB), copies to `<webroot>/demo/<random token>/`, records it in `data/manifest.tsv` and checks the URL returns 200 with `X-Robots-Tag: noindex`.
2. `publish/demo remove <slug>`; `publish/demo expire [--run]` (without `--run` it only lists).
3. `publish/local-server [port]`: local web server for trying the pipeline. Production: `deploy/Caddyfile`.
