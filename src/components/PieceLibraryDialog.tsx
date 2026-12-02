import { useRef, useState } from 'react';
import { ArrowUpRight, Download, Plus, X } from 'lucide-react';
import { EXHIBIT_PIECES, studioState, type SavedPiece, type SavedStudio } from '../engine/pieceLibrary';
import type { MusicalComposition } from '../engine/composition';
import { importScore } from '../engine/scoreImport';
import { parseStudioOriginal } from '../engine/studioOriginals';

interface Props {
  pieces: SavedPiece[];
  activeKey: string | null;
  onClose: () => void;
  onBrowse: (score: MusicalComposition) => void;
  onOpen: (entry: SavedPiece) => void;
  onCreate: (score?: MusicalComposition, studio?: SavedStudio, warnings?: string[]) => void;
}

export function PieceLibraryDialog({ pieces, activeKey, onClose, onBrowse, onOpen, onCreate }: Props) {
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const readScore = async (file: File) => {
    setError('');
    try {
      // Route by content first, then by name: a MIDI file saved with a .json name still opens as MIDI.
      // Every path keeps its own size limit and strict parser; nothing here loosens validation.
      const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
      const isMidi = head[0] === 77 && head[1] === 84 && head[2] === 104 && head[3] === 100;
      const firstChar = new TextDecoder().decode(head).trimStart()[0];
      if (!isMidi && (firstChar === '{' || /\.json$/i.test(file.name) || file.type === 'application/json')) {
        if (file.size > 2_000_000) throw new Error('Choose a Harmoglyph original under 2 MB.');
        const original = parseStudioOriginal(await file.text());
        onCreate(original.score, studioState(original));
      } else {
        const imported = await importScore(file);
        onCreate(imported.score, undefined, imported.warnings);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open that file.');
    }
  };

  return <dialog className="hg-library" aria-labelledby="hg-library-title" ref={(dialog) => {
    if (dialog && !dialog.open) dialog.showModal();
  }} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="hg-library-header">
      <h2 id="hg-library-title">Pieces</h2>
      <button type="button" className="hg-icon" aria-label="Close pieces" onClick={onClose}><X size={18} /></button>
    </div>
    <section className="hg-library-section" aria-label="Your pieces">
      <div className="hg-library-section-heading"><h3>Your pieces</h3><button type="button" className="hg-button hg-button--primary" onClick={() => onCreate()}><Plus size={16} /> New piece</button></div>
      {pieces.length ? <ul className="hg-piece-list">{pieces.map((entry) => <li key={entry.key}>
        <button type="button" className="hg-piece-row" onClick={() => onOpen(entry)}>
          <span>{entry.score.title}</span><span>{entry.key === activeKey ? 'Continue' : 'Open'} <ArrowUpRight size={14} /></span>
        </button>
      </li>)}</ul> : <p className="hg-library-hint">Pieces are saved in this browser.</p>}
      <button type="button" className="hg-import" onClick={() => fileInput.current?.click()}><Download size={15} /> Import MIDI, MusicXML or JSON</button>
      <input type="file" ref={fileInput} aria-label="Choose score or original file" accept=".mid,.midi,.musicxml,.mxl,.xml,.json,audio/midi,application/xml,application/json" hidden onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void readScore(file);
      }} />
      {error && <p role="alert" className="hg-status">{error}</p>}
    </section>
    <section className="hg-library-section" aria-label="Example pieces">
      <h3>Examples</h3>
      <ul className="hg-piece-list">{EXHIBIT_PIECES.map(({ score }) => <li className="hg-example-row" key={score.id}>
        <button type="button" className="hg-piece-row" onClick={() => onBrowse(score)} aria-label={`View ${score.title}`}><span>{score.title}</span><span>View <ArrowUpRight size={14} /></span></button>
        <button type="button" className="hg-chip" onClick={() => onCreate(score)} aria-label={`Make a copy of ${score.title}`}>Make a copy</button>
      </li>)}</ul>
    </section>
  </dialog>;
}
