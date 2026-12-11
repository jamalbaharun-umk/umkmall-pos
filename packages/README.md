# Packages

[← Back to the project README](../README.md)

| Package | What it is |
|---|---|
| [`lapak-ui`](lapak-ui/README.md) | `@lapak/ui`, the POS design system (design 80): `@umkmall/ui` in Lapak's tokens, plus the POS's own components. What [pos-web](../apps/pos-web/README.md) imports. Workspace only, never published |
| [`ui`](ui/README.md) | `@umkmall/ui`, UMKMall's design system: primitives, compositions, layouts and tokens. Wrapped by `lapak-ui` |

`ui/` is a **vendored copy** of the UMKMall monorepo package. **Never edit it here:** change it in the monorepo, then
refresh the copy. Details are in [POS-COPY.md](ui/POS-COPY.md). Its own README is the upstream one, so links in it that
point into the monorepo do not resolve in this repository.
