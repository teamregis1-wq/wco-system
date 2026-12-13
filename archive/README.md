# Archive

Code kept for reference only. Nothing here is built, imported or deployed.

## frontend-legacy-landing/

The earlier public landing page (animated background, hero city, mini-map card, module network,
route run). It was replaced by `frontend/components/atlas-landing/` and nothing imported these
files any more. Paths inside mirror their old locations under `frontend/`
(`components/landing/…`, `app/landing.css`). The still-used hook `use-in-view.ts` moved to
`frontend/components/atlas-landing/`.

To restore a file, move it back to the same path under `frontend/` and import it again.
