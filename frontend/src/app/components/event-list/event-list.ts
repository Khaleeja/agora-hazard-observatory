import { Component, computed, signal, input, output, ViewChild } from '@angular/core';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { EventDetail } from '../event-detail/event-detail';
import { GeoJSONFeature } from '../../types/GeoJSONFeature';

// Must match the fixed row height event-detail.scss normalizes every card
// to (title clamped to 2 lines + a details block reserved for the worst
// case of 4 lines) — CdkVirtualScrollViewport's default strategy needs one
// constant item size. Tuned against the actual rendered card height.
const ROW_HEIGHT_PX = 132;
// How many rows a PageUp/PageDown jumps — approximates one viewport's worth
// at the row height above; exact precision doesn't matter for a page jump.
const PAGE_ROWS = 6;

@Component({
  selector: 'app-event-list',
  imports: [EventDetail, ScrollingModule],
  templateUrl: './event-list.html',
  styleUrl: './event-list.scss',
})
export class EventListComponent {
  readonly events = input<GeoJSONFeature[]>([]);
  readonly isLoading = input(false);
  readonly asOf = input<number>(Date.now());
  readonly eventSelected = output<GeoJSONFeature>();

  protected readonly rowHeight = ROW_HEIGHT_PX;
  protected readonly activeIndex = signal(0);
  protected readonly clampedActiveIndex = computed(() =>
    Math.min(this.activeIndex(), Math.max(this.events().length - 1, 0)),
  );

  @ViewChild(CdkVirtualScrollViewport) private _viewport?: CdkVirtualScrollViewport;

  protected trackById(_index: number, event: GeoJSONFeature): string {
    return event.properties.id;
  }

  protected rowId(event: GeoJSONFeature): string {
    return `event-row-${event.properties.id}`;
  }

  protected onRowFocus(index: number): void {
    this.activeIndex.set(index);
  }

  protected backToTop(): void {
    this._moveActiveTo(0);
  }

  /**
   * Restores logical/keyboard focus to a specific event by id (e.g. after
   * closing the mobile detail dialog or the map popup) — looked up by id,
   * never by a stored DOM node, since virtualization can destroy/recycle
   * any row's element at any time. A no-op if the event isn't in the
   * current result set any more (e.g. a new search ran meanwhile).
   */
  public focusEvent(id: string): void {
    const index = this.events().findIndex((e) => e.properties.id === id);
    if (index >= 0) this._moveActiveTo(index);
  }

  protected onListKeydown(event: KeyboardEvent): void {
    const last = this.events().length - 1;
    if (last < 0) return;
    let target: number;
    switch (event.key) {
      case 'ArrowDown': target = Math.min(this.activeIndex() + 1, last); break;
      case 'ArrowUp':   target = Math.max(this.activeIndex() - 1, 0);    break;
      case 'Home':      target = 0;                                     break;
      case 'End':       target = last;                                  break;
      case 'PageDown':  target = Math.min(this.activeIndex() + PAGE_ROWS, last); break;
      case 'PageUp':    target = Math.max(this.activeIndex() - PAGE_ROWS, 0);    break;
      default: return;
    }
    event.preventDefault();
    this._moveActiveTo(target);
  }

  /**
   * Moves the roving-tabindex active row to `index` and gives it real DOM
   * focus. A ±1 move almost always lands within CDK's render buffer, so the
   * element already exists — focus it immediately. A big jump (Home/End/
   * Page*) likely scrolls the target outside today's rendered range, so we
   * ask the viewport to scroll there first and poll (bounded) until
   * *cdkVirtualFor has actually rendered it, same "wait for it to really be
   * painted" idiom used for Cesium elsewhere in this app.
   */
  private _moveActiveTo(index: number, attempt = 0): void {
    this.activeIndex.set(index);
    const el = document.getElementById(this.rowId(this.events()[index]));
    if (el) {
      el.focus();
      return;
    }
    if (attempt === 0) {
      this._viewport?.scrollToIndex(index);
    }
    if (attempt < 10) {
      requestAnimationFrame(() => this._moveActiveTo(index, attempt + 1));
    }
  }
}
