/**
 * GDACSEnrichmentService.ts
 * Background-only companion to GDACSWildfireStrategy: fetches each
 * wildfire's real burnt-area perimeter from GDACS's per-event polygon
 * endpoint, one event at a time, forever. Doing this eagerly during
 * ingestion would mean one extra request per wildfire — thousands for a
 * historical backfill — so this runs independently of ingestion instead,
 * sharing the strategy's own rate limiter, and keeps cycling through
 * whatever still only has a centroid Point so a perimeter GWIS delineates
 * later is eventually picked up too.
 */

import { createModuleLogger, serializeError } from "../logger/logger";
import { IEventReadRepository } from "../repositories/IEventReadRepository";
import { IEventWriteRepository } from "../repositories/IEventWriteRepository";
import { GDACSWildfireStrategy } from "../strategies/GDACSWildfireStrategy";

export class GDACSEnrichmentService {
  private readonly _logger = createModuleLogger("GDACS Enrichment Service");

  constructor(
    private readonly _strategy: GDACSWildfireStrategy,
    private readonly _repo: IEventReadRepository & IEventWriteRepository,
  ) {}

  public start(): void {
    this._tick();
  }

  private _tick(): void {
    this._enrichOne()
      .catch((error) => {
        this._logger.warn("Enrichment attempt failed, retrying later", {
          error: serializeError(error),
        });
      })
      // Not a poll interval for the real work — _strategy.resolvePerimeter
      // already waited out the minimum gap between requests before making
      // its request. This just re-checks for the next candidate right after.
      .finally(() => setTimeout(() => this._tick(), 1000));
  }

  private async _enrichOne(): Promise<void> {
    const candidate = await this._repo.findOldestUnresolvedPerimeter("wildfire");
    if (!candidate) return; // nothing waiting on a real perimeter right now

    const eventId = Number(candidate.properties.id);
    const episodeId = candidate.properties.episodeId;

    let geometry = candidate.geometry;
    if (episodeId === undefined) {
      this._logger.warn("Wildfire missing episodeId, cannot resolve its perimeter", { eventId });
    } else {
      try {
        geometry = await this._strategy.resolvePerimeter(eventId, episodeId);
      } catch (error) {
        this._logger.warn("Could not resolve perimeter, will retry later", {
          eventId,
          error: serializeError(error),
        });
      }
    }

    // Always stamp polygonCheckedAt, even on failure or when GWIS still has
    // no real perimeter — otherwise this same candidate (still "oldest
    // checked") would be retried on every single tick, forever starving
    // every other wildfire of a turn.
    const polygonCheckedAt = Date.now();
    try {
      await this._repo.insertBatchEvents("wildfire", [
        { type: "Feature", geometry, properties: { ...candidate.properties, polygonCheckedAt } },
      ]);
    } catch (error) {
      // GWIS occasionally delineates a perimeter MongoDB's 2dsphere index
      // rejects (self-intersecting or otherwise malformed rings) — confirmed
      // live, 2026-12-11. Keeping the candidate's own (already-valid)
      // geometry still lets polygonCheckedAt advance, which is what actually
      // matters here: without it, this same unfixable candidate would be
      // retried forever, exactly as if it had never been checked at all.
      this._logger.warn("Resolved geometry rejected by the DB, keeping existing geometry", {
        eventId,
        error: serializeError(error),
      });
      await this._repo.insertBatchEvents("wildfire", [
        { type: "Feature", geometry: candidate.geometry, properties: { ...candidate.properties, polygonCheckedAt } },
      ]);
    }
  }
}
