import {
  decodeGtfsRealtime,
  exportGtfsRealtime,
  GtfsErrorCode,
  isGtfsError,
  type DecodedFeed,
  type DecodedEntity,
  type RealtimeExportConfig,
  type RealtimeDecodeConfig,
  type RealtimeExportResult,
} from 'gtfs-realtime';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const path = './node_modules/gtfs-realtime/examples/trip-update.pb';
const input: RealtimeDecodeConfig = { path };
const before = await readdir('.');
const feed: DecodedFeed = await decodeGtfsRealtime(input);
assert.deepEqual(await readdir('.'), before);
assert.equal(feed.header.timestamp, '1653701655');
const entity: DecodedEntity = feed.entity[0];
const tripId: string | undefined = entity.tripUpdate?.trip.tripId;
const time: string | undefined =
  entity.tripUpdate?.stopTimeUpdate?.[0].arrival?.time;
const relationship: string | number | undefined =
  entity.tripUpdate?.trip.scheduleRelationship;
const latitude: number | undefined = entity.vehicle?.position?.latitude;
const alert: string | undefined =
  entity.alert?.headerText?.translation?.[0].text;
const stop: string | undefined = entity.stop?.stopId;
const shape: string | undefined = entity.shape?.encodedPolyline;
const modified: string | undefined =
  entity.tripModifications?.modifications?.[0].lastModifiedTime;
assert.equal(tripId, '1001663');
assert.equal(time, '1653701754');
assert.equal(relationship, 'SCHEDULED');
assert.ok(
  [latitude, alert, stop, shape, modified].every(
    (value) => value === undefined,
  ),
);
assert.deepEqual(await decodeGtfsRealtime(await readFile(path)), feed);
await assert.rejects(
  decodeGtfsRealtime(new Uint8Array()),
  (error: unknown) =>
    isGtfsError(error) &&
    error.code === GtfsErrorCode.REALTIME_PROTOBUF_INVALID,
);
const config: RealtimeExportConfig = { ...input, output: 'api.json' };
const result: RealtimeExportResult = await exportGtfsRealtime(config);
assert.equal(result.feedType, 'tripUpdates');
assert.equal(result.entityCount, 1);

// Compile these cases against the declarations installed from the tarball.
const url = 'https://example.org/feed';
const remote: RealtimeExportConfig = {
  url,
  maxDownloadBytes: 1024,
  requestHeaders: { Authorization: 'Bearer token' },
};
// @ts-expect-error A source is required.
const _missing: RealtimeExportConfig = {};
// @ts-expect-error A feed cannot have two sources.
const _both: RealtimeExportConfig = { ...remote, path };
// @ts-expect-error Decoding also requires a source.
const _empty: RealtimeDecodeConfig = {};
// @ts-expect-error Decode from a URL or file exclusively.
const _ambiguous: RealtimeDecodeConfig = { url, path };
// @ts-expect-error Local files cannot use HTTP settings.
const _localHeaders: RealtimeExportConfig = { path, requestHeaders: {} };
// @ts-expect-error Only export writes a file.
const _invalidOutput: RealtimeDecodeConfig = { path, output: 'unused' };
// @ts-expect-error An existing variable with export options cannot be decoded.
const _invalidVariable: RealtimeDecodeConfig = config;
// @ts-expect-error An overwrite flag alone is also export-only.
const _invalidOverwrite: RealtimeDecodeConfig = { ...input, overwrite: false };
// @ts-expect-error Download limits apply only to URLs.
const _localLimit: RealtimeDecodeConfig = { path, maxDownloadBytes: 5 };
// @ts-expect-error Entity fields must follow the GTFS-Realtime schema.
const _invalidField = entity.tripUpdate?.trip.missing;
// @ts-expect-error Protobuf longs are decimal strings.
const _numericTime: number | undefined = entity.tripUpdate?.timestamp;
