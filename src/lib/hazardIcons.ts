import { Waves, Mountain, Activity, Zap, Droplets, TrafficCone, Flag } from 'lucide-react';

// One drawn icon per hazard, shared by map markers, Analytics and the legend (font symbols fell back to system fonts).
export const HAZARD_ICONS: Record<string, typeof Waves> = {
  flood: Droplets, storm_surge: Waves, rain_induced_landslide: Mountain, landslide: Mountain, tsunami: Waves,
  liquefaction: Activity, erosion: Mountain, groundshaking: Activity, earthquake_event: Zap, earthquake: Zap, road: TrafficCone,
};
export const hazardIcon = (type: string) => HAZARD_ICONS[type] ?? Flag;
