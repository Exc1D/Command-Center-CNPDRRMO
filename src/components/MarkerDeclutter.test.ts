import { describe, expect, it } from 'vitest';
import { fanOffsets } from './Map';

describe('fanOffsets', () => {
  it('leaves separate pins where they are', () => {
    expect(fanOffsets([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  });
  it('fans overlapping pins apart, first pin at the top', () => {
    const offsets = fanOffsets([{ x: 0, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 4 }]);
    const placed = offsets.map((o, i) => ({ x: [0, 4, 2][i] + o.x, y: [0, 2, 4][i] + o.y }));
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++)
      expect(Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y)).toBeGreaterThanOrEqual(38);
    expect(placed[0].y).toBeLessThan(placed[1].y);
    expect(placed[0].y).toBeLessThan(placed[2].y);
  });
});

it('merges neighbouring fans that would collide', () => {
  const points = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 40, y: 0 }, { x: 45, y: 0 }];
  const placed = fanOffsets(points).map((o, i) => ({ x: points[i].x + o.x, y: points[i].y + o.y }));
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++)
    expect(Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y)).toBeGreaterThanOrEqual(30);
});

it('settles a dense cluster with no two pins touching', () => {
  const points = [[275,390],[318,425],[340,483],[333,545],[211,516],[233,495],[298,518],[253,518],[218,489]].map(([x,y]) => ({ x, y }));
  // Undo the offsets from the dump: these are the raw positions before fanning.
  const raw = points.map((p, i) => ({ x: p.x - [-39.6,83.8,58.3,102.5,-36.4,-70.9,-4,-73.1,-20.6][i], y: p.y - [-80.1,-53.7,-1.7,87.7,-18.7,-93.7,57.7,54.7,47.7][i] }));
  const placed = fanOffsets(raw).map((o, i) => ({ x: raw[i].x + o.x, y: raw[i].y + o.y }));
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++)
    expect(Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y)).toBeGreaterThanOrEqual(38);
});
