import { render, screen, fireEvent } from '@testing-library/angular';
import { EventListComponent } from './event-list';
import { GeoJSONFeature } from '../../types/GeoJSONFeature';

// jsdom has no layout engine — every element reports a 0 size, which makes
// CdkVirtualScrollViewport think it has 0px to work with and render nothing.
// Stub a believable viewport size so the virtual-scroll strategy actually
// renders a window of rows, same as it would in a real browser.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 500 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 500 });
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 500, height: 500, top: 0, left: 0, right: 500, bottom: 500, x: 0, y: 0, toJSON: () => '' }) as DOMRect;
  // jsdom doesn't implement Element.scrollTo, and setting scrollTop directly
  // never fires a native 'scroll' event the way a real browser would — but
  // CdkVirtualScrollViewport recomputes its rendered range by listening for
  // exactly that event, so dispatch one ourselves to match real behavior.
  Element.prototype.scrollTo = function (this: Element, x?: ScrollToOptions | number, y?: number) {
    if (typeof x === 'object' && x.top != null) this.scrollTop = x.top;
    else if (typeof y === 'number') this.scrollTop = y;
    this.dispatchEvent(new Event('scroll'));
  };
});

const mockEvent = (id: string, location: string): GeoJSONFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [0, 0] },
  properties: {
    id,
    title: location,
    eventType: 'earthquake',
    source: 'usgs',
    severity: 'Medium',
    timestamp: Date.now(),
    location,
    magnitude: 4.2,
  },
});

async function renderList(count: number) {
  const events = Array.from({ length: count }, (_, i) => mockEvent(`e${i}`, `City ${i}`));
  const result = await render(EventListComponent, { componentInputs: { events } });
  await stabilize(result.fixture);
  return { ...result, events };
}

// CDK's virtual-scroll measures/renders asynchronously (and our own
// scrollToIndex-then-poll logic in EventListComponent uses
// requestAnimationFrame); give both a few ticks to settle before asserting.
async function stabilize(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
  await fixture.whenStable();
  fixture.detectChanges();
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 20));
    fixture.detectChanges();
  }
}

describe('EventListComponent — virtual scroll + roving tabindex', () => {
  it('renders the first row and gives it the only real tabindex', async () => {
    await renderList(50);
    const row0 = document.getElementById('event-row-e0');
    const row1 = document.getElementById('event-row-e1');
    expect(row0?.getAttribute('tabindex')).toBe('0');
    expect(row1?.getAttribute('tabindex')).toBe('-1');
  });

  it('ArrowDown moves the active row and focuses it', async () => {
    const { fixture } = await renderList(50);
    const row0 = document.getElementById('event-row-e0')!;
    row0.focus();
    fireEvent.keyDown(row0, { key: 'ArrowDown' });
    await stabilize(fixture);

    const row1 = document.getElementById('event-row-e1');
    expect(row1?.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(row1);
    expect(row0.getAttribute('tabindex')).toBe('-1');
  });

  it('End jumps to the last row even though it is not yet rendered', async () => {
    const { fixture } = await renderList(50);
    const row0 = document.getElementById('event-row-e0')!;
    row0.focus();
    fireEvent.keyDown(row0, { key: 'End' });
    await stabilize(fixture);

    const lastRow = document.getElementById('event-row-e49');
    expect(lastRow).toBeTruthy();
    expect(lastRow?.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(lastRow);
  });

  it('Enter on the focused row emits eventSelected', async () => {
    const { fixture, events } = await renderList(5);
    const emitted: GeoJSONFeature[] = [];
    fixture.componentRef.instance.eventSelected.subscribe((e: GeoJSONFeature) => emitted.push(e));

    const row0 = document.getElementById('event-row-e0')!;
    row0.focus();
    fireEvent.keyDown(row0, { key: 'Enter' });

    expect(emitted).toEqual([events[0]]);
  });

  it('the single "Back to top" button moves focus to the first row', async () => {
    const { fixture } = await renderList(50);
    const row0 = document.getElementById('event-row-e0')!;
    row0.focus();
    fireEvent.keyDown(row0, { key: 'End' });
    await stabilize(fixture);
    expect(document.activeElement?.id).toBe('event-row-e49');

    fireEvent.click(screen.getByText('Back to top of list'));
    await stabilize(fixture);

    expect(document.activeElement?.id).toBe('event-row-e0');
  });
});
