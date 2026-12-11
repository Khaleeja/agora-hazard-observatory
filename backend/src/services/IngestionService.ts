/**
 * IngestionService.ts
 * Orchestrates batch ingestion using a strategy: iterates time-window batches and persists results to the DB.
 */

import { createModuleLogger, serializeError } from "../logger/logger";
import { IEventWriteRepository } from "../repositories/IEventWriteRepository";
import { IEventIngestionStrategy } from "../strategies/IEventIngestionStrategy";

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// A single batch failure is often just a transient network hiccup, not a
// real reason to drop the whole window — especially for a historical
// backfill, which only runs once (while the DB is empty) and never revisits
// a window it has already skipped. Retrying a few times here turns an
// occasional timeout into a brief delay instead of a permanent data gap.
const MAX_BATCH_ATTEMPTS = 3;

export class IngestionService {
  private readonly _logger = createModuleLogger("Ingestion Service");

  constructor(private readonly _dbWrite: IEventWriteRepository) {}

  private _estimateTotalBatches(
    strategy: IEventIngestionStrategy,
    start: number,
    end: number,
  ): number {
    let cursor = start;
    let count = 0;
    while (cursor < end) {
      cursor = strategy.getNextBatchEnd(cursor, end);
      count++;
    }
    return count;
  }

  public async collectNewData(
    strategy: IEventIngestionStrategy,
    start: number,
    end: number,
  ): Promise<void> {
    this._logger.info("New task started!", {
      name: strategy.getName(),
      event: strategy.getEventType(),
      from: start,
      to: end,
    });

    let cursor = start;
    const totalBatches = this._estimateTotalBatches(strategy, start, end);
    let batchIndex = 0;
    let eventCounter = 0;

    while (cursor < end) {
      const batchEnd = strategy.getNextBatchEnd(cursor, end);
      batchIndex++;
      this._logger.verbose("New batch!", {
        name: strategy.getName(),
        event: strategy.getEventType(),
        from: cursor,
        to: batchEnd,
      });
      let lastError: unknown;
      for (let attempt = 1; attempt <= MAX_BATCH_ATTEMPTS; attempt++) {
        try {
          const feature = await strategy.fetch(cursor, batchEnd);

          const progress = ((batchIndex / totalBatches) * 100).toFixed(1);
          this._logger.verbose("Progress...", {
            name: strategy.getName(),
            event: strategy.getEventType(),
            date: new Date(cursor).toISOString(),
            progress: progress,
            batchIndex: batchIndex,
            totalBatches: totalBatches,
            nEvents: feature.length,
          });
          const saved = await this._dbWrite.insertBatchEvents(
            strategy.getEventType(),
            feature,
          );
          eventCounter += saved;
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < MAX_BATCH_ATTEMPTS) {
            this._logger.verbose("Batch attempt failed, retrying...", {
              name: strategy.getName(),
              event: strategy.getEventType(),
              from: cursor,
              to: batchEnd,
              attempt: attempt,
              error: serializeError(error),
            });
          }
        }
      }
      if (lastError) {
        this._logger.warn("Batch failed! Skipping...", {
          name: strategy.getName(),
          event: strategy.getEventType(),
          from: cursor,
          to: batchEnd,
          error: serializeError(lastError),
        });
      }

      await sleep(strategy.getDelay());
      cursor = batchEnd;
    }

    this._logger.info("Task completed!", {
      name: strategy.getName(),
      event: strategy.getEventType(),
      totalEvents: eventCounter,
    });
  }
}
