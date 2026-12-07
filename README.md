# Christmas tree (three.js)

Live: https://antoinemopa.github.io/tree-2026/

- `npm run dev`: dev server. `npm run build`: writes `dist/christmas-tree.html`, one self-contained file that opens from disk.
- Quality: `?q=low|medium|high` (medium = 343k needles).

| Part | How |
|---|---|
| Tree | Procedural fir: whorls → flat sprays → twigs. Seeded, so it looks the same on every load |
| Needles | Real geometry: one 9-triangle needle, instanced 343k× in **1 draw call**. Silver undersides, lighter new growth at the tips |
| Interior darkness | Baked AO in the instance colors, from how deep each needle sits in the cone |
| Room | Corner walls, wainscoting, procedural oak planks (color + roughness + bump) |
| Lighting | Warm shadow-casting spot, cool fill, rim, low-intensity IBL, ACES |

Rendering cost:
- Draws a frame only while the camera moves (render on demand).
- Draws shadow maps once (`shadowMap.autoUpdate = false`).
- 16 draw calls; about 15 ms per frame at 1400×900 on this Mac.
- Builds in about 1 s (canvas textures ≈ 0.3 s, tree ≈ 0.35 s).

The tree stands in the room corner; branches bend along the walls (`wallLimits`).

Hooks for decorations: `tree` group in `main.ts`. `generateTreeSkeleton()` returns every limb polyline, so ornaments can attach to branch tips.
