import { TestBed } from '@angular/core/testing';
import { GeoJSONFeature } from '../../types/GeoJSONFeature';
import { EventDetailPanel } from './event-detail-panel';

const makeVolcanoFeature = (overrides: Partial<GeoJSONFeature['properties']> = {}): GeoJSONFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [14.999, 37.748] },
  properties: {
    id: 'recent-1',
    title: 'Etna eruption',
    eventType: 'volcano',
    source: 'GVP',
    severity: 'Medium',
    timestamp: 2000,
    location: 'Etna',
    volcanoNumber: 211060,
    startTimestamp: 2000,
    vei: 2,
    ...overrides,
  },
});

describe('EventDetailPanel', () => {
  const create = (event: GeoJSONFeature, siblings: GeoJSONFeature[] = []) => {
    const fixture = TestBed.createComponent(EventDetailPanel);
    fixture.componentRef.setInput('event', event);
    fixture.componentRef.setInput('siblings', siblings);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => TestBed.configureTestingModule({ imports: [EventDetailPanel] }).compileComponents());

  it('omits the eruption history section for a single-member group', () => {
    const event = makeVolcanoFeature();
    const fixture = create(event, [event]);
    const el = fixture.nativeElement as HTMLElement;

    expect(Array.from(el.querySelectorAll('h3')).some((h) => h.textContent?.includes('Eruption history'))).toBe(false);
  });

  it('omits the eruption history section for non-volcano events, even with multiple siblings', () => {
    const event = makeVolcanoFeature({ eventType: 'earthquake', id: 'q1' });
    const sibling = makeVolcanoFeature({ id: 'q2' });
    const fixture = create(event, [event, sibling]);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).not.toContain('Eruption history');
  });

  it('shows the eruption history, most-recent-first, for a multi-member volcano group', () => {
    const older = makeVolcanoFeature({ id: 'hist-1', startTimestamp: 1000, vei: 1 });
    const newer = makeVolcanoFeature({ id: 'recent-1', startTimestamp: 5000, vei: 3, ongoing: true });
    const fixture = create(newer, [older, newer]);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain('Eruption history (2 eruptions)');
    const rows = Array.from(el.querySelectorAll('.track-list .track-point'));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('VEI 3');
    expect(rows[0].textContent).toContain('Ongoing');
    expect(rows[1].textContent).toContain('VEI 1');
  });
});
