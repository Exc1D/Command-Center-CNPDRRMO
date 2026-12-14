import { expect, it } from 'vitest';
import { distanceMeters, haversineDistance, pointInGeometry, pointInPolygon } from './geo';

const square: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
  [0, 0],
];
const hole: [number, number][] = [
  [4, 4],
  [6, 4],
  [6, 6],
  [4, 6],
  [4, 4],
];

it('treats holes as outside and accepts multipolygons', () => {
  expect(pointInPolygon([2, 2], [square, hole])).toBe(true);
  expect(pointInPolygon([5, 5], [square, hole])).toBe(false);
  expect(
    pointInGeometry([21, 1], {
      type: 'MultiPolygon',
      coordinates: [
        [square],
        [
          [
            [20, 0],
            [22, 0],
            [22, 2],
            [20, 2],
            [20, 0],
          ],
        ],
      ],
    }),
  ).toBe(true);
  expect(pointInGeometry([1, 1], { type: 'Point', coordinates: [1, 1] })).toBe(false);
});

it('measures [lng, lat] pairs in metres and lat/lng pairs in kilometres consistently', () => {
  // Daet town proper to Bagasbas beach, about 3.6 km.
  const km = haversineDistance(14.1167, 122.9508, 14.1337, 122.9804);
  expect(km).toBeGreaterThan(3.4);
  expect(km).toBeLessThan(3.8);
  expect(distanceMeters([122.9508, 14.1167], [122.9804, 14.1337])).toBeCloseTo(km * 1000, 6);
});
