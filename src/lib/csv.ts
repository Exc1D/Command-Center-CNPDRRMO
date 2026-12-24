import type { EvacuationCenter, Hazard } from './db';
import { hazardDefinition } from './reference';
import { centerOccupancyTone, formatDate, getCentroid } from './utils';

const DATE = 'yyyy-MM-dd HH:mm';
type Cell = string | number | null | undefined;
function cell(value: Cell) {
  let text = value == null ? '' : String(value);
  // A note that starts like a formula must not run when the file is opened in Excel.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export const toCsv = (rows: Cell[][]) => rows.map(row => row.map(cell).join(',')).join('\r\n');

export function hazardsCsv(hazards: Hazard[]) {
  return toCsv([
    ['Kind', 'Title', 'Severity or road status', 'State', 'Municipality', 'Barangay', 'People affected', 'Count basis', 'Reported', 'Resolved', 'Latitude', 'Longitude', 'Notes'],
    ...hazards.map(hazard => {
      const point = getCentroid(hazard.geometry);
      const incident = hazard.type !== 'resource' && hazard.type !== 'road';
      return [
        hazardDefinition(hazard.type)?.label ?? (hazard.type === 'resource' ? 'Resource' : hazard.type), hazard.title, hazard.severity,
        incident ? hazard.resolvedAt ? 'Resolved' : 'Active' : '', hazard.municipality, hazard.barangay,
        hazard.affectedPopulation, incident && hazard.affectedPopulation != null ? hazard.affectedPopulationBasis === 'population_estimate' ? 'Provisional estimate' : 'Reported' : '',
        formatDate(hazard.dateAdded, DATE, ''), formatDate(hazard.resolvedAt ?? undefined, DATE, ''), point && Number(point.lat.toFixed(6)), point && Number(point.lng.toFixed(6)), hazard.notes,
      ];
    }),
  ]);
}

export function centersCsv(centers: EvacuationCenter[]) {
  return toCsv([
    ['Center', 'Type', 'Status', 'Municipality', 'Barangay', 'Capacity', 'Persons now', 'Families now', 'Spaces left', 'Persons served', 'Families served', 'Count updated', 'Latitude', 'Longitude'],
    ...centers.map(center => [
      center.name, center.type.replace('_', ' '), centerOccupancyTone(center).label, center.municipality, center.barangay, center.capacity,
      center.personsNow ?? 0, center.familiesNow ?? 0, Math.max(0, center.capacity - (center.personsNow ?? 0)), center.personsCumulative ?? 0, center.familiesCumulative ?? 0,
      formatDate(center.occupancyUpdatedAt, DATE, ''), center.coordinates[1], center.coordinates[0],
    ]),
  ]);
}

export function downloadCsv(name: string, csv: string) {
  const link = document.createElement('a');
  // The byte-order mark makes Excel read the file as UTF-8, so "ñ" survives.
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `${name}-${formatDate(new Date().toISOString(), 'yyyy-MM-dd-HHmm')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
