# Kiro W2-A implementation tasks — isolated first integration

**Status 20 Nov 2026:** T0–T5 executed by Kiro CLI on this branch. Commit SHA and CI result are in the PR #5 comment for this commit. Visual direction is **not** approved; awaiting ChatGPT code review and Dev visual review.

- [x] **T0 — Protect worktree.** Fetch branch `work/w2-signature-motion-2026-11-20` and confirm it is based on PR #4 HEAD `2b653ec`. Check `git status` and preserve pre-existing local changes. Read W2 requirements, design, prior W0/W1 handoff and the precise existing `CompositionJourneyView` + composition model. Do not overwrite untracked files.
- [x] **T1 — First meaningful failing tests.** Write and run tests on a pure motion-model contract: consistent timestamps produce equal coordinates; score changes affect musical motion; Leap Dialogue retains independent source tracks; invalid/nonfinite values fail closed; all positions finite and in bounds. Capture actual failure before implementation; don't manufacture failing tests based only on missing import without specifying the intended behavior.
- [x] **T2 — Build score-derived continuous motion kernel.** Implement one coherent Ribbon grammar (bounded melodic contour + meaningful interval/rhythm/velocity/phrase dynamics, gentle damped coupling if justified). Model independent of React/WebAudio, with stable IDs and explicit formula/design mappings. Do not add a new generalized physics framework or random particles.
- [x] **T3 — Integrate into real user flow.** Add a Ribbon option inside the existing Compose & Art art field. Connect its motion to current audio-clock-derived beat and score; preserve existing Orbit/Bloom/Weave, note selection and inspector, responsive layout, Full show, scrub, completed-art view and SVG export. Source-to-visible-geometry interactions should be keyboard accessible. Keep all original formula/3D features reachable.
- [x] **T4 — Contrasting fixture proof.** Exercise First Mark, Glass Garden, Ascending Light, Pulse Study and Leap Dialogue. Compare repeatable checkpoints and visibly distinct dynamics; prove edit→motion causal change. Capture screenshots from the actual app in an accessible headed browser if feasible and note subjective design uncertainty. Do not recreate or claim to have imported earlier standalone experimental source code.
- [x] **T5 — Independent verification and stop.** Run `npm run lint`, `npm run test:composition`, timeline tests, motion tests, seeded PBT 5×100 and `npm run build`. Add the new motion-test command to existing CI so it runs independently on the W2 commit. Read resulting GitHub Actions status. Record exact Kiro changes/test results, demo paths/screenshots, caveats and SHA in the existing evidence lineage or W2 PR description. Commit/push only scoped W2 code/tests/evidence to W2 branch. **Do not merge, deploy, change main, alter audio envelope, or move to W3.** Stop for ChatGPT code and Dev visual review.

Parallel W0 eligibility origin check and remaining W1 human audio observation remain open for submission; do not re-run or block W2 implementation on those while they are separately tracked.

### Execution notes (Kiro CLI, 20 Nov 2026)
- T0: branch tracks `origin/work/w2-signature-motion-2026-11-20`, which contains PR #4 head `2b653ec`; only pre-existing local file (untracked `package-lock.json`) left untouched.
- T1: 13 behaviour tests in `src/engine/compositionMotion.test.ts` run against a typed stub: 11 fail, 2 pass vacuously (empty tracks). Log: `docs/evidence/w2/t1-failing-run-2026-11-20.txt`.
- T2: `src/engine/compositionMotion.ts` (pure). 13/13 pass. Mutation checks (teleporting jump, wall-clock dependence) are caught: `docs/evidence/w2/t2-mutation-checks-2026-11-20.txt`.
- T3: Ribbon added to the existing Compose & Art grammar switch; Orbit/Bloom/Weave unchanged.
- T4: real-app capture of all five presets in headed Chrome for Testing 156: `docs/evidence/w2/screenshots/`, `docs/evidence/w2/ui-check-2026-11-20.json`.
- T5: `npm run test:motion` added and wired into `.github/workflows/w0-baseline.yml`.

