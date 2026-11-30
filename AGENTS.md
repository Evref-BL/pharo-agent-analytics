# Agent guide for pharo-agent-analytics

Read `README.md` first. It reads any export of the tools' spans, not one
study's only.

## Validation

```sh
uv run pytest
uv run --group check python scripts/check_ocel.py out/calls.ocel.sqlite
cd site && npm run build
```

## Issues and pull requests

Read `CONTRIBUTING.md` before opening either. `gh issue create --body` and
`gh pr create --body` skip the forms in `.github/`: write their headings
yourself.
