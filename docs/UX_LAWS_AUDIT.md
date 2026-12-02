# Harmoglyph — 21 Laws of UX audit (combined Studio candidate)

Reference: <https://lawsofux.com/>. The laws are used as guidance, not as fixed numeric rules. Where a number is
quoted (44 px touch target, 400 ms response, 12 px text), it is the threshold this audit chose and is named as such.

## Method

- Build: `npx vite build` of `codex/harmoglyph-review-combined`, served statically on `localhost:3101`. Before and
  after runs used the same build pipeline and the same score (Leap Dialogue copy, plus `hg-long.mid`, 384 beats).
- Task (scripted with Playwright, installed Chrome): gallery → Pieces → invalid imports → long MIDI import → try a
  piece (copy of Leap Dialogue) → play → add a note → switch all five modes and the wheel variant → click empty art,
  click the brightest mark, select with keyboard → play passage → save editable original → export SVG / PNG / GLB →
  back to Pieces (reopen list). Desktop 1440×900 and phone 390×844 (touch, mobile).
- Feedback time = input event to first DOM mutation plus one animation frame, measured in the page.
- Evidence: `docs/evidence/ux/before/` and `docs/evidence/ux/after/` (numbered step screenshots per viewport and
  `ux-run.json`). Script: `docs/evidence/ux/ux-run.mjs`. Cross-browser regression: `docs/evidence/review/browser-check.json`.

## Highest-friction findings fixed first

1. **Clicking the 2D art selected nothing (all interactive 2D art, every math mode).** A base rule
   `.hg-artwork[role="img"] { pointer-events: none; }` (from `2c5db25`) swallowed clicks on the art that can be
   inspected. Before: click feedback `null` (no DOM change), passage panel unchanged. After: hit 14.7 ms desktop /
   12.2 ms phone, passage "D5 + G3 · Beats 7 to 8" with "Play passage".
2. **Empty clicks gave no feedback.** Now the inspector opens with "No sounded note under that point yet…" (13.2 ms).
3. **Save and exports gave no in-page confirmation, and sat in a collapsed panel.** Now the "Keep or export" panel is
   open by default and a polite status says "Saved leap-dialogue-original.json. Open it again from Pieces → Import…"
   (save feedback before: `null`; after: 33.8 ms). PNG shows "Rendering the print PNG…" then "Downloaded … (300 dpi)".
4. **A MIDI file named `.json` failed as "This is not valid JSON."** Import now routes by content (MIDI `MThd` magic,
   JSON `{`) before the file name; each parser keeps its own size limit and strict validation.

## One row per law

