import { format } from 'date-fns';
import type { EvacuationCenter, Hazard } from './db';
import { hazardDefinition } from './reference';
import { centerOccupancyTone, formatDate, getCentroid } from './utils';
import { formatPosition } from './chartFormat';
import { useStore } from './store';

const DATE = 'MMM d, yyyy HH:mm';
const lines = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join('\n');
const position = (point: { lat: number; lng: number } | null) => point && `Position: ${formatPosition(point.lat, point.lng)} (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)})`;
const place = (record: { barangay?: string; municipality?: string }) => [record.barangay, record.municipality, 'Camarines Norte'].filter(Boolean).join(', ');

export const recordLink = (kind: 'report' | 'center', id: string) => `${location.origin}/?${kind}=${id}`;

// Plain text on purpose: it is pasted into text messages, Messenger and Viber, or read out over the radio.
export function hazardText(hazard: Hazard, now = new Date()) {
  const label = hazardDefinition(hazard.type)?.label ?? (hazard.type === 'resource' ? 'Resource' : hazard.type);
  const level = hazard.resolvedAt ? 'RESOLVED' : hazard.type === 'resource' ? '' : hazard.severity.toUpperCase();
  return lines(
    [level, label].filter(Boolean).join(' - '),
    hazard.title,
    place(hazard),
    hazard.type !== 'resource' && hazard.type !== 'road' && `People affected: ${hazard.affectedPopulation == null ? 'not reported' : hazard.affectedPopulation.toLocaleString('en-US')}${hazard.affectedPopulationBasis === 'population_estimate' ? ' (provisional estimate)' : ''}`,
    position(getCentroid(hazard.geometry)),
    `Reported: ${formatDate(hazard.dateAdded, DATE)}`,
    hazard.resolvedAt && `Resolved: ${formatDate(hazard.resolvedAt, DATE)}`,
    hazard.notes?.trim() && `Notes: ${hazard.notes.trim()}`,
    `As of ${format(now, DATE)}`,
    recordLink('report', hazard.id),
  );
}

export function centerText(center: EvacuationCenter, now = new Date()) {
  const persons = center.personsNow ?? 0;
  return lines(
    `EVACUATION CENTER - ${centerOccupancyTone(center).label}`,
    center.name,
    place(center),
    `Inside now: ${persons.toLocaleString('en-US')} persons, ${(center.familiesNow ?? 0).toLocaleString('en-US')} families`,
    `Capacity: ${center.capacity.toLocaleString('en-US')} (${Math.max(0, center.capacity - persons).toLocaleString('en-US')} spaces left)`,
    position({ lat: center.coordinates[1], lng: center.coordinates[0] }),
    center.occupancyUpdatedAt && `Count updated: ${formatDate(center.occupancyUpdatedAt, DATE)}`,
    `As of ${format(now, DATE)}`,
    recordLink('center', center.id),
  );
}

async function copy(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  // Plain-http intranet addresses have no clipboard API.
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('Copy refused');
}

export async function copyText(text: string, done = 'Copied') {
  try { await copy(text); useStore.getState().showToast(done); }
  catch { useStore.getState().showToast('Could not copy. Your browser blocked the clipboard.'); }
}

/** Phones open their share sheet (Messenger, Viber, SMS); desktops copy the text. */
export async function shareText(text: string) {
  if (navigator.share && matchMedia?.('(pointer: coarse)').matches) {
    try { await navigator.share({ text }); return; }
    catch (error) { if ((error as Error).name === 'AbortError') return; }
  }
  await copyText(text, 'Report copied. Paste it into a message.');
}
