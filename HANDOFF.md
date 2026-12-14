# Handoff — Urban Sketch & Watercolor Atelier

## Product intent

`PLAN.md` is the source of truth. The user's camera/album photo is the input image; the app should help transform it into composition, perspective, line-art, watercolor-value, and review outputs. The app now opens in an empty photo-first state.

## Current implementation

- Vite + React + TypeScript app with Zustand store and four modes: Frame, Line, Color, Review.
- Camera capture and album/file inputs, drag-and-drop, image type checks, decode errors, same-file reselection, and Blob URL cleanup.
- Canvas pan/zoom, long-press original view, split comparison, crop presets, composition guides, manual reference lines, crop offsets, and straighten control.
- OpenCV.js WASM runs in a Web Worker. Preview images are capped at 1080px and sent with transferable buffers. `withMatScope` is used in the OpenCV pipelines.
- OpenCV pipelines exist for perspective analysis/correction, line extraction, watercolor translation/value zones, pigment matching, inpainting, and sketch alignment. Review can hold a second user sketch photo.
- PNG exports include current-mode output and an A4 lesson sheet compositor.
- Vitest + Testing Library coverage exists for import, geometry/color helpers, and OpenCV pipeline behavior.

## User-provided perspective sample photos

`src/constants/samplePhotos.ts` imports the photos supplied at the project root:

- `sample_1p.webp` — 1-point alley photo, 1752 × 2336.
- `sample_2p.jpeg` — 2-point corner-street photo, 2336 × 1752.
- `sample_3p.jpeg` — 3-point aerial city photo, 1752 × 2336.

They are selectable from the empty landing screen and from the in-canvas “투시 샘플” menu. Small 480px thumbnails are served separately so the picker does not download all full-resolution photos. The landing picker was visually confirmed with all three photos; no sample remains selected after the final page reload.

## Verification performed on 2026-12-15

- `npm run build` passes. Vite emits two warnings because `@techstark/opencv-js` references Node `crypto` and `fs`; those modules are externalized for browser use.
- `npm test` passes: 3 test files, 21 tests.
- Browser checks loaded all three supplied photos, confirmed their dimensions and sample labels, and observed the OpenCV worker become ready and return a processed result.
- **Perspective detection did not find a vanishing point on these three sample photos.** The UI showed a 0° vertical tilt and no detected VP for the checked images. The line/perspective pipeline needs tuning against these real photos before treating automatic VP detection or correction as validated.
- Physical camera capture was not tested on a mobile device.

## Known issues / next work

1. Tune `src/workers/pipelines/perspective.ts` using these three real-photo fixtures. Add integration tests that assert meaningful VP/vertical analysis, especially 3-point vertical convergence.
2. Determine whether the selected 3-point sample is intended as a steep downward view. Current auto correction primarily addresses converging verticals; preserve this viewpoint distinction in labels and expected behavior.
3. The OpenCV worker bundle is large (~15.6 MB); investigate loading the WASM payload separately and keeping UI responsive while it initializes.
4. Exercise camera capture on iOS/Android and confirm picker behavior on-device.
5. Continue reviewing controls against `PLAN.md`; an existing UI control or pipeline module does not guarantee the full workflow is complete.

## Run and verify

```sh
npm install
npm run dev
npm run build
npm test
```