| # | Law | Screen | Observation (before) | Severity | Fix or justified no change | Retest evidence (after) |
|---|-----|--------|----------------------|----------|-----------------------------|-------------------------|
| 1 | Aesthetic-usability | Gallery, editor | Strong art made the broken art-click easy to miss: the page looked finished while selection did nothing. | High | Fixed the click (finding 1); art direction untouched. Removed a polygonal contour facet at the hottest peak. | `after/desktop-08-region-selected.png`; `review/polish/hero-desktop.png` |
| 2 | Doherty threshold (400 ms) | All | Mode switch 45–49 ms, add note 39 ms, import 7–24 ms, Play 222 ms desktop (audio start). Art click, save and exports had no feedback at all. | High | Feedback added for art click, empty click, save, export; PNG gets a progress line. No cancel added: the longest measured job is the PNG at 204–229 ms. | after: every measured step ≤ 236 ms (`ux-run.json` → `feedbackMs`) |
| 3 | Fitts | Phone | Chips 37 px, icon buttons 40 px, number inputs 37 px, back link 68×20, piece rows ~43.8 px; all under the 44 px touch target used here. | Medium | `@media (pointer: coarse)` raises chips, icons, back link, inputs, selects, import and piece rows to 44 px. Desktop sizes unchanged (≥ 24 px WCAG 2.5.8). | phone `belowMinTarget` 24 → 1 (`Harmoglyph` wordmark 98×24 left: it meets 24 px and duplicates Pieces/Gallery) |
| 4 | Goal-gradient | Editor | Song position bar and "0:06 / 0:06" show progress; the final step (keep/export) was hidden in a closed panel. | Medium | Export panel open by default, with confirmation (finding 3). | `after/desktop-09-saved.png` |
| 5 | Hick | Editor | 59 controls on the editor screen. They are split into the score column and disclosures. | Low | No change: grouping already chunks the decisions; adding a mode wizard would expand scope. | `metrics.editor.controls` = 59 before and after |
| 6 | Jakob | All | Native `select`, `details`, modal `dialog` (Escape closes), download buttons, standard play/pause. | Info | No change. | Pieces dialog closes on Escape (script uses it) |
| 7 | Miller (chunking) | Editor | Notes shown as a paged grid per voice, "Beat N" sub-labels at 10.9 px. | Low | Chunking kept; sub-labels raised to 12 px (.75rem). | `textBelow12px` 9 entries → 0 |
| 8 | Common region | Editor | "Find the music", "Keep or export", "Song length and tempo" each sit in a bordered panel. | Info | No change. | `after/desktop-09-saved.png` |
| 9 | Proximity | Editor | "Variant" and "Field view" selects share the row with the mode chips on desktop and read as one group with them. | Low | No change: they modify the selected mode, so the grouping is correct. | `after/desktop-07-mode-calculus-wheel.png` |
| 10 | Prägnanz | Art | The innermost contour at a peak rendered as a small hexagon. | Low | Contour levels shorter than 0.5 field units are skipped; the gradient carries the peak. | `review/polish/hero-desktop.png` (the faceted capture was overwritten; fix checked visually before and after) |
| 11 | Similarity | Editor | Mode chips (toggle, `aria-pressed`, gold border) and action chips (Save/Export) share one chip shape. | Low | No change: the pressed state separates them; restyling actions is a redesign. | screenshots |
| 12 | Uniform connectedness | Editor, art | Voice chips carry the same colour dot as their marks in the art. | Info | No change. | `after/desktop-04-editor.png` |
| 13 | Peak-end | Playback end, save | The art completes at the end of playback (peak); the end of the task (save) had no acknowledgement. | Medium | Save/export confirmation (finding 3). | `after/*-09-saved.png` |
| 14 | Serial position | Gallery, editor | Play is first after the art; export was last and collapsed. | Medium | Export panel open (finding 3). | as above |
| 15 | Von Restorff | Gallery, editor | One filled gold primary per screen ("Continue composing" / "Add note"). | Info | No change. | screenshots |
| 16 | Zeigarnik | Pieces | The active draft is labelled "Continue"; drafts are saved in the browser. | Info | No change. | `after/*-10-pieces-after-save.png` (`reopenCandidates`) |
| 17 | Occam | Editor | Two variants per math family add a "Variant" select. | Low | Justified: Dev asked to keep both implementations; one select is the smallest surface. | — |
| 18 | Pareto | Gallery | Play, mode chips and "Continue composing" are the first controls under the art. | Info | No change. | `after/desktop-00-gallery.png` |
| 19 | Parkinson | Playback, import | No timers or countdowns; long work is time-boxed by the job itself (PNG ≈ 0.2 s, import ≤ 24 ms). | Info | No change; no pressure added. | `ux-run.json` |
| 20 | Postel | Pieces import | Garbage `.mid` → "Not a Standard MIDI file."; `.txt` → format list; MIDI bytes named `.json` rejected as JSON. | Medium | Content-based routing (finding 4); clearer JSON message. Limits and parsers unchanged. | MIDI-bytes `.json` opens the editor; garbage/empty/txt still rejected with messages |
| 21 | Tesler | Export | 2D export is disabled mid-playback with the hint "Finish playback or seek to the end…". | Low | Pending: auto-rendering the finished art for export would remove this step, but it changes export behaviour; left for Dev. | `before`/`after` text |

## Keyboard, focus and reduced motion

- Tab order reaches every control; 44 tab stops on the gallery and 70 in the editor show a visible focus indicator
  (outline, or the dashed stroke on art marks). The art is one Tab after "Gallery" and shows a gold ring
  (`after/desktop-keyboard-art-focus.png`); ArrowRight selects the first sounded note (6.5 ms).
- Pointer clicks on the art used to draw the browser's default `:focus` ring (white box on phone); now only
  `:focus-visible` shows a ring.
- Desktop editor now opens scrolled to the top (title visible: before `false`, after `true`). On phone the editor
  is scrolled into view on purpose, so the title sits above.
- Reduced motion: no running CSS animations on the gallery; filament sculpture drift 0° with `reduce` (6.19° without);
  3D surfaces show 0° idle drift in Chrome, WebKit and Firefox (Playwright builds).

## Measured versus pending

- Measured: feedback times, target sizes, text sizes, focus visibility, import messages, export timings, reduced
  motion, cross-browser frame times (Chrome 16.7 ms median, WebKit 17 ms, Firefox 8.3 ms at 120 Hz; 0 frames > 50 ms).
- Not measured: audio by ear; real Safari and real Firefox (Playwright WebKit/Firefox builds only); screen readers;
  colour contrast (not computed); import of a 5 MiB file; usability with real new users. Smooth frame times are not
  aesthetic approval; Dev's visual sign-off is still needed.
