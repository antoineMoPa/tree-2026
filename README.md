# Christmas tree (three.js)

<p align="center">
  <img src="docs/screenshot.png" alt="Decorated Christmas tree in a room corner, with a train, houses and gifts on foam snow" width="600">
</p>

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

## Decorations (WIP)

Asset code in `src/decorations/assets/` is copied from the asset exploration task (cm units, scaled ×0.01). Houses render their low meshes without the brick bake (the bake takes seconds per house).

| Piece | How it's placed | Cost |
|---|---|---|
| Balls, glass icicles, snowflakes, candy canes, pinecones, star | Hung on outer twigs facing the room, spaced apart | ~230 meshes batched into ~50 by material |
| C7 light string | Spiral around the cone, twinkles | 2 instanced draws + 4 weak fill lights |
| Train + rails (no smoke) | Oval around the stand | Cars batched per car; blob shadows (shadow maps stay static) |
| Streetlamps | Village around the track | Batched, no real lights |
| Carousel ornament | One, hung on a lower branch facing the room; spins, horses bob | Batched per moving part |
| 3 gifts (as authored, shown 1.5×) | Clustered inside the track, near the stand | Batched |
| 3 tiny houses | On the foam, outside the track | Batched; lit panes flicker, no point lights |
| Tunnel hill | Snow berm over the back curve, concrete headwalls with arches, dark lining | 4 draws |
| Foam snow patch | Lumpy pad under the village, pressed against the walls; village sits on top | 1 draw, baked dip shading in vertex colors |

- `?decorations=off` shows the bare tree, rendered on demand.
- `?view=village` starts the camera on the train.
- The glass icicles use alpha-blended glass instead of transmission, because transmission would render the tree twice per frame.
