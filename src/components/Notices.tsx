import { useEffect } from 'react';
import { AlertOctagon, Construction, TriangleAlert, X } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { useStore } from '../lib/store';
import type { ReportAlert } from '../lib/alerts';
import { showHazard } from '../lib/mapActions';
import { hazardDefinition } from '../lib/reference';

// Three on a desk, one on a phone, where three would bury the map.
const shownAtOnce = () => window.innerWidth <= 680 ? 1 : 3;

// A report from another station that needs eyes now. It stays until someone opens or dismisses it, because a
// message that fades by itself is a message nobody at the desk saw (C4). Routine reports never appear here (C2).
export function ReportAlerts({ alerts, onDismiss }: { alerts: ReportAlert[]; onDismiss: (ids: string[]) => void }) {
  const shown = shownAtOnce(), extra = alerts.length - shown;
  return (
    <div role="alert" className="report-alerts">
      {alerts.slice(0, shown).map(({ hazard, reason }) => {
        const road = hazard.type === 'road', critical = hazard.severity === 'Critical';
        const Icon = road ? Construction : critical ? AlertOctagon : TriangleAlert;
        const added = new Date(hazard.dateAdded);
        return (
          <div key={hazard.id} className="report-alert" data-tone={critical || road ? 'alert' : 'warn'}>
            <span className="report-alert-icon"><Icon size={20} aria-hidden="true" /></span>
            <button type="button" className="report-alert-body" onClick={() => { showHazard(hazard); onDismiss([hazard.id]); }}>
              <strong>{road ? 'Road closed' : reason === 'raised' ? `Raised to ${hazard.severity.toLowerCase()}` : `New ${hazard.severity.toLowerCase()} report`}: {hazard.title || hazardDefinition(hazard.type)?.label}</strong>
              <span>{[hazard.barangay, hazard.municipality].filter(Boolean).join(', ')}{!Number.isNaN(added.getTime()) && ` · reported ${formatDistanceToNowStrict(added, { addSuffix: true })}`}</span>
              <span className="report-alert-link">Show on map</span>
            </button>
            <button type="button" className="sync-error-close" aria-label={`Dismiss alert: ${hazard.title || hazard.type}`} onClick={() => onDismiss([hazard.id])}><X size={16} aria-hidden="true" /></button>
          </div>
        );
      })}
      {extra > 0 && <button type="button" className="report-alert-more" onClick={() => onDismiss(alerts.map(alert => alert.hazard.id))}>{extra} more · dismiss all</button>}
    </div>
  );
}

export function ToastView() {
  const toast = useStore(state => state.toast);
  const clearToast = useStore(state => state.clearToast);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(clearToast, toast.action ? 12_000 : 5_000);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);
  return (
    <div role="status" aria-live="polite" className="toast-slot">
      {toast && <div key={toast.id} className="toast">{toast.text}{toast.action && <button type="button" onClick={() => { clearToast(); toast.action!.run(); }}>{toast.action.label}</button>}</div>}
    </div>
  );
}
