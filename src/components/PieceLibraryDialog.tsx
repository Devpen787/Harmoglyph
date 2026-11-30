import { useRef, useState } from 'react';
import { ArrowUpRight, Download, Plus, X } from 'lucide-react';
import { EXHIBIT_PIECES, parseScore, type SavedPiece } from '../engine/pieceLibrary';
import type { MusicalComposition } from '../engine/composition';

interface Props {
  pieces: SavedPiece[];
  activeKey: string | null;
  onClose: () => void;
  onBrowse: (score: MusicalComposition) => void;
  onOpen: (entry: SavedPiece) => void;
  onCreate: (score?: MusicalComposition) => void;
}

export function PieceLibraryDialog({ pieces, activeKey, onClose, onBrowse, onOpen, onCreate }: Props) {
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const readScore = async (file: File) => {
    setError('');
    try {
      if (file.size > 500_000) throw new Error('File is too large');
      const score = parseScore(JSON.parse(await file.text()));
      if (!score) throw new Error('Invalid score');
      onCreate(score);
    } catch {
      setError('Could not open that score. Choose a Harmoglyph score JSON file under 500 KB.');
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
      <button type="button" className="hg-import" onClick={() => fileInput.current?.click()}><Download size={15} /> Import score JSON</button>
      <input type="file" ref={fileInput} accept="application/json,.json" hidden onChange={(event) => {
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
