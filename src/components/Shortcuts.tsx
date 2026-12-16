import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../lib/store';
import { alarmQueue, showOnMap } from './Alerts';

// Phase 7 (G12, G14): Monitor keyboard shortcuts, and a wall-display mode for the operations room screen.

export const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: '/', action: 'Search places, reports and centers' },
  { keys: 'N', action: 'Show the next new severe or critical report' },
  { keys: 'A', action: 'Open or close analytics' },
  { keys: 'L', action: 'Open or close the map layers panel' },
  { keys: 'W', action: 'Wall display on or off' },
  { keys: '?', action: 'Show these shortcuts' },
  { keys: 'Esc', action: 'Close the open card or panel' },
];

const WALL_KEY = 'wallDisplay';
export const initialWallMode = () => {
  try { return new URLSearchParams(location.search).get('wall') === '1' || localStorage.getItem(WALL_KEY) === '1'; } catch { return false; }
};
export function setWallMode(on: boolean) {
  try { on ? localStorage.setItem(WALL_KEY, '1') : localStorage.removeItem(WALL_KEY); } catch { /* private mode */ }
  useStore.setState({ wallMode: on });
}

const typing = (target: EventTarget | null) => target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"] form'));

export function useMonitorShortcuts({ enabled, toggleSidebar, openHelp }: { enabled: boolean; toggleSidebar: () => void; openHelp: () => void }) {
  const [next, setNext] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      const s = useStore.getState();
      const key = event.key.toLowerCase();
      if (key === 'n') {
        const queue = alarmQueue(s.hazards);
        if (queue.length) { showOnMap(queue[next % queue.length]); setNext(i => i + 1); }
      } else if (key === 'a') s.setAnalyticsOpen(!s.isAnalyticsOpen);
      else if (key === 'l') toggleSidebar();
      else if (key === 'w') setWallMode(!s.wallMode);
      else if (event.key === '?') openHelp();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, next, toggleSidebar, openHelp]);
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const wall = useStore(state => state.wallMode);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop-in fixed inset-0 z-[1000] flex items-center justify-center bg-on-surface/20 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="shortcuts-heading" className="sheet-in w-full max-w-md rounded-2xl p-6 bg-surface-container-lowest shadow-ambient space-y-4" onClick={event => event.stopPropagation()}>
        <div className="flex justify-between items-center"><h2 id="shortcuts-heading" className="text-xl font-bold">Keyboard shortcuts</h2><button aria-label="Close shortcuts" className="min-w-11 min-h-11 grid place-items-center" onClick={onClose} autoFocus><X /></button></div>
        <dl className="shortcut-list">{SHORTCUTS.map(item => <div key={item.keys}><dt><kbd>{item.keys}</kbd></dt><dd>{item.action}</dd></div>)}</dl>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={wall} onChange={event => setWallMode(event.target.checked)} />Wall display: larger summary, no editing controls, for the operations room screen. Open with <code>?wall=1</code> to start in it.</label>
      </div>
    </div>
  );
}