### W2-B (Kiro CLI, 21 Nov 2026) — response to "Independent W2-A review"
- [x] Rest attribution: samples name a note only while it sounds; silence is a labelled `rest` bridge. 3 regressions failed on `decb96c`, pass now.
- [x] Browser check: live motion requires two observations while playing, both with head positions, displacement > 1 px.
- [x] Candidate grammar "Current" (`src/engine/compositionCurrent.ts`), 10 tests; Ribbon kept as baseline.
- [x] Real voice coupling in Current (consonance-weighted, one-directional, λ ≤ 0.3); Ribbon links relabelled as annotations.
- [x] A/B screenshots, 5 presets × 2 grammars × (in-progress, complete): `docs/evidence/w2/w2b-screenshots/ab-contact-sheet.png`.
- [x] Focus treatment: dashed white stroke on the path at `:focus-visible`, no rectangular outline.
- [x] Live-motion browser evidence: was blocked in W2-B (frozen AudioContext clock); W2-C reran the corrected check, 15/15 pass (see W2-C notes).
- [ ] Dev visual selection between Ribbon and Current.

### W2-C (Kiro CLI, 21–22 Nov 2026) — response to "ChatGPT independent W2-B review"
- [x] Same-track overlap: samples list all sounding notes (`activeNoteIds`); newest owns the position; motion returns to the older note when the inner one ends. 3 regressions failed first; preset frames byte-identical to `6391704`.
- [x] Audio-clock diagnosis: the stall is intermittent and environmental (output-device stream), not Harmoglyph-specific; 0/20 frozen on repeat; Web Audio without an output device always ran.
- [x] Luminous material for Current (`src/engine/currentMaterial.ts`, 6 tests), appearance only; Current kept unchanged for comparison.
- [x] Real-app A/B, pitch edit and coupling captures: `docs/evidence/w2/w2c-screenshots/w2c-contact-sheet.png`.
- [ ] Dev visual review. Kiro's own assessment: Luminous still reads as a line chart (see handoff).
- [ ] Proposed, not implemented (needs approval): detect a stalled audio clock after Play and tell the user instead of silently freezing.

### W2-D (Kiro CLI, 22 Nov 2026) — Dev-approved options 1 + 2 after the be-of-dao.com reference
- [x] Filament material (`src/engine/filamentMaterial.ts`, 7 tests written first): each voice is a bundle of 36 hashed (non-random) strands on the existing motion coordinates; works on Current and Ribbon frames.
- [x] DAO-inspired palette while Filament is selected: black ground, bone white, one warm hue per voice; other styles unchanged. No new fonts.
- [ ] Dev visual review (open questions in handoff W2-D section).

### W2-E (Kiro CLI, 22 Nov 2026) — Filament II volume variant, W2-D kept as A/B baseline
- [x] `buildFilamentLayer(..., { variant: 'volume' })`; default stays W2-D (fingerprint `43f014de77daa5d4` unchanged).
- [x] Volume from note thickness; First Mark sparse control; rests identical to W2-D; coupling bends eased across each real coupling window, zero outside and with zero coupling. 5 focused tests (4 failed first).
- [x] Real-app A/B at matching beats/viewport/framing, fixed-view Glass Garden edit, mouse + keyboard selection, export determinism, playback motion.
- [ ] Dev visual review (tradeoffs in handoff W2-E section).

## Finish the musical artwork — Dev's product direction, 22 November 2026

Done means a creator can hear an arrangement, watch its artwork grow, hang a cohesive print, rotate the complete static 3D sculpture, and reopen one editable digital original. Selecting a meaningful region reveals its musical sources, mapping and time range and plays the corresponding passage. The score, style, mapping version and framing reproduce the declared result. The static digital sculpture is required. Physical fabrication is a separate optional outcome.

Tick each item after recording its revision and evidence here or in the existing handoff. Dev chooses the artwork. A screenshot, a CI result, a listening observation and a physical print establish different things.

