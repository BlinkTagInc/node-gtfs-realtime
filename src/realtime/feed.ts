import bindings from 'gtfs-realtime-bindings';
import {
  logLevels,
  validateOptions,
  type RealtimeDecodeConfig,
  type RealtimeInput,
  type RealtimeEvent,
} from '../options.ts';
import { GtfsError, GtfsErrorCode } from '../diagnostics/errors.ts';
import { downloadFeed } from '../io/download.ts';
import { readFeedFile } from '../io/file.ts';
import type { DecodedFeed } from './types.ts';

const entityTypes = {
  tripUpdate: 'tripUpdates',
  vehicle: 'vehiclePositions',
  alert: 'alerts',
  shape: 'shapes',
  stop: 'stops',
  tripModifications: 'tripModifications',
} as const;

export type FeedType =
  (typeof entityTypes)[keyof typeof entityTypes] | 'mixed' | 'unknown';

function detectType(entities: DecodedFeed['entity']): FeedType {
  let type: FeedType = 'unknown';
  const keys = Object.keys(entityTypes) as (keyof typeof entityTypes)[];
  for (const entity of entities) {
    for (const key of keys) {
      if (entity[key] != null) {
        if (type !== 'unknown' && type !== entityTypes[key]) {
          return 'mixed';
        }
        type = entityTypes[key];
      }
    }
  }
  return type;
}

function decode(bytes: Uint8Array): DecodedFeed {
  try {
    const message = bindings.transit_realtime.FeedMessage.decode(bytes);
    const feed = message.toJSON() as DecodedFeed;
    feed.entity ??= [];
    return feed;
  } catch (cause) {
    throw new GtfsError('Could not decode the GTFS-Realtime protobuf feed.', {
      code: GtfsErrorCode.REALTIME_PROTOBUF_INVALID,
      cause,
    });
  }
}

export async function loadFeed(options: RealtimeInput) {
  const { level: logLevel = 'info', reporter } = options.reporting ?? {};
  const report = (severity: RealtimeEvent['level'], message: string) => {
    if (logLevels.indexOf(logLevel) >= logLevels.indexOf(severity)) {
      reporter?.({ level: severity, message });
    }
  };
  const { path: file } = options;
  report(
    'info',
    file ? 'Reading GTFS-Realtime file' : 'Downloading GTFS-Realtime feed',
  );
  const bytes =
    file !== undefined ? await readFeedFile(file) : await downloadFeed(options);
  const feed = decode(bytes);
  const feedType = detectType(feed.entity);
  if (feedType === 'unknown') {
    report('warn', 'The feed has no recognized entity types.');
  }
  return { feed, feedType, report };
}

/** Decode a URL, a local file, or protobuf bytes (including a Node.js Buffer). */
export async function decodeGtfsRealtime(
  input: RealtimeDecodeConfig | Uint8Array,
): Promise<DecodedFeed> {
  if (input instanceof Uint8Array) {
    return decode(input);
  }
  validateOptions(input, 'decode');
  const { feed } = await loadFeed(input);
  return feed;
}
