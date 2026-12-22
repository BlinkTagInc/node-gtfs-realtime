import assert from 'node:assert/strict';
import {
  link,
  mkdir,
  readdir,
  readFile,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import bindings from 'gtfs-realtime-bindings';
import {
  decodeGtfsRealtime,
  exportGtfsRealtime,
  GtfsError,
  GtfsErrorCode,
  isGtfsError,
} from '../dist/index.js';
import example from '../examples/trip-update.json' with { type: 'json' };
import { fixture, serve, tempDirectory } from './helpers.mjs';

test('decoding returns the sample as plain JSON without writing a file', async (t) => {
  const dir = await tempDirectory(t);
  const path = join(dir, 'snapshot.pb');
  await writeFile(path, await readFile(fixture));
  assert.deepEqual(await decodeGtfsRealtime({ path }), example);
  for (const options of [
    { output: join(dir, 'out.json') },
    { overwrite: true },
  ]) {
    await assert.rejects(
      decodeGtfsRealtime({ path, ...options }),
      /Unknown configuration option/,
    );
  }
  await writeFile(path, 'invalid');
  await assert.rejects(decodeGtfsRealtime({ path }), /decode/);
  assert.deepEqual(await readdir(dir), ['snapshot.pb']);
});

test('remote decoding uses requestHeaders and respects reporting.level', async (t) => {
  const bytes = await readFile(fixture);
  let key;
  const url = await serve(t, (req, res) => {
    key = req.headers['x-api-key'];
    res.end(bytes);
  });
  const events = [];
  const feed = await decodeGtfsRealtime({
    url,
    requestHeaders: { 'X-API-Key': 'secret' },
    reporting: { level: 'silent', reporter: (event) => events.push(event) },
  });
  assert.equal(key, 'secret');
  assert.deepEqual(feed, example);
  assert.deepEqual(events, []);
});

test('export writes the sample and reports the result', async (t) => {
  const output = join(await tempDirectory(t), 'nested', 'TripUpdates.json');
  const events = [];
  const result = await exportGtfsRealtime({
    path: fixture,
    output,
    reporting: { reporter: (event) => events.push(event) },
  });
  assert.deepEqual(result, { output, feedType: 'tripUpdates', entityCount: 1 });
  assert.deepEqual(JSON.parse(await readFile(output)), example);
  assert.equal(events.at(-1).level, 'info');
  assert.ok(events.at(-1).message.includes(output));
});

test('detects all supported entity kinds, including vehicles without coordinates and mixed feeds', async (t) => {
  const path = join(await tempDirectory(t), 'feed.pb');
  const { FeedMessage } = bindings.transit_realtime;
  for (const [type, entities] of [
    ['vehiclePositions', [{ vehicle: {} }]],
    ['alerts', [{ alert: {} }, { alert: {} }]],
    ['shapes', [{ shape: { shapeId: 's' } }]],
    ['stops', [{ stop: { stopId: 's' } }]],
    ['tripModifications', [{ tripModifications: {} }]],
    ['mixed', [{ alert: {} }, { vehicle: {} }]],
    ['unknown', [{ isDeleted: true }]],
    ['unknown', []],
  ]) {
    await writeFile(
      path,
      FeedMessage.encode({
        header: { gtfsRealtimeVersion: '2.0' },
        entity: entities.map((entity, id) => ({ id: String(id), ...entity })),
      }).finish(),
    );
    const events = [];
    const result = await exportGtfsRealtime({
      path,
      output: path + '.json',
      overwrite: true,
      reporting: {
        level: 'warn',
        reporter: (event) => events.push(event.level),
      },
    });
    assert.equal(result.feedType, type);
    assert.equal(result.entityCount, entities.length);
    const decoded = await decodeGtfsRealtime({ path });
    assert.deepEqual(JSON.parse(await readFile(result.output)), decoded);
    assert.equal(decoded.entity.length, entities.length);
    assert.deepEqual(events, type === 'unknown' ? ['warn'] : []);
  }
});

test('concurrent writers cannot clobber an existing file and failed decoding preserves it', async (t) => {
  const dir = await tempDirectory(t);
  const output = join(dir, 'feed.json');
  const config = { path: fixture, output };
  const results = await Promise.allSettled([
    exportGtfsRealtime(config),
    exportGtfsRealtime(config),
  ]);
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.match(
    results.find((result) => result.status === 'rejected').reason.message,
    /File already exists/,
  );
  assert.deepEqual(await readdir(dir), ['feed.json']);
  await writeFile(output, 'previous export');
  const path = join(dir, 'input.pb');
  await writeFile(path, 'invalid feed');
  await assert.rejects(
    exportGtfsRealtime({ path, output, overwrite: true }),
    /decode/,
  );
  assert.equal(await readFile(output, 'utf8'), 'previous export');
  await exportGtfsRealtime({ ...config, overwrite: true });
  assert.deepEqual(JSON.parse(await readFile(output)), example);
  await writeFile(path, await readFile(fixture));
  await assert.rejects(
    exportGtfsRealtime({ path, output: path, overwrite: true }),
    /different/,
  );
  assert.deepEqual(await readFile(path), await readFile(fixture));
});

test('validates input and reporting options before any I/O', async () => {
  for (const [options, pattern] of [
    [null, /configuration/],
    [{}, /URL/],
    [{ url: 'https://example.org', path: fixture }, /Choose/],
    [{ url: 'file:///tmp/file' }, /HTTP/],
    [
      { url: 'https://example.org', requestHeaders: { key: 1 } },
      /requestHeaders/,
    ],
    [{ url: 'https://example.org', timeoutMs: 0 }, /timeoutMs/],
    [{ path: fixture, maxDownloadBytes: 42 }, /require a feed URL/],
    ...[0, -1, 2.5, '1', Number.MAX_SAFE_INTEGER + 1].map(
      (maxDownloadBytes) => [
        { url: 'https://example.org', maxDownloadBytes },
        /maxDownloadBytes/,
      ],
    ),
    [{ path: fixture, requestHeaders: {} }, /require a feed URL/],
    [{ path: fixture, output: ' ' }, /output/],
    [{ path: fixture, overwrite: 'false' }, /overwrite/],
    [{ path: fixture, reporting: { level: 'verbose' } }, /level/],
    [{ path: fixture, reporting: { reporter: true } }, /reporter/],
    [{ path: fixture, reporting: { typo: true } }, /Unknown reporting option/],
    [{ path: fixture, typo: true }, /Unknown configuration option/],
  ]) {
    await assert.rejects(exportGtfsRealtime(options), pattern);
    if (!options || !('output' in options || 'overwrite' in options)) {
      await assert.rejects(decodeGtfsRealtime(options), pattern);
    }
  }
});

test('preserves headers for same-origin redirects only and keeps URLs out of reports', async (t) => {
  const bytes = await readFile(fixture);
  const requests = [];
  const other = await serve(t, (request, response) => {
    requests.push(request.headers);
    response.end(bytes);
  });
  const origin = await serve(t, (request, response) => {
    requests.push(request.headers);
    response.writeHead(302, {
      location: request.url.startsWith('/start') ? '/next' : other,
    });
    response.end();
  });
  const events = [];
  const output = join(await tempDirectory(t), 'result.json');
  await exportGtfsRealtime({
    url: origin + '/start?key=secret',
    requestHeaders: { 'x-api-key': 'secret', Authorization: 'Bearer a:b' },
    output,
    reporting: { reporter: (event) => events.push(event) },
  });
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((headers) => headers['x-api-key']),
    ['secret', 'secret', undefined],
  );
  assert.deepEqual(
    requests.map((headers) => headers.authorization),
    ['Bearer a:b', 'Bearer a:b', undefined],
  );
  assert.doesNotMatch(JSON.stringify(events), /secret|Bearer/);
  assert.deepEqual(JSON.parse(await readFile(output)), example);
});

