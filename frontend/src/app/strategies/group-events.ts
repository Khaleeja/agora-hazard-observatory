import { GeoJSONFeature } from '../types/GeoJSONFeature';
import { EVENT_TYPE_REGISTRY } from './event-type.registry';

export interface EventGroup {
  representative: GeoJSONFeature;
  members: GeoJSONFeature[]; // all features in the group, including representative
}

/**
 * Collapses features sharing a strategy-defined groupKey (see
 * EventTypeStrategy.groupKey) into one group each. Features whose strategy
 * doesn't implement groupKey — or isn't registered — each get their own
 * one-member group, identical to today's unmerged rendering.
 *
 * The representative is the member flagged `ongoing`, if any (an eruption
 * actively happening now is more relevant than its own past episodes);
 * otherwise the member with the latest startTimestamp.
 */
export function groupEvents(events: GeoJSONFeature[]): EventGroup[] {
  const buckets = new Map<string, GeoJSONFeature[]>();
  const groups: EventGroup[] = [];

  for (const event of events) {
    const key = EVENT_TYPE_REGISTRY.get(event.properties.eventType)?.groupKey?.(event);
    if (key == null) {
      groups.push({ representative: event, members: [event] });
      continue;
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.push(event);
    else buckets.set(key, [event]);
  }

  for (const members of buckets.values()) {
    const representative =
      members.find((m) => m.properties.ongoing) ??
      members.reduce((latest, m) =>
        (m.properties.startTimestamp ?? -Infinity) > (latest.properties.startTimestamp ?? -Infinity) ? m : latest,
      );
    groups.push({ representative, members });
  }

  return groups;
}
