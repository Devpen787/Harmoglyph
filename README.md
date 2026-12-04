# Harmoglyph

Harmoglyph turns a musical score into artwork. The same notes, tempo map and audio clock drive the sound you hear
and five ways of drawing it: Filament, Graphical Calculus, Curves, Dynamics and Structures. Each drawing can be
viewed in 2D or 3D, clicked to find and replay the notes behind a mark, and exported as SVG, print PNG or GLB.

Kiroween 2026 entry, **Frankenstein** category: a score editor, a Web Audio synthesiser, a 2D vector renderer and a
three.js 3D view share one data model.

License: [MIT](./LICENSE).

## Try it locally

Requirements: Node.js 22 or newer (tested on Node 24.1.0, npm 11.3.0). No account or API key is needed for the
composition studio.

```bash
git clone https://github.com/Devpen787/Harmoglyph.git
cd Harmoglyph
npm ci            # uses package-lock.json
npm run lint      # tsc --noEmit
npm test          # node:test suites in src/engine/*.test.ts
npm run build     # Vite production bundle in dist/
npx vite preview  # static demo, prints a local URL (default http://localhost:4173)
```

`npm run dev` starts the Express server with Vite middleware on <http://localhost:3000>. The composition studio
does not need the server; the static preview above is enough. Note: the server listens on all network interfaces
and its `/api/kiroween/*` helper routes (for example `git-setup` and `run-hook`) run local git and npm commands
without authentication. Run it only on a trusted network.

### Walkthrough (about 3 minutes)

1. **Gallery.** The page opens on *Leap Dialogue*, a built-in two-voice piece. Press **Play with sound**: the
   artwork builds up from the notes as they sound.
2. **Switch the math language.** Choose Graphical Calculus, Curves, Dynamics or Structures. Under **Variant**,
   "Score map (time × pitch)" lays notes out by time, "Pitch wheel" by pitch class. **3D surface** opens the same
   art in 3D. Drag to rotate; the camera is saved with the piece.
3. **Find the music in the art.** Click a bright mark (or focus the art and press ←/→). The inspector names the
   notes and beats behind it; **Play passage** plays only that region.
4. **Edit.** **Continue composing** opens the score: add notes, change pitch, length and onset, add voices,
   change the tempo or add tempo changes, or **Extend into a full song** (up to 1536 beats).
5. **Import.** **Pieces → Import MIDI, MusicXML or JSON** opens a `.mid`, `.musicxml`/`.xml`/`.mxl` file, or a
   saved Harmoglyph original. A sample long MIDI file (384 beats, two tempos) can be written with
   `node --import tsx scripts/write-long-midi.ts hg-long.mid`.
6. **Keep it.** **Save editable original** downloads a JSON file that reopens with all edits, the chosen mode,
   variant and camera. **Export SVG / print PNG (300 dpi) / 3D GLB** download the artwork. Drafts are also kept in
   the browser's local storage.

## How it works

| Area | Files |
|------|-------|
| Score model, presets, limits | `src/engine/composition.ts`, `src/engine/pieceLibrary.ts` |
| Tempo map and audio clock | `src/engine/scoreTiming.ts`, `src/engine/compositionTimeline.ts` |
| MIDI / MusicXML import | `src/engine/scoreImport.ts` |
| Selecting a passage from the art | `src/engine/scorePassage.ts`, `src/components/PassageInspector.tsx` |
| Graphical Calculus field (causal, bounded) | `src/engine/graphicalCalculus.ts` |
| Curves, Dynamics, Structures | `src/engine/mathScenes.ts` |
| Filament artwork and sculpture | `src/engine/compositionMotion.ts`, `src/engine/scoreSculpture.ts`, `src/components/ScoreSculptureView.tsx` |
| 2D art views | `src/components/ScoreFieldArtwork.tsx`, `ScoreOrnamentArtwork.tsx`, `WheelArtwork.tsx`, `CalculusArtwork.tsx` |
| 3D views (three.js) | `src/components/CalculusArtwork.tsx`, `MathSceneViews.tsx`, `ScoreFieldRelief.tsx` |
| Exports and editable originals | `src/engine/studioExports.ts`, `src/engine/wheelExports.ts`, `src/engine/studioOriginals.ts` |
| Main screen | `src/components/CompositionJourneyView.tsx` (+ `.css`) |
| Audio | `src/engine/audioSynth.ts` (Web Audio) |
| Server (optional) | `server.ts` |