test('HTTP errors and timeouts do not produce output', async (t) => {
  const origin = await serve(t, (req, res) => {
    if (req.url.startsWith('/fail')) {
      res.writeHead(403);
      res.end('private error');
    }
  });
  const dir = await tempDirectory(t);
  const output = join(dir, 'result.json');
  await assert.rejects(
    exportGtfsRealtime({ url: origin + '/fail?key=secret', output }),
    (error) => {
      assert.ok(isGtfsError(error));
      assert.equal(error.statusCode, 403);
      assert.equal(error.code, GtfsErrorCode.DOWNLOAD_HTTP_FAILED);
      assert.match(error.message, /HTTP 403/);
      assert.doesNotMatch(error.message, /private|secret/);
      return true;
    },
  );
  await assert.rejects(
    exportGtfsRealtime({ url: origin, output, timeoutMs: 50 }),
    {
      name: 'GtfsError',
      code: GtfsErrorCode.DOWNLOAD_TIMEOUT,
    },
  );
  assert.deepEqual(await readdir(dir), []);
});

test('decodes Buffers and Uint8Array views without reading outside their range', async () => {
  const bytes = await readFile(fixture);
  const padded = new Uint8Array(bytes.length + 10).fill(255);
  padded.set(bytes, 4);
  assert.deepEqual(await decodeGtfsRealtime(bytes), example);
  assert.deepEqual(
    await decodeGtfsRealtime(padded.subarray(4, 4 + bytes.length)),
    example,
  );
  const empty = bindings.transit_realtime.FeedMessage.encode({
    header: { gtfsRealtimeVersion: '2.0' },
  }).finish();
  assert.deepEqual(await decodeGtfsRealtime(empty), {
    header: { gtfsRealtimeVersion: '2.0' },
    entity: [],
  });
  await assert.rejects(decodeGtfsRealtime(new Uint8Array()), (error) => {
    assert.ok(error instanceof GtfsError);
    assert.equal(error.code, 'GTFS_REALTIME_PROTOBUF_INVALID');
    assert.ok(error.cause instanceof Error);
    return true;
  });
});

