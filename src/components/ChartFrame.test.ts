import { expect, it } from 'vitest';
import { formatDegrees, pickStep } from './ChartFrame';

it('formats positions in degrees and minutes, the form read out over the radio', () => {
  expect(formatDegrees(14.1167, 'lat')).toBe("14°07'N");
  expect(formatDegrees(122.95, 'lng')).toBe("122°57'E");
  expect(formatDegrees(14.11333, 'lat', 2)).toBe("14°06.80'N");
  expect(formatDegrees(122.5, 'lng', 2)).toBe("122°30.00'E");
  expect(formatDegrees(-0.5, 'lat')).toBe("0°30'S");
});

it("rolls 60 minutes over into the next degree instead of printing 14°60'", () => {
  expect(formatDegrees(14.99999, 'lat')).toBe("15°00'N");
  expect(formatDegrees(14.999999, 'lat', 2)).toBe("15°00.00'N");
});

it('picks the smallest interval whose band is wide enough on screen', () => {
  expect(pickStep(40, 34)).toBe(1);
  expect(pickStep(10, 34)).toBe(5);
  expect(pickStep(0.1, 34)).toBe(60);
});
