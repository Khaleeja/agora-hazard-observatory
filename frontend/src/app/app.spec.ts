import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MessageService } from 'primeng/api';
import { App } from './app';

const emptyCollection = {
  type: 'FeatureCollection',
  features: [],
  metadata: { count: 0, total: 0, limit: 20000 },
};

const mockFeature = (id: string, location: string) => ({
  type: 'Feature' as const,
  geometry: { type: 'Point' as const, coordinates: [0, 0] },
  properties: {
    id,
    title: location,
    eventType: 'earthquake',
    source: 'usgs',
    severity: 'Medium' as const,
    timestamp: Date.now(),
    location,
    magnitude: 4.2,
  },
});

describe('App', () => {
  let httpMock: HttpTestingController;

  // jsdom has no layout engine, so CdkVirtualScrollViewport (used by the
  // event list) would otherwise believe it has 0px to work with and render
  // nothing — same stubs as event-list.spec.ts, needed here too since this
  // suite renders the real EventListComponent, not a mock.
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 500 });
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ width: 500, height: 500, top: 0, left: 0, right: 500, bottom: 500, x: 0, y: 0, toJSON: () => '' }) as DOMRect;
    Element.prototype.scrollTo = function (this: Element, x?: ScrollToOptions | number, y?: number) {
      if (typeof x === 'object' && x.top != null) this.scrollTop = x.top;
      else if (typeof y === 'number') this.scrollTop = y;
      this.dispatchEvent(new Event('scroll'));
    };
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MessageService,
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    httpMock.expectOne((r) => r.url.includes('/api/events/search')).flush(emptyCollection);
    // HealthService's timer(0, ...) is scheduled async, not synchronous like
    // the BehaviorSubject-driven search above — it hasn't actually dispatched
    // a request yet at this point in the test, so there is nothing to flush.
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    httpMock.expectOne((r) => r.url.includes('/api/events/search')).flush(emptyCollection);
    await fixture.whenStable();
    // Unlike the search above (synchronous, BehaviorSubject-driven),
    // HealthService's timer(0, ...) is a real macrotask — by the time
    // whenStable() resolves it has fired, so it needs flushing here too.
    httpMock.expectOne((r) => r.url.includes('/api/health')).flush({
      status: 'ok',
      uptime: 1,
      version: '0.0.0',
      ingestion: {},
    });
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('AGORA Monitoring App');
  });

  describe('data-status badge — accessibility', () => {
    const flushToHealth = async (fixture: ReturnType<typeof TestBed.createComponent<App>>) => {
      httpMock.expectOne((r) => r.url.includes('/api/events/search')).flush(emptyCollection);
      await fixture.whenStable();
      httpMock.expectOne((r) => r.url.includes('/api/health')).flush({
        status: 'degraded',
        uptime: 1,
        version: '9.9.9',
        ingestion: { earthquake: { state: 'failed', error: 'boom', lastUpdated: 1700000000000 } },
      });
      await fixture.whenStable();
    };

    it('uses a native <details>/<summary> disclosure, not a hover-only title tooltip', async () => {
      const fixture = TestBed.createComponent(App);
      await flushToHealth(fixture);
      const el = fixture.nativeElement as HTMLElement;

      const details = el.querySelector('details.status-badge');
      const summary = el.querySelector('details.status-badge > summary');
      expect(details).toBeTruthy();
      expect(summary).toBeTruthy();
      // The real information lives in content, not in a `title` attribute
      // (unreliable for screen readers, unreachable by keyboard or touch).
      expect(summary?.getAttribute('title')).toBeNull();
      expect(summary?.getAttribute('aria-label')).toContain('degraded');
    });

    it('exposes per-type status as real, readable content (not hover-only)', async () => {
      const fixture = TestBed.createComponent(App);
      await flushToHealth(fixture);
      const el = fixture.nativeElement as HTMLElement;

      const items = el.querySelectorAll('details.status-badge [role="listitem"]');
      expect(items.length).toBe(1);
      expect(items[0].textContent).toContain('earthquake');
      expect(items[0].textContent).toContain('boom');
    });

    it('is keyboard-operable: a native <details> toggles via its own open attribute', async () => {
      const fixture = TestBed.createComponent(App);
      await flushToHealth(fixture);
      const details = (fixture.nativeElement as HTMLElement).querySelector('details.status-badge') as HTMLDetailsElement;

      expect(details.open).toBe(false);
      details.open = true; // what a native Enter/Space activation on <summary> does
      expect(details.open).toBe(true);
    });
  });

  describe('restoring focus after a map popup/mobile dialog closes', () => {
    it('delegates to the event list, by id, instead of a stored DOM node', async () => {
      const fixture = TestBed.createComponent(App);
      document.body.appendChild(fixture.nativeElement);
      try {
        const features = [mockFeature('e0', 'City 0'), mockFeature('e1', 'City 1')];
        httpMock.expectOne((r) => r.url.includes('/api/events/search')).flush({
          type: 'FeatureCollection',
          features,
          metadata: { count: 2, total: 2, limit: 20000 },
        });
        await fixture.whenStable();
        httpMock.expectOne((r) => r.url.includes('/api/health')).flush({
          status: 'ok',
          uptime: 1,
          version: '0.0.0',
          ingestion: {},
        });
        fixture.detectChanges();
        // CdkVirtualScrollViewport renders asynchronously.
        for (let i = 0; i < 5; i++) {
          await new Promise((r) => setTimeout(r, 20));
          fixture.detectChanges();
        }

        fixture.componentInstance['onEventSelected'](features[1]);
        fixture.componentInstance['returnFocusToLastCard']();
        await new Promise((r) => setTimeout(r, 60));
        fixture.detectChanges();

        expect(document.activeElement?.id).toBe('event-row-e1');
      } finally {
        fixture.nativeElement.remove();
      }
    });
  });
});
