# src

- Public list/tile images render through `ListImage` (fixed preview files under `previews/s640|s1280/` beside the original, fallback to the original); uploads call `savePreviews` — no on-demand transforms, so sizes stay fixed and free.
