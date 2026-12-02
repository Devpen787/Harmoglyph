import { Play } from 'lucide-react';
import type { ScorePassage } from '../engine/scorePassage';
import './PassageInspector.css';

const beatLabel = (beat: number) => Number((beat + 1).toFixed(2)).toLocaleString('en');

interface Props {
  passage: ScorePassage | null;
  onPlay: (passage: ScorePassage) => void;
  /** An artwork-specific description of what determined the selected mark. */
  mapping?: string;
  playing?: boolean;
  onStop?: () => void;
}

export function PassageInspector({ passage, onPlay, mapping, playing = false, onStop }: Props) {
  return (
    <section className="hg-passage" aria-label="Artwork passage">
      {passage ? <>
        <div className="hg-passage-details" aria-live="polite">
          <strong>{passage.notes.map((note) => note.pitch).join(' + ')}</strong>
          {' · '}Beats {beatLabel(passage.startBeat)} to {beatLabel(passage.endBeat)}
          <span className="hg-passage-source">{passage.notes.map((note) => `${note.trackLabel} ${note.pitch}`).join(' · ')}</span>
          {mapping && <span className="hg-passage-source">{mapping}</span>}
        </div>
        <button type="button" className="hg-button hg-passage-play"
          onClick={() => playing && onStop ? onStop() : onPlay(passage)}>
          <Play size={15} aria-hidden="true" /> {playing && onStop ? 'Stop passage' : 'Play passage'}
        </button>
      </> : <p>Choose a mark in the artwork to see its notes and play that passage.</p>}
    </section>
  );
}
