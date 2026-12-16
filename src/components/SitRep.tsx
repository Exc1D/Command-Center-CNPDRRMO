import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { FileText, Pencil } from 'lucide-react';
import { useStore } from '../lib/store';
import { DisplacedAPI, SitrepAPI, type SitrepRecord } from '../lib/api';
import type { DisplacedCount, EvacuationCenter, Hazard } from '../lib/db';
import { alertLevel, canonicalLocation, hazardDefinition, INCIDENT_STATUS, isIncident, isOpen, lifelineLabel, municipalities, SEVERITY_STYLE, type IncidentStatus } from '../lib/reference';
import { LocationFields } from './ReferenceControls';

// Phase 4 of the adoption plan (G5, G6, C13): people outside centers, and a numbered situation report
// shaped like the NDRRMC SitRep and DSWD DROMIC tables. Decision D4 is still open (the office's own template),
// so the report uses the national section order and leaves the sections this app does not record as labelled blanks.

const same = (a = '', b = '') => a.trim().toLowerCase() === b.trim().toLowerCase();
const n = (value: number) => value.toLocaleString();

export type SitrepSnapshot = {
  asOf: string;
  scope: string;
  alert?: string;
  incidents: { type: string; title: string; municipality: string; barangay: string; severity: string; status: string; affected: number | null; reportedAt: string }[];
  population: { municipality: string; centersOpen: number; insideFamiliesNow: number; insidePersonsNow: number; insideFamiliesCum: number; insidePersonsCum: number; outsideFamiliesNow: number; outsidePersonsNow: number; outsideFamiliesCum: number; outsidePersonsCum: number }[];
  lifelines: { service: string; status: string; area: string; place: string; since: string; statusAt: string | null }[];
  roads: { name: string; place: string; status: string; since: string }[];
};

/** Freezes what the report says at the moment it is issued, so a reissue prints the same figures (C13). */
export function buildSitrepSnapshot(hazards: Hazard[], centers: EvacuationCenter[], displaced: DisplacedCount[], asOf = new Date().toISOString(), alert?: string | null): SitrepSnapshot {
  const live = <T extends { syncStatus?: string }>(rows: T[]) => rows.filter(row => row.syncStatus !== 'pending_delete');
  const place = (h: { barangay?: string; municipality?: string }) => [h.barangay, h.municipality].filter(Boolean).join(', ') || 'Location unknown';
  const town = (m = '') => municipalities.find(v => same(v, m)) ?? (m.trim() || 'Location unknown');
  const rows = new Map<string, SitrepSnapshot['population'][number]>();
  const row = (m?: string) => {
    const key = town(m);
    if (!rows.has(key)) rows.set(key, { municipality: key, centersOpen: 0, insideFamiliesNow: 0, insidePersonsNow: 0, insideFamiliesCum: 0, insidePersonsCum: 0, outsideFamiliesNow: 0, outsidePersonsNow: 0, outsideFamiliesCum: 0, outsidePersonsCum: 0 });
    return rows.get(key)!;
  };
  for (const c of live(centers)) {
    const sheltering = c.status === 'open' || c.status === 'full';
    if (!sheltering && !c.personsCumulative) continue;
    const r = row(c.municipality);
    if (sheltering) { r.centersOpen++; r.insideFamiliesNow += c.familiesNow ?? 0; r.insidePersonsNow += c.personsNow ?? 0; }
    r.insideFamiliesCum += c.familiesCumulative ?? 0; r.insidePersonsCum += c.personsCumulative ?? 0;
  }
  for (const d of live(displaced)) {
    const r = row(d.municipality);
    r.outsideFamiliesNow += d.familiesNow; r.outsidePersonsNow += d.personsNow; r.outsideFamiliesCum += d.familiesCumulative; r.outsidePersonsCum += d.personsCumulative;
  }
  const open = live(hazards);
  return {
    asOf,
    scope: 'Camarines Norte',
    alert: alertLevel(alert).label,
    incidents: open.filter(h => isIncident(h) && isOpen(h))
      .sort((a, b) => (SEVERITY_STYLE[b.severity]?.rank ?? 0) - (SEVERITY_STYLE[a.severity]?.rank ?? 0) || a.dateAdded.localeCompare(b.dateAdded))
      .map(h => ({ type: hazardDefinition(h.type)?.label ?? h.type, title: h.title || '', municipality: h.municipality || '', barangay: h.barangay || '', severity: h.severity, status: INCIDENT_STATUS[(h.status ?? 'active') as IncidentStatus]?.label ?? '', affected: h.affectedPopulation ?? null, reportedAt: h.dateAdded })),
    population: [...rows.values()].sort((a, b) => a.municipality.localeCompare(b.municipality)),
    lifelines: open.filter(h => h.type === 'lifeline')
      .map(h => ({ service: lifelineLabel(h.symbolKey), status: h.severity, area: h.title || '', place: place(h), since: h.dateAdded, statusAt: h.statusUpdatedAt ?? null }))
      .sort((a, b) => a.service.localeCompare(b.service) || a.place.localeCompare(b.place)),
    roads: open.filter(h => h.type === 'road' && h.severity !== 'Passable').map(h => ({ name: h.title || 'Road or bridge', place: place(h), status: h.severity, since: h.dateAdded })),
  };
}

