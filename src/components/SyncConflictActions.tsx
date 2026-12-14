import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';

interface SyncConflictActionsProps {
  /** Drops the local edit and keeps what the server has. */
  onKeepServer: () => Promise<unknown>;
  /** Sends the local edit over the server version; needs editing unlocked. */
  onApplyLocal: () => Promise<unknown>;
  canApplyLocal: boolean;
}

/** The "Keep server / Apply local" choice shown on a record whose offline edit clashed with a newer server version. */
export function SyncConflictActions({ onKeepServer, onApplyLocal, canApplyLocal }: SyncConflictActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-sm bg-error-container p-3 text-[11px] mb-3">
      <p className="font-bold uppercase mb-2">
        <AlertTriangle size={11} className="inline mr-1" aria-hidden="true" />
        Sync conflict — server version shown
      </p>
      <div className="flex gap-2">
        <button
          disabled={busy}
          className="flex-1 min-h-11 bg-surface-container-lowest rounded p-2 font-bold disabled:opacity-40"
          onClick={() => run(onKeepServer, 'Could not keep the server version. Try again.')}
        >
          Keep server
        </button>
        <button
          disabled={busy || !canApplyLocal}
          className="flex-1 min-h-11 bg-primary text-on-primary rounded p-2 font-bold disabled:opacity-40"
          onClick={() => run(onApplyLocal, 'Could not apply your local version. Check the connection and try again.')}
        >
          Apply local
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold">
          {error}
        </p>
      )}
    </div>
  );
}
