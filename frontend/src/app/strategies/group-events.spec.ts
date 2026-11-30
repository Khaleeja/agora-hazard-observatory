import { groupEvents } from './group-events';
import { GeoJSONFeature } from '../types/GeoJSONFeature';

const makeFeature = (overrides: Partial<GeoJSONFeature['properties']> = {}): GeoJSONFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [14.999, 37.748] },
  properties: {
    id: 'test-id',
    title: 'Test eruption',
    eventType: 'volcano',
    source: 'GVP',
    severity: 'Medium',
    timestamp: 1000,
    location: 'Etna',
    volcanoNumber: 211060,
    startTimestamp: 1000,
    ...overrides,
  },
});

describe('groupEvents', () => {
  it('groups volcano features sharing a volcanoNumber into one group', () => {
    const a = makeFeature({ id: 'a', startTimestamp: 1000 });
    const b = makeFeature({ id: 'b', startTimestamp: 2000 });
    const groups = groupEvents([a, b]);

    expect(groups).toHaveLength(1);
    expect(groups[0].members).toHaveLength(2);
  });

  it('picks the ongoing member as representative, regardless of recency', () => {
    const older = makeFeature({ id: 'older', startTimestamp: 1000, ongoing: true });
    const newer = makeFeature({ id: 'newer', startTimestamp: 5000 });
    const groups = groupEvents([older, newer]);

    expect(groups[0].representative.properties.id).toBe('older');
  });

  it('falls back to the most recent startTimestamp when none is ongoing', () => {
    const a = makeFeature({ id: 'a', startTimestamp: 1000 });
    const b = makeFeature({ id: 'b', startTimestamp: 5000 });
    const c = makeFeature({ id: 'c', startTimestamp: 3000 });
    const groups = groupEvents([a, b, c]);

    expect(groups[0].representative.properties.id).toBe('b');
  });

  it('keeps volcanoes with different volcanoNumbers in separate groups', () => {
    const etna = makeFeature({ id: 'etna-1', volcanoNumber: 211060 });
    const stromboli = makeFeature({ id: 'stromboli-1', volcanoNumber: 211040 });
    const groups = groupEvents([etna, stromboli]);

    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.members.length === 1)).toBe(true);
  });

  it('leaves earthquake/cyclone features ungrouped, one group per feature', () => {
    const quake1 = makeFeature({ id: 'q1', eventType: 'earthquake', volcanoNumber: undefined });
    const quake2 = makeFeature({ id: 'q2', eventType: 'earthquake', volcanoNumber: undefined });
    const groups = groupEvents([quake1, quake2]);

    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.representative.properties.id).sort()).toEqual(['q1', 'q2']);
  });

  it('produces a one-member group for a lone volcano feature', () => {
    const single = makeFeature({ id: 'solo' });
    const groups = groupEvents([single]);

    expect(groups).toHaveLength(1);
    expect(groups[0].members).toEqual([single]);
    expect(groups[0].representative).toBe(single);
  });
});