Every view reads the same score and the same playback position, so a note has one ID, one start time and one
place in every drawing. Engines in `src/engine/` have no React or DOM dependencies and are covered by `npm test`.

## How Kiro was used

The `.kiro/` directory is committed at the repository root.

- **Specs** (`.kiro/specs/`): `harmoglyph-clock` (audio-clock scheduling), `harmoglyph-motion` (score-driven
  motion, the math languages W3-A to W3-C, and the review wave), and `harmoglyph` (the original instrument). Each
  has requirements, a design and a task list with the evidence recorded against each task.
- **Steering** (`.kiro/steering/`): product, structure and tech-stack rules, plus file-matched audio-safety and
  math contracts, and a manual submission guide.
- **Hooks** (`.kiro/hooks/`): an engine-save verification hook (typecheck, tests, seeded property checks), a
  symmetry check and a submission audit. The hook files say where their execution in Kiro still needs
  independent verification.
- **Agents, powers, MCP** (`.kiro/agents/`, `.kiro/powers/`, `.kiro/settings/mcp.json`): a five-agent crew
  definition, two powers, and MCP bindings to the local server's `/api/kiroween/*` routes.
- **Evidence** (`docs/evidence/`): screenshots, timing logs and browser-check JSON recorded while working
  through the task lists.

Honest scope: the math languages, the long-score work and the review/UX pass were built in Kiro sessions
following `.kiro/specs/harmoglyph-motion/tasks.md`. Some earlier branches (prefix `codex/`) were written with
another coding agent, and one change set (the Unified Studio tempo-map/import/export work, commit `2ddf01d`) was
was brought in as a patch from a parallel work session. Commit history shows which work landed where.

## Pre-existing work and credits

- The first commits (2026-11-17, "Initial commit" and "initialize ChimeraForge scaffold") come from a Google AI
  Studio app scaffold (`metadata.json`, `.env.example`). The first commit is dated 2026-11-17, after the start
  of the submission period; anything in that scaffold that predates it is not recorded in the repository.
- Dependencies (direct): React, React DOM, Vite, @vitejs/plugin-react, Tailwind CSS, Express, three.js, D3,
  motion, recharts, dotenv, tsx (MIT / ISC / BSD-2-Clause); @google/genai and TypeScript (Apache-2.0); lucide-react
  icons (ISC). See each package's licence in `node_modules` after install.
- Fonts: Bricolage Grotesque, Instrument Serif and JetBrains Mono, loaded from Google Fonts (SIL Open Font
  License). Without a network connection the browser's fallback fonts are used.
- Built-in pieces (Leap Dialogue, Tidal Study, Aureole, Glass Garden, Ascending Light, Pulse Study, First Mark)
  are short melodies defined in `src/engine/composition.ts` and `src/engine/pieceLibrary.ts` for this project.
- Legacy preset artwork is generated from original inline SVG geometry. Unverified scaffold images are not included in the current source or build. Earlier public Git revisions still exist; they are not release assets.

## Limitations

- The default screen is the composition studio. The older spreadsheet-formula instrument (`StudioView`,
  `OpeningStageView`, `VerifyView`, `KiroweenKitView`) is still in the code but is not reachable from that screen.
- The optional AI routes (`/api/formula/compose`, `/api/sheet-music/transcribe`, `/api/submission/pack`) need a
  `GEMINI_API_KEY` in `.env` and the Express server. The composition studio never calls them.
- Imports: MIDI files up to 5 MiB and saved originals up to 2 MB; scores are capped at 1536 beats
  (`MAX_FULL_SCORE_BEATS`) and the note and track limits in `src/engine/composition.ts`.
- 2D SVG/PNG export is available once playback has finished or the position is moved to the end.
- Very dense scores (thousands of notes) saturate the brightest regions of the Graphical Calculus field.
  Structures draws sparse figures on short pieces.
- Browser checks were run in Chrome and in Playwright's WebKit and Firefox builds, not in Safari or Firefox
  releases. Audio has not been checked by ear in this repository's evidence. Frame-time measurements show
  smoothness, not visual quality.

## Tests and evidence

- `npm test`: engine unit and property tests (score model, timeline, calculus field, math scenes, long-form
  scores, exports, originals).
- `docs/UX_LAWS_AUDIT.md`: a 21-law UX audit with before/after screenshots in `docs/evidence/ux/`.
- `docs/evidence/review/`: cross-browser frame times, mobile checks, same-score comparison sheets and hero stills.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).
