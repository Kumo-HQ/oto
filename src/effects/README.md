# Emotion effects

- `catalog.ts` lists effect IDs and maps tags to them. Tag order determines which matching effect wins.
- `renderer.ts` dispatches canvas drawing for the app, desktop overlays and external displays.
- `particles.ts` owns pixel sprites and motion. `scenes.ts` owns lighting and landscapes. Shared canvas types and deterministic noise live in `geometry.ts`.
- `sakura.ts` draws Sakura Garden for sakura, hanami, wafuu, japanese-traditional and zen. Language alone never selects a scene. Spring and ballad retain the lighter petal effect.
- `overlay.ts` sizes desktop canvases and handles playback, reduced motion and cleanup.

To add an effect, register its ID and tags in the catalog, implement its drawing routine and connect it in the renderer. Keep motion tied to elapsed seconds. Test a small widget and a wide lyric overlay.

Run `npm test`, `npm run check` and `npm run build`. Then run `npm run build:effects` to produce `dist/effects/renderer.js` for standalone dashboards. It exposes `otoArtEffects.moodKinds` and `otoArtEffects.paintMood(context, effect, seconds, energy)`. The normal app build clears dist.
