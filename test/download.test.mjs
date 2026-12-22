import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import bindings from 'gtfs-realtime-bindings';
import {
  decodeGtfsRealtime,
  exportGtfsRealtime,
  GtfsErrorCode,
} from '../dist/index.js';
import { fixture, serve, tempDirectory } from './helpers.mjs';

test('decodes a compressed feed larger than the initial buffer at the exact limit', async (t) => {
  const id = 'x'.repeat(150_000);
  const bytes = bindings.transit_realtime.FeedMessage.encode({
    header: { gtfsRealtimeVersion: '2.0' },
    entity: [{ id, alert: {} }],
  }).finish();
  const url = await serve(t, (_req, res) => {
    res.setHeader('Content-Encoding', 'gzip');
    res.end(gzipSync(bytes));
  });
  const feed = await decodeGtfsRealtime({
    url,
    maxDownloadBytes: bytes.byteLength,
  });
  assert.equal(feed.entity[0].id, id);
});

test('limits declared, chunked and decompressed bytes before replacing output', async (t) => {
  const bytes = await readFile(fixture);
  const origin = await serve(t, (req, res) => {
    if (req.url === '/declared') {
      res.writeHead(200, { 'Content-Length': 64 * 1024 ** 2 + 1 });
      res.flushHeaders();
    } else if (req.url === '/gzip') {
      res.setHeader('Content-Encoding', 'gzip');
      res.end(gzipSync(Buffer.alloc(4096)));
    } else if (req.url === '/chunked') {
      res.write(bytes.subarray(0, 5));
      res.end(bytes.subarray(5));
    } else {
      res.end(bytes);
    }
  });
  const output = join(await tempDirectory(t), 'previous.json');
  await writeFile(output, 'previous');
  for (const [route, options, maximum] of [
    ['/declared', {}, 64 * 1024 ** 2],
    ['/gzip', { maxDownloadBytes: 256 }, 256],
    ['/chunked', { maxDownloadBytes: bytes.length - 1 }, bytes.length - 1],
    ['/', { maxDownloadBytes: bytes.length - 1 }, bytes.length - 1],
  ]) {
    await assert.rejects(
      exportGtfsRealtime({
        url: origin + route,
        output,
        overwrite: true,
        timeoutMs: 2000,
        ...options,
      }),
      (error) => {
        assert.equal(error.code, GtfsErrorCode.DOWNLOAD_TOO_LARGE);
        assert.equal(error.details.maximum, maximum);
        assert.ok(error.details.actual > maximum);
        return true;
      },
    );
  }
  assert.equal(await readFile(output, 'utf8'), 'previous');
  const feed = await decodeGtfsRealtime({
    url: origin + '/chunked',
    maxDownloadBytes: bytes.length,
  });
  assert.equal(feed.entity[0].id, '1001663');
});

test('redirects, network failures and stalled response bodies have distinct codes', async (t) => {
  const origin = await serve(t, (req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'file:///tmp/feed.pb' });
      res.end();
    } else if (req.url === '/timeout') {
      res.write('partial');
    } else {
      req.socket.destroy();
    }
  });
  await assert.rejects(decodeGtfsRealtime({ url: origin + '/redirect' }), {
    code: 'GTFS_DOWNLOAD_REDIRECT_REJECTED',
  });
  await assert.rejects(
    decodeGtfsRealtime({ url: origin + '/timeout', timeoutMs: 100 }),
    { code: 'GTFS_DOWNLOAD_TIMEOUT' },
  );
  await assert.rejects(decodeGtfsRealtime({ url: origin }), {
    code: 'GTFS_DOWNLOAD_FAILED',
  });
});
