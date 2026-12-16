import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useStore } from '../lib/store';

// Phase 5 (C14): before a team goes into the field, say plainly what this device can show without a connection.
// The province basemap cannot be downloaded in bulk (OSM tile policy, decision D5 open), so the honest answer for
// map tiles is "the areas you have already viewed here".

type Readiness = { app: boolean; tiles: number; usedMb: number | null };

async function check(): Promise<Readiness> {
  const app = typeof caches !== 'undefined' && Boolean(navigator.serviceWorker?.controller) && Boolean(await caches.match('/').catch(() => undefined));
  const tiles = typeof caches !== 'undefined' && (await caches.keys().catch(() => [] as string[])).includes('cnpdrrmo-tiles-v1')
    ? (await (await caches.open('cnpdrrmo-tiles-v1')).keys()).length : 0;
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return { app, tiles, usedMb: estimate?.usage != null ? Math.round(estimate.usage / 1e6) : null };
}

function Item({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  const Icon = ok ? CheckCircle2 : CircleAlert;
  return <li className="readiness-item" data-ok={ok}><Icon size={16} aria-hidden="true" /><span><strong>{title}</strong><small>{detail}</small></span></li>;
}

export function OfflineReadiness() {
  const hazards = useStore(state => state.hazards.length);
  const centers = useStore(state => state.evacuationCenters.length);
  const lastFetch = useStore(state => state.lastServerFetchAt);
  const [state, setState] = useState<Readiness | null>(null);
  useEffect(() => { let live = true; check().then(result => { if (live) setState(result); }); return () => { live = false; }; }, [hazards, centers, lastFetch]);
  if (!state) return null;
  const ready = state.app && Boolean(lastFetch);
  return (
    <details className="readiness" open={!ready}>
      <summary>{ready ? 'Ready to use offline' : 'Not ready to use offline'}</summary>
      <ul>
        <Item ok={state.app} title={state.app ? 'App saved on this device' : 'App not saved yet'} detail={state.app ? 'Opens without a connection' : 'Reload once while online to save it'} />
        <Item ok={Boolean(lastFetch)} title={`${hazards.toLocaleString()} reports, ${centers.toLocaleString()} evacuation centers saved`} detail={lastFetch ? `As of ${format(lastFetch, 'd MMM HH:mm')}` : 'Not updated from the server on this device yet'} />
        <Item ok={state.tiles > 0} title={`${state.tiles.toLocaleString()} map tiles saved`} detail="Only areas viewed here while online. Zoom through the places you will need before you go." />
      </ul>
      {state.usedMb != null && <p className="readiness-note">Using about {state.usedMb.toLocaleString()} MB on this device.</p>}
    </details>
  );
}