### Reference passage and visual baseline
- [x] Use Leap Dialogue as the first controlled two-voice study. At revision `2b722858`, the score has 8 lead notes, 4 counterline notes, 8 beats and 104 BPM. Recomputed three region anchors from the preset and its onset generator below. Beat offsets are zero-based.
- [x] Confirm W2-E implementation and independent CI [45033423063](https://github.com/Devpen787/Harmoglyph/actions/runs/45033423063). The [browser evidence](../../../docs/evidence/w2/w2e-ab-check.json) records repeat-identical SVG export with 12 note paths, keyboard/mouse selection, and a controlled pitch edit. The [contact sheet](../../../docs/evidence/w2/w2e-screenshots/w2e-ab-contact-sheet.png) is ready for visual review.

| Beat offset | Melody | Counterline | Check in both views |
|---|---|---|---|
| 0 | lead-1, C4 | counter-1, C3 | Identify the opening octave and audition it |
| 2 | lead-3, E5 | counter-2, G3 | Match the third lead onset to its two sounding voices |
| 6 | lead-7, D5 | counter-4, G3 | Trace the late phrase and its movement into the ending |

### Make and hear the music
- [ ] Compose and save a new original passage using the editor. Audition melody and bass separately and together. Add rhythmic accents intentionally.
- [ ] For the known-song path, select a recognizable 4–8-bar passage of Wake Me Up and a source permitted for the intended use. Record arrangement and source credits.
- [ ] Enter or import the melody, check pitch and rhythm by ear, then add bass and pulse. Compare to the chosen reference and label playback as the arrangement. Evaluate MIDI/MusicXML import against manual entry if it helps scale to a full song.
- [ ] Expand both studies section by section to completed pieces. If playback of a specific recording is desired, separately test authorized audio aligned to verified phrase timestamps.

### Shape and print
- [ ] Compare both Filament versions at matching framing. Use First Mark for silence, Glass Garden for a single voice and Leap Dialogue for counterpoint. Dev chooses a print candidate.
- [ ] Compare continuous and phrase-grouped layouts on a longer score. Run controlled tests for pitch, rhythm, and coupling with one input changed at a time. Record which visual rules are authored and which values come from the score.
- [ ] Export the approved full composition as SVG. Set intended paper size and margins, open independently, print at size and assess line weight, silhouette and balance at wall distance.

### Link the sculpture and the score
- [x] **Next Kiro implementation:** Generate one static 3D study from Leap Dialogue's existing score-derived paths, retaining both voices and the three region anchors above. Reuse the 3D stage where suitable. Evaluate a shallow relief and depth-separated voices. Capture front, side and oblique views; rotate after playback ends.
  **Done (Kiro CLI, 22 Nov 2026; commit and CI in the PR #5 comment "W2-F").**
  - `src/engine/scoreSculpture.ts`: the completed Current paths in 3D, as a shallow relief and as voices separated in depth.
  - `src/components/ScoreSculptureView.tsx`: three.js viewer following the 3D stage's conventions; the monophonic sheet stage itself is not reused because polyphonic transfer is refused.
  - 6 tests, written first, pass. The real-app check confirmed the three anchors (`lead-1/counter-1` C4+C3, `lead-3/counter-2` E5+G3, `lead-7/counter-4` D5+G3) and captured front, side and oblique views for both depths. After playback ended, auto-rotate turned 16.3° in 1.5 s and a drag rotated 90°.
  - Evidence: `docs/evidence/w2/w2f-sculpture-check.json`, `docs/evidence/w2/w2f-screenshots/w2f-sculpture-contact-sheet.png`. Visual direction awaits Dev's review.
- [ ] Make a selection in either artwork resolve to the same note/phrase IDs and beat range. Audition the region and show why its geometry changed. Exercise all three anchors and a rest or zero-coupling control.
- [ ] Export the static model (GLB candidate), reopen it in an independent viewer, and check geometry, materials and multiple viewpoints. Optional physical edition: validate thickness/supports and fabricate a small proof.
- [ ] Save score, tracks, tempo, rules, versions, any seed, material, framing, camera and source-region links together. Add Open Piece with validation, legacy-score handling and preservation of the current piece on failure.
- [ ] In a clean browser reopen, play, seek, edit and re-export. Compare source IDs, timing, geometry checkpoints and final views. Verify an appearance-only edit preserves sound and motion. Check a supported formula/3D transfer and the safe refusal of a lossy polyphonic sheet transfer.
- [ ] Have a new user make, explain, save and reopen their version unaided. Record 3–5 creator observations and Dev's final print and sculpture selection.

### Release and Kiroween
- [ ] Reconcile AI Studio source history and pending changes with the draft PR stack. Establish eligibility and rights for public assets and demo music.
- [ ] Complete human listening including first play, polyphony, pause/seek, background/return and legacy playback. Check two browsers, keyboard, reduced motion, small screens and performance on the release build.
- [ ] Prepare the reviewed release SHA. Restrict development-only server operations in the public build. Verify clean install, tests, public judge URL, exports and replay.
- [ ] Assemble Kiro spec/commit/test and hook evidence with observed limits. Finish README, honest prior-art comparison, licensed public demo video under three minutes, category and Devpost preview. Obtain Dev's release/submission approval and verify the submitted links.

## W3 — Math languages on one composition (Dev decision, Kiro, Dec 2026)

**Dev decision:** one composition (the Leap Dialogue preset), four math languages (Curves, Graphical Calculus, Dynamics, Structures), one shared score and audio clock, selectable square/portrait/landscape/circle frames and a 3D view, artwork generated live during playback, editable score, existing gallery/compose/Pieces/library and immediate play preserved. Graphical Calculus first; other engines stay explicitly pending until built.

### W3-A Graphical Calculus vertical slice (branch `codex/harmoglyph-math-languages`, base `61c4f09`)
- [x] `src/engine/graphicalCalculus.ts`: pure F(x,y,beat) = Σ velocity × elapsed sounding beats × Gaussian (centre from pitch class and register, offset per voice). Height = tanh(F/4), fixed saturation. Contour level sets (marching squares), flow along ∇F or its 90° rotation, 2D colour map, SVG export, and the 3D surface all read the same F.
- [x] 16 tests (`npm run test:calculus`): silence, causality (no future-note contribution), monotonic accumulation, rests, partial playback, bounds (short and 96-beat long-form), fixed saturation, seek/replay purity, shared timeline note set, one-note edit exactness, centre mapping, frame windows, analytic gradient, flow direction, surface equals field, long-form speed.
- [x] UI in the existing journey view (`CalculusArtwork.tsx`, `CompositionJourneyView.tsx`): Filament / Graphical Calculus switch; "Frame and flow" is a collapsed secondary panel; the existing Sculpture button becomes "3D surface" for calculus. Same `play()` transport, `CompositionLookaheadCursor` and audio clock; no new transport. Editor, Pieces library and drafts untouched.
- [x] Browser evidence (production build, 1280×800 and 390×844): live accumulation during playback (beat 0.07→8, sounded notes 2→12 at the audio clock rate), four frames (aspect 1:1, 3:4, 4:3, circle), 3D surface ready with 30° rotate button (azimuth 28→58), one-note pitch edit changes the canvas, SVG export (frame and beat in header), drafts persist across reload. Screenshots: `docs/evidence/w3/`.
- [x] Reduced motion: calculus has no ambient animation and the 3D view does not auto-rotate. Checked in code only; not emulated in the browser.

### W3-B Curves, Dynamics, Structures (`src/engine/mathScenes.ts`, `npm run test:scenes`, 27 tests)
- [x] Curves: Lissajous per sounding note with the actual octave-reduced 12-TET ratio 2^(k/12) (fifth 1.4983, not 3/2). `JUST_RATIOS` exists only to prove the difference in a test. Curve is an accumulated prefix of u.
- [x] Dynamics: Aizawa attractor, fixed-step RK4 (h 0.01, 2.5 time units per beat) recomputed from beat 0. Sounding notes add a bounded pull K·velocity·envelope toward a point derived from pitch class/register. Documented in the file header: perturbation, soft norm clamp at 2, silence = unperturbed attractor. Score-only; the audio path is untouched, so the soundtrack is identical in every mode.
- [x] Structures: notes on a fixed-rate spiral (8 beats per turn, register = radius). Cells (two consecutive notes) recur when their interval matches; solid = exact repeat, dashed = transposition. Leap Dialogue shows lead-1→lead-6 as a +7 transposition. Cells exist only after their second note starts.
- [x] Shared across all three: causality (no future-note contribution), silence, seek/replay purity, prefix accumulation, bounds in the unit cube, one-note edit changes the scene only from its onset, same sounded-note set as the calculus engine and `planCompositionTimeline`, 96-beat long-form speed, SVG export.
- [x] UI: Filament | Curves | Graphical Calculus | Dynamics | Structures chips, same transport, frames (square/portrait/landscape/circle), 3D view with rotate buttons and Oblique/Front/Side/Top.
- [x] Browser evidence (production build): all four languages render Leap Dialogue (12 sounded notes at beat 8, strokes 12/10/11 for Curves/Dynamics/Structures); live accumulation during playback for Dynamics (beat 1.5→8, sounded 3→12) and Structures (1.8→6, sounded 3→9); Dynamics 3D 28 strokes, rotate ↻30° moved azimuth 28→58. Screenshots in `docs/evidence/w3/`.

### W3-C Browser verification of the shared clock and exports (Kiro, production build)
- [x] Sound scheduling is identical in all five modes (Filament, Curves, Calculus, Dynamics, Structures): Leap Dialogue Play creates 48 oscillators whose start times span 0 → 4.038 s after the first (beat 7 at 104 BPM). Measured by wrapping `AudioContext.createOscillator` before Play. This shows the schedule is unchanged; it is not a listening test.
- [x] SVG export in the browser for Curves, Calculus, Dynamics and Structures: valid `<svg>` with the language or frame attribute and the expected polylines (Calculus: 2305 rects).
- [x] Mobile 390×844: Curves and Structures fit without horizontal scroll (`docs/evidence/w3/curves-mobile.png`, `structures-mobile.png`); Calculus circle checked earlier.

### Caveats / pending
- [ ] Not verified: sound by ear, Safari/Firefox, true prefers-reduced-motion emulation (none of the new views animate on their own or auto-rotate), Dynamics/Structures at 390×844 in 3D.
- [ ] Structures on Leap Dialogue is sparse (one recurrence). A longer score would show more weaving; the 24-beat editor limit stays and the 96-beat fixture runs only in tests.
- [ ] Calculus elapsed time counts beats, so tempo does not change the picture. Dynamics look (tau, scale, chunk colours) is a designed choice awaiting Dev review.
- [ ] Dev visual review of all four languages and choice of preferred frame/flow defaults.
- [ ] Open question: PR for `codex/harmoglyph-math-languages` (stacked on PR #6's `codex/harmoglyph-gallery-first`) not yet opened.

## W4 — Combined review candidate, polish and 21-law UX pass (Kiro, Dec 2026)

Branch `codex/harmoglyph-review-combined` from `0fb6fac`; the Unified Studio patch (sha256 `f29d90df…`) applied in `2ddf01d`. Submission-facing branch `submission/kiroween-2026` adds only tree cleanup, README and lockfile.

- [x] Reconcile: patch tempo map, MIDI/MusicXML import, passage selection, originals and exports reused, not replaced. W3 kept as the "Pitch wheel" variant next to the patch's "Score map (time × pitch)"; `variant` round-trips in originals and legacy originals parse as `studio`.
- [x] Long scores: editor works beyond 24 beats (extend to full song up to 1536 beats, tempo-map list, insert at beat, onset, go to beat). Engines bounded for a 1536-beat, 4000-note score (`mathLongForm.test.ts`).
- [x] Browser, long MIDI (384 beats, 191 notes, 2 tempos): import 3:31; playback frame times median 8.3 ms, 0 frames > 50 ms; 2D/3D passage parity 3/3; camera restored to −143.24° after reload; GLB 137728 bytes, Original 41928 bytes, SVG 3600×2400, PNG 300 dpi.
- [x] Cross-browser (`docs/evidence/review/browser-check.json`, 180-frame windows): Chrome median 16.7 ms / max 16.8; Playwright WebKit 17 / 25; Playwright Firefox 8.3 / 16.7 (120 Hz). All four families sound 101 notes by beat 200; no page errors. Reduced motion: gallery art static, sculpture drift 0°; 3D surfaces 0° idle drift. Mobile 390: no horizontal scroll, tap-rotate 30°.
- [x] Visual polish (same score across comparisons, `docs/evidence/review/compare/`, `polish/`): carved 3D contours and plate fade, wheel low-value fade, Structures φ turn and log-height helix, Dynamics density by song length, sub-ring contour facets removed. Default-piece candidate: Graphical Calculus, Pitch wheel, Leap Dialogue.
- [x] 21-law UX audit (`docs/UX_LAWS_AUDIT.md`, before/after in `docs/evidence/ux/`): 2D art clicks were swallowed by a base CSS rule (fixed); empty-click hint; save/export confirmation and open export panel; content-routed imports; 44 px touch targets; 12 px labels; pointer-only focus ring; desktop editor opens at top. All measured feedback ≤ 236 ms.
- [x] Clean clone of `submission/kiroween-2026`: `npm ci`, `npm run lint`, `npm test` (159 pass), `npm run build`, `npx vite preview` and the scripted task flow on desktop and phone pass; `npm run dev` serves with no API key.
- [ ] Not verified: listening by ear, real Safari/Firefox, screen readers, colour contrast, Dev's aesthetic approval of the default piece.
- [ ] 2D export still waits for the finished piece (Tesler row 21); left for Dev.
