// The one list of evacuation-center types: the add form, the map card and the server schema all read it.
export const CENTER_TYPES = [
  { id: 'school', label: 'School' },
  { id: 'barangay_hall', label: 'Barangay Hall' },
  { id: 'church', label: 'Church' },
  { id: 'covered_court', label: 'Covered Court' },
  { id: 'other', label: 'Other' },
] as const;

export type CenterType = (typeof CENTER_TYPES)[number]['id'];

export const CENTER_TYPE_IDS = CENTER_TYPES.map(type => type.id) as [CenterType, ...CenterType[]];

/** Display label for a stored type; unknown or legacy values read as "Other". */
export const centerTypeLabel = (type: string) => CENTER_TYPES.find(item => item.id === type)?.label ?? 'Other';