const when = (iso?: string | null) => iso ? format(new Date(iso), 'd MMM yyyy HH:mm') : '';

/** Renders a situation report as a Word file, from its frozen snapshot only. */
export async function renderSitrep(report: { number: number; issuedBy: string; issuedAt: string; snapshot: SitrepSnapshot }) {
  const { Document, Packer, Paragraph, HeadingLevel, Table, TableRow, TableCell, TextRun, WidthType, PageOrientation, AlignmentType } = await import('docx');
  const s = report.snapshot;
  const body: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];
  const text = (value: string, options: { bold?: boolean; size?: number; italics?: boolean } = {}) => body.push(new Paragraph({ children: [new TextRun({ text: value, ...options })] }));
  const heading = (value: string) => body.push(new Paragraph({ text: value, heading: HeadingLevel.HEADING_2 }));
  const cell = (value: string, bold = false, right = false) => new TableCell({ children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : undefined, children: [new TextRun({ text: value, bold })] })] });
  const table = (headers: string[], rows: string[][], numeric: number[] = []) => body.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
    new TableRow({ tableHeader: true, children: headers.map(h => cell(h, true)) }),
    ...rows.map(r => new TableRow({ children: r.map((v, i) => cell(v, false, numeric.includes(i))) })),
  ] }));
  // Sections the app does not record are printed as empty tables, labelled so nobody reads a blank as zero (C4).
  const blank = (headers: string[]) => { table(headers, [headers.map(() => '')]); text('Not recorded in Command Center. Fill in from validated reports before release.', { italics: true, size: 18 }); };

  body.push(new Paragraph({ text: `Situation Report No. ${report.number}`, heading: HeadingLevel.HEADING_1 }));
  text(`${s.scope} · as of ${when(s.asOf)}`, { bold: true });
  text(`Issued by ${report.issuedBy}, ${when(report.issuedAt)}. Figures are those recorded in Command Center at the time of issue.`, { size: 18 });

  heading('I. Situation overview');
  if (s.alert) text(`EOC alert status: ${s.alert}.`, { bold: true });
  const bySeverity = ['Critical', 'Severe', 'Moderate', 'Minor'].map(level => [level, s.incidents.filter(i => i.severity === level).length] as const).filter(([, count]) => count);
  text(s.incidents.length ? `${s.incidents.length} open incident${s.incidents.length === 1 ? '' : 's'}: ${bySeverity.map(([level, count]) => `${count} ${level.toLowerCase()}`).join(', ')}.` : 'No open incidents recorded.');
  const out = s.lifelines.filter(l => l.status !== 'Restored');
  text(out.length ? `Lifelines out: ${out.map(l => `${l.service} (${l.place})`).join('; ')}.` : 'No lifeline interruptions recorded.');
  text(s.roads.length ? `${s.roads.length} road or bridge section${s.roads.length === 1 ? '' : 's'} not fully passable.` : 'No road or bridge restrictions recorded.');

  heading('A. Affected population (inside and outside evacuation centers)');
  const sum = (key: keyof SitrepSnapshot['population'][number]) => s.population.reduce((t, r) => t + Number(r[key]), 0);
  const cols = ['insideFamiliesNow', 'insidePersonsNow', 'insideFamiliesCum', 'insidePersonsCum', 'outsideFamiliesNow', 'outsidePersonsNow', 'outsideFamiliesCum', 'outsidePersonsCum'] as const;
  if (s.population.length) table(
    ['Municipality', 'ECs open', 'Inside: families now', 'Inside: persons now', 'Inside: families cum.', 'Inside: persons cum.', 'Outside: families now', 'Outside: persons now', 'Outside: families cum.', 'Outside: persons cum.'],
    [...s.population.map(r => [r.municipality, n(r.centersOpen), ...cols.map(c => n(r[c]))]), ['Total', n(sum('centersOpen')), ...cols.map(c => n(sum(c)))]],
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  else text('No one recorded in or outside evacuation centers.');
  text('Inside: evacuation center occupancy. Outside: displaced families staying with relatives or elsewhere, as entered per barangay.', { size: 18 });

  heading('B. Casualties');
  blank(['Municipality', 'Dead', 'Injured', 'Missing', 'Source / validated by']);
  heading('C. Damaged houses');
  blank(['Municipality', 'Totally damaged', 'Partially damaged']);

  heading('D. Status of lifelines');
  if (s.lifelines.length) table(['Service', 'Area / provider', 'Location', 'Status', 'Since', 'Status as of'], s.lifelines.map(l => [l.service, l.area, l.place, l.status, when(l.since), when(l.statusAt)]));
  else text('No lifeline status recorded.');

  heading('E. Roads and bridges');
  if (s.roads.length) table(['Road or bridge', 'Location', 'Status', 'Reported'], s.roads.map(r => [r.name, r.place, r.status, when(r.since)]));
  else text('No road or bridge restrictions recorded.');

  heading('F. Seaports and airports');
  blank(['Port or airport', 'Status', 'Stranded passengers']);
  heading('G. Class and work suspension');
  blank(['Municipality', 'Class suspension', 'Work suspension']);
  heading('H. Incidents');
  if (s.incidents.length) table(['Hazard', 'Incident', 'Location', 'Severity', 'Status', 'People affected', 'Reported'],
    s.incidents.map(i => [i.type, i.title || 'Untitled', [i.barangay, i.municipality].filter(Boolean).join(', ') || 'Location unknown', i.severity, i.status, i.affected == null ? 'Not reported' : n(i.affected), when(i.reportedAt)]), [5]);
  else text('No open incidents recorded.');
  heading('I. Declaration of state of calamity');
  blank(['Municipality', 'Resolution no.', 'Date']);
  heading('J. Response actions');
  blank(['Agency', 'Action taken']);

  const doc = new Document({ sections: [{ properties: { page: { size: { orientation: PageOrientation.LANDSCAPE } } }, children: body }] });
  return Packer.toBlob(doc);
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const fileName = (number: number, asOf: string) => `Camarines-Norte-SitRep-${number}-${asOf.slice(0, 10)}.docx`;

/** Issue the next numbered situation report, or download an earlier one exactly as it was issued. */
export function SitrepSection() {
  const authorized = useStore(state => state.isMapAuthorized);
  const [reports, setReports] = useState<SitrepRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!authorized) return;
    let live = true;
    SitrepAPI.list().then(list => { if (live) setReports(list); }, () => { if (live) setReports([]); });
    return () => { live = false; };
  }, [authorized]);
  if (!authorized) return null;
  const next = (reports?.[0]?.number ?? 0) + 1;
  async function issue() {
    setBusy(true); setMessage('');
    try {
      const { hazards, evacuationCenters, displaced, alertStatus } = useStore.getState();
      const snapshot = buildSitrepSnapshot(hazards, evacuationCenters, displaced, undefined, alertStatus?.level);
      const issued = await SitrepAPI.issue({ asOf: snapshot.asOf, scope: snapshot.scope, snapshot });
      download(await renderSitrep({ ...issued, snapshot }), fileName(issued.number, snapshot.asOf));
      setReports(list => [{ ...issued, snapshot }, ...(list ?? [])]);
      setMessage(`Situation report no. ${issued.number} issued and downloaded.`);
    } catch {
      setMessage('Could not issue a report. A report number needs a connection to the server; try again when online.');
    } finally { setBusy(false); }
  }
  async function reissue(report: SitrepRecord) {
    download(await renderSitrep({ ...report, snapshot: report.snapshot as SitrepSnapshot }), fileName(report.number, report.asOf));
  }
  return (
    <section aria-labelledby="sitrep-heading" className="space-y-3">
      <div>
        <h3 id="sitrep-heading" className="font-bold text-lg">Situation reports</h3>
        <p className="text-sm text-on-surface/70">Numbered reports in the NDRRMC SitRep order for the whole province. Each keeps the figures it was issued with.</p>
      </div>
      <button className="min-h-11 px-4 rounded-xl bg-primary text-on-primary font-semibold flex items-center gap-2 disabled:opacity-60" onClick={issue} disabled={busy || reports === null || !navigator.onLine}>
        <FileText size={16} aria-hidden="true" />{busy ? 'Issuing…' : `Issue situation report no. ${next}`}
      </button>
      {message && <p role="status" className="text-sm">{message}</p>}
      {!!reports?.length && <ul className="space-y-1">{reports.slice(0, 5).map(report => (
        <li key={report.number} className="flex items-center justify-between gap-3 text-sm rounded-xl border border-outline-variant/60 p-2">
          <span><strong>No. {report.number}</strong> · as of {when(report.asOf)} · {report.issuedBy}</span>
          <button className="nav-text-button underline min-h-11" onClick={() => reissue(report)}>Download again</button>
        </li>
      ))}</ul>}
    </section>
  );
}

