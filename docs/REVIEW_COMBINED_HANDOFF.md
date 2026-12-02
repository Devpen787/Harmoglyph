# Handoff: combined review candidate (Kiro)

Updated at each milestone. Local only: not merged, not deployed.

- Worktree: `/Users/devinsonpena/.t3/worktrees/Harmoglyph/codex-harmoglyph-review-combined`
- Branch: `codex/harmoglyph-review-combined`, based on the pushed math branch `0fb6fac` (`codex/harmoglyph-math-languages`, left unchanged).
- `node_modules` is a symlink to the math worktree's install. It is untracked; do not commit it.
- Patch: `/tmp/Harmoglyph-Unified-Studio.patch`, sha256 `f29d90dfab93fb2f1f1be13a945efb15e83fb89bdbfd3595b2c90a2f83bd5acf` (source 87ecf27 on 61c4f09).

## Done
1. `2ddf01d`: the patch applied unchanged, except the two `CompositionJourneyView` files. The `.tsx` takes the patch version; the `.css` keeps both sides.
2. W3 engines made long-score ready: calculus centres aggregated, span-based saturation `fieldScale()`, `dominantNoteAt()` for click→note. Dynamics cached and causal, with an active-note window and fixed trail stride. Curves capped at 4 cycles, with fewer samples for dense scores. Structures searches at most 64 cells back. New `mathLongForm.test.ts` covers a 1536-beat, 4000-note score and the imported 384-beat MIDI fixture.

## Next (in order)
1. Studio integration of W3 as an explicit second variant: `variant: 'studio' | 'wheel'` in `studioOriginals` choices (optional on parse). Wheel 2D renders SVG through `StudioArtworkFrame`, so SVG and PNG export work. Wheel 3D uses `CalculusSurfaceView` and `MathSceneSpace`, with click→noteId, camera save, and GLB meshes.
2. Long editor: convert a short score to full-song, tempo-map editor, insert at beat, onset input, go to beat.
3. Browser: a long import workflow, 2D/3D passage parity, scheduling, exports, draft reopen, mobile 3D, reduced motion. Also Safari/WebKit and Firefox only if installed.
4. Update `.kiro/specs/harmoglyph-motion/tasks.md` with exact evidence.

## Known decisions for Dev
- Two implementations of each math family now coexist: the patch "Studio" (time × pitch) and Kiro "Wheel" (pitch-class wheel). Neither is removed.
- Calculus brightness is strictly causal (scale from span only). The maximum-density synthetic score saturates hot spots; normalising by the whole score would fix that but would let future notes affect current brightness.

## Commands
```
npx tsc --noEmit
node --import tsx --test src/engine/*.test.ts   # or: npm test
npx vite build
```
