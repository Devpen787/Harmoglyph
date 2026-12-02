# Harmoglyph unified mathematical studio

This is the existing gallery/composer with one canonical score and one Web Audio timeline. It supersedes the four-mode Express checkpoint without replacing the gallery or removing legacy score files.

## Use it

- Choose **Pieces → Import MIDI, MusicXML or JSON**. Standard MIDI formats 0 and 1 and partwise MusicXML, including compressed MXL, are supported within the app’s file and score limits. Timing, note overlaps, instrument separation, tempo changes and trailing rests are retained. The browser synthesizer uses approximate voices, not the original sampled instruments. Import notes disclose unsupported performance markings and format limitations; invalid files do not replace the current piece.
- Play the score and switch between **Graphical Calculus**, **Curves**, **Dynamics**, and **Structures** without restarting. Set **Frame**, **Palette**, **Material** and **Layout**. Graphical Calculus provides gradient, contours, flow and a rotatable field-derived relief. The legacy Filament study and its sculpture remain available for short scores.
- Select a drawn note, a sculpture anchor, or a measure position through **Find the music in the artwork**. The inspector identifies the sounding voices and a bounded playback interval. A real rest is not mapped to an invented note.
- Use **Keep or export this artwork** for a round-trippable score plus appearance, an SVG, a 300-DPI PNG (default 3,600px long edge), or a static GLB. Originals can preserve every selected source range, the camera and style parameters. Identical source timing and resolved IDs are the replay contract, not identical pixels across devices.

## Evidence for this build

- TypeScript validation, Vite build, and 103 engine tests. Included fixtures are synthetic MIDI, MusicXML and MXL, with a verified 211.2-second score and exact tempo/trailing-rest controls.
- Browser: imported the long MIDI into the real editor, switched all four families while its audio clock advanced, then sought near the end and observed natural completion. Verified all three Leap Dialogue 2D anchor pairs and matching keyboard selection of the beat-three sculpture anchor. Device GPU rendering of the legacy WebGL sculpture is not verified.
- Browser: field relief triangulation rendered without WebGL and rotated with keyboard controls. Used a portrait Glacier setting, downloaded all four export formats, verified actual SVG, 2,400 × 3,600 PNG at 300 DPI, GLB geometry/camera, and reopened the saved browser piece with its frame, palette, position and camera unchanged. Independently parsed and serialized the exported Original without losing its 211.2-second score.
- Browser: gallery and editor fit a 390-pixel viewport; round artwork remained bounded. Verified Chromium only. Do not claim Safari/Firefox, physical device audio, or real-device legacy WebGL validation. This was not an uninterrupted 211.2-second browser playback run.
- Independent model validation: Three GLTFLoader parsed both mesh paths; Khronos glTF Validator found zero errors or warnings on the sample Filament and field-relief GLBs.

## Release boundaries

Keep the four families and their concrete variants separate from the experimental menu of additional algorithms. Single-site private verification is not a public release. Reconcile newer Mac-only Kiro work if available before merging. The earlier Kiro work is evidenced separately in PR #5; do not attribute the later studio integration to Kiro. No Devpost edit, eligibility attestation, submission, YouTube upload, or public publisher change is authorized by this record.