const emptyForm = { municipality: '', barangay: '', familiesNow: '', personsNow: '', familiesCumulative: '', personsCumulative: '' };

/** Families and persons displaced outside evacuation centers, per barangay (DROMIC "outside ECs"). */
export function DisplacedOutside() {
  const authorized = useStore(state => state.isMapAuthorized);
  const all = useStore(state => state.displaced);
  const municipality = useStore(state => state.selectedMunicipality);
  const barangay = useStore(state => state.selectedBarangay);
  const [form, setForm] = useState<typeof emptyForm | null>(null);
  const [error, setError] = useState('');
  const rows = all.filter(d => d.syncStatus !== 'pending_delete' && (!municipality || same(d.municipality, municipality)) && (!barangay || same(d.barangay, barangay)))
    .sort((a, b) => b.personsNow - a.personsNow || a.barangay.localeCompare(b.barangay));
  const total = rows.reduce((t, d) => ({ families: t.families + d.familiesNow, persons: t.persons + d.personsNow }), { families: 0, persons: 0 });
  const edit = (d?: DisplacedCount) => { setError(''); setForm(d ? { municipality: d.municipality, barangay: d.barangay, familiesNow: String(d.familiesNow), personsNow: String(d.personsNow), familiesCumulative: String(d.familiesCumulative), personsCumulative: String(d.personsCumulative) } : { ...emptyForm, municipality, barangay }); };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    const place = canonicalLocation(form.municipality, form.barangay);
    if (!place) return setError('Select a municipality and barangay.');
    const numbers = [form.familiesNow, form.personsNow, form.familiesCumulative, form.personsCumulative].map(v => v === '' ? 0 : Number(v));
    if (numbers.some(v => !Number.isSafeInteger(v) || v < 0)) return setError('Use whole numbers, 0 or more.');
    const [familiesNow, personsNow, familiesCumulative, personsCumulative] = numbers;
    if (familiesCumulative < familiesNow || personsCumulative < personsNow) return setError('Cumulative counts cannot be below the counts now.');
    const existing = all.find(d => same(d.municipality, place.municipality) && same(d.barangay, place.barangay));
    const record = { ...existing, id: existing?.id ?? crypto.randomUUID(), ...place, familiesNow, personsNow, familiesCumulative, personsCumulative, updatedAt: new Date().toISOString() };
    try {
      if (existing) await DisplacedAPI.update(record); else await DisplacedAPI.add(record);
      useStore.getState().setDisplaced(await DisplacedAPI.getAll());
      setForm(null);
    } catch { setError('Could not save. Your entries are still here.'); }
  }
  const field = (key: keyof typeof emptyForm, label: string) => (
    <label className="block text-sm font-semibold">{label}<input type="number" min={0} step={1} inputMode="numeric" className="reference-select mt-1" value={form![key]} onChange={e => setForm(f => ({ ...f!, [key]: e.target.value }))} placeholder="0" /></label>
  );
  return (
    <section aria-labelledby="displaced-heading" className="space-y-3">
      <div>
        <h3 id="displaced-heading" className="font-bold text-lg">Displaced outside evacuation centers</h3>
        <p className="text-sm text-on-surface/70">Families staying with relatives or elsewhere, per barangay. Counted in the situation report next to center occupancy.</p>
      </div>
      {rows.length ? <>
        <p className="text-sm"><strong>{n(total.persons)}</strong> person{total.persons === 1 ? '' : 's'} in <strong>{n(total.families)}</strong> famil{total.families === 1 ? 'y' : 'ies'} now</p>
        <ul className="space-y-1">{rows.slice(0, 8).map(d => (
          <li key={d.id} className="flex items-center justify-between gap-3 text-sm rounded-xl border border-outline-variant/60 p-2">
            <span><strong>{d.barangay}</strong>, {d.municipality}<span className="block text-on-surface/70">{n(d.personsNow)} persons, {n(d.familiesNow)} families now · {n(d.personsCumulative)} persons in total{d.updatedAt ? ` · ${when(d.updatedAt)}` : ''}{d.syncStatus && d.syncStatus !== 'synced' ? ' · not yet synced' : ''}</span></span>
            {authorized && <button aria-label={`Update ${d.barangay}`} className="min-w-11 min-h-11 grid place-items-center" onClick={() => edit(d)}><Pencil size={16} aria-hidden="true" /></button>}
          </li>
        ))}</ul>
        {rows.length > 8 && <p className="text-xs text-on-surface/70">and {rows.length - 8} more barangays in the situation report.</p>}
      </> : <p className="text-sm text-on-surface/70">None recorded{municipality ? ` for ${barangay || municipality}` : ''}.</p>}
      {authorized && !form && <button className="nav-text-button underline min-h-11" onClick={() => edit()}>Add or update a barangay</button>}
      {form && <form onSubmit={save} className="rounded-xl border border-outline-variant p-3 space-y-3" aria-label="People outside evacuation centers">
        <LocationFields required municipality={form.municipality} barangay={form.barangay} onChange={(m, b) => setForm(f => ({ ...f!, municipality: m, barangay: b }))} />
        <div className="grid grid-cols-2 gap-3">{field('familiesNow', 'Families now')}{field('personsNow', 'Persons now')}{field('familiesCumulative', 'Families in total')}{field('personsCumulative', 'Persons in total')}</div>
        {error && <p role="alert" className="text-sm">{error}</p>}
        <div className="flex gap-2 justify-end"><button type="button" className="min-h-11 px-3" onClick={() => setForm(null)}>Cancel</button><button className="min-h-11 px-4 rounded-xl bg-primary text-on-primary font-semibold">Save</button></div>
      </form>}
    </section>
  );
}
