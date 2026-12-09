# RustKore brand assets

The supplied original assets are preserved in `originals/` without changes:

- `rustkorestroke.svg` and `rustkorestroke.png`: primary platform logo.
- `rustkorefill.svg`: primary favicon (also copied to `/favicon.svg` to preserve the conventional URL).
- `rustkorefill.png`: PNG favicon fallback.

The Discord footer icon is the supplied fill PNG resized proportionally to 64×64:

- Public URL: `https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png`
- Repository path: `public/brand/correlation/v1/rustkorefill-64.png`
- Source: `originals/rustkorefill.png`

This versioned correlation asset is part of the persistent message identity contract. Keep the `v1` file and URL available unchanged even when later brand versions are added. Publish later variants under a new versioned path; never overwrite or remove `v1`. The cache policy is immutable because the URL is versioned.

The versioned asset is served as a static file. Its URL is intended to carry a Discord correlation fragment; fragments are not sent to the asset server and do not change the cached image representation.
