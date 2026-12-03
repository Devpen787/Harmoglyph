import { useRef } from 'react';
import { Menu, Play, Square } from 'lucide-react';
import type { AppView } from '../types/chimera';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  isPlaying: boolean;
  bpm?: number;
  onTogglePlay: () => void;
}

export function TopBar({ activeView, onSelectView, isPlaying, bpm = 116, onTogglePlay }: TopBarProps) {
  const tools = useRef<HTMLDetailsElement>(null);
  const isInstrument = activeView === 'stage' || activeView === 'studio';
  const closeTools = () => { if (tools.current) tools.current.open = false; };
  const selectView = (view: AppView) => {
    closeTools();
    onSelectView(view);
  };
  const menuItem = 'block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[#35271f] focus-visible:bg-[#35271f]';

  return (
    <header className="relative z-30 flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-[#39302a] bg-[#100e0d] px-4 text-[#f4ebe0] sm:px-7">
      {activeView === 'compose' ? <span className="font-display text-base font-semibold tracking-tight">Harmoglyph</span> :
        <button className="cursor-pointer font-display text-base font-semibold tracking-tight hover:text-[#edc48a]" type="button" onClick={() => selectView('compose')}>Harmoglyph</button>}
      <div className="flex items-center gap-3">
        {isInstrument && <button type="button" onClick={onTogglePlay} className="flex cursor-pointer items-center gap-2 rounded-full bg-[#edc48a] px-3 py-2 text-xs font-semibold text-[#271b13]">
          {isPlaying ? <Square size={14} /> : <Play size={14} />}{isPlaying ? 'Stop' : 'Play'} · {bpm} BPM
        </button>}
        <details ref={tools} className="relative" onKeyDown={(event) => { if (event.key === 'Escape') { closeTools(); tools.current?.querySelector('summary')?.focus(); } }}>
          <summary className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full px-3 text-sm text-[#d7c5b5] hover:bg-[#271e19] [&::-webkit-details-marker]:hidden"><Menu size={16} /> Tools</summary>
          <nav aria-label="Tools" className="absolute right-0 top-full mt-2 w-48 rounded-xl border border-[#49392d] bg-[#211a16] p-1.5 shadow-xl">
            <button className={menuItem} type="button" onClick={() => selectView('stage')}>Formula instrument</button>
            <button className={menuItem} type="button" onClick={() => selectView('kiroween')}>Kiroween submission</button>
          </nav>
        </details>
      </div>
    </header>
  );
}
