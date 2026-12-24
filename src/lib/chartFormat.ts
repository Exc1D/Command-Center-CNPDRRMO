// Positions as they are read out over the radio: degrees and decimal minutes.
export function formatDegrees(value: number, axis: 'lat' | 'lng', decimals = 0) {
  const hemisphere = axis === 'lat' ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
  const abs = Math.abs(value);
  let degrees = Math.floor(abs);
  let minutes = Number(((abs - degrees) * 60).toFixed(decimals));
  if (minutes >= 60) { degrees += 1; minutes = 0; }
  const minuteText = decimals ? minutes.toFixed(decimals).padStart(decimals + 3, '0') : String(Math.round(minutes)).padStart(2, '0');
  // ASCII apostrophe for minutes: the prime (′) is in none of the bundled faces and fell back to a system font,
  // while Atkinson Mono's straight apostrophe already reads as a prime.
  return `${degrees}°${minuteText}'${hemisphere}`;
}

export const formatPosition = (lat: number, lng: number) => `${formatDegrees(lat, 'lat', 2)} ${formatDegrees(lng, 'lng', 2)}`;