test('overwriting through symlinks and hard links never replaces the source', async (t) => {
  const dir = await tempDirectory(t);
  const source = join(dir, 'source');
  const alias = join(dir, 'alias');
  await mkdir(source);
  const path = join(source, 'feed.pb');
  const bytes = await readFile(fixture);
  await writeFile(path, bytes);
  await symlink(source, alias, 'dir');
  const soft = join(dir, 'soft.pb');
  const hard = join(dir, 'hard.pb');
  await symlink(path, soft);
  await link(path, hard);
  for (const [input, output] of [
    [path, join(alias, 'feed.pb')],
    [soft, path],
    [path, soft],
    [path, hard],
  ]) {
    await assert.rejects(
      exportGtfsRealtime({ path: input, output, overwrite: true }),
      { code: GtfsErrorCode.EXPORT_INPUT_CONFLICT },
    );
    assert.deepEqual(await readFile(path), bytes);
  }
  assert.deepEqual(await readdir(source), ['feed.pb']);
});

test('reports stable codes for invalid config, input and output failures', async (t) => {
  const dir = await tempDirectory(t);
  const output = join(dir, 'existing.json');
  await writeFile(output, 'keep');
  assert.equal(isGtfsError(new Error()), false);
  await assert.rejects(decodeGtfsRealtime({}), { code: 'GTFS_CONFIG_INVALID' });
  await assert.rejects(decodeGtfsRealtime({ path: join(dir, 'missing') }), {
    code: 'GTFS_SOURCE_READ_FAILED',
  });
  await assert.rejects(exportGtfsRealtime({ path: fixture, output }), {
    code: 'GTFS_EXPORT_OUTPUT_EXISTS',
  });
  await assert.rejects(
    exportGtfsRealtime({ path: fixture, output: join(output, 'file') }),
    { code: 'GTFS_EXPORT_WRITE_FAILED' },
  );
  assert.equal(await readFile(output, 'utf8'), 'keep');
});
