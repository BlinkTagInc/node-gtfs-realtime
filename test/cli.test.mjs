import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { fixture, serve, tempDirectory } from './helpers.mjs';

const cli = fileURLToPath(
  new URL('../dist/bin/gtfs-realtime.js', import.meta.url),
);
const exec = promisify(execFile);
function run(cwd, ...args) {
  return exec(process.execPath, [cli, ...args], { cwd });
}

test('the CLI accepts help and version but never uses config.json as a feed source', async (t) => {
  const dir = await tempDirectory(t);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ path: fixture }));
  const { stdout: help } = await run(dir, '--help');
  assert.match(
    help,
    /Usage: gtfs-realtime <url> .*\n +gtfs-realtime --file <path>/,
  );
  assert.match(help, /-H, --header/);
  assert.match(help, /-f, --file/);
  assert.match(help, /-o, --output/);
  assert.deepEqual(await run(dir, '-v'), {
    stdout: pkg.version + '\n',
    stderr: '',
  });
  await assert.rejects(run(dir), {
    code: 1,
    stdout: '',
    stderr: /Provide a feed URL or --file/,
  });
});

test('downloads a positional URL with repeated request headers and a silent log level', async (t) => {
  const dir = await tempDirectory(t);
  const bytes = await readFile(fixture);
  let headers;
  const url = await serve(t, (req, res) => {
    headers = req.headers;
    res.end(bytes);
  });
  const result = await run(
    dir,
    url,
    '--header',
    'X-Test: value:123',
    '-H',
    'Authorization:old',
    '-H',
    'authorization:Bearer token',
    '--log-level',
    'silent',
  );
  assert.deepEqual(result, { stdout: '', stderr: '' });
  assert.equal(headers['x-test'], 'value:123');
  assert.equal(headers.authorization, 'Bearer token');
  const [name] = await readdir(dir);
  assert.match(
    name,
    /^gtfs-realtime-trip-updates-\d{4}-\d{2}-\d{2}t\d{6}\.\d{3}z\.json$/,
  );
  assert.equal(
    JSON.parse(await readFile(join(dir, name))).entity[0].id,
    '1001663',
  );
});

test('local exports require explicit replacement and respect the log level', async (t) => {
  const dir = await tempDirectory(t);
  const args = ['-f', fixture, '-o', 'out.json'];
  assert.deepEqual(await run(dir, ...args, '-l', 'silent'), {
    stdout: '',
    stderr: '',
  });
  await assert.rejects(run(dir, ...args), {
    code: 1,
    stdout: '',
    stderr: /File already exists.*--overwrite/,
  });
  const result = await run(dir, ...args, '--overwrite', '-l', 'info');
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /saved as JSON to .*out.json/);
});

test('CLI errors are concise and leave no output', async (t) => {
  const dir = await tempDirectory(t);
  for (const [args, message] of [
    [['-f', ''], /--file/],
    [['-f', fixture, '-o', ' '], /--output/],
    [
      ['https://example.org', '-f', fixture],
      /Choose either a feed URL or --file/,
    ],
    [['https://example.org', 'https://example.com'], /only one feed URL/],
    [['--config', 'config.json'], /Unknown option/],
    [['-c', 'config.json'], /Unknown option/],
    [['--input', fixture], /Unknown option/],
    [
      ['--file', fixture, '--timeout-ms', '100'],
      /--timeout-ms.*require a feed URL/,
    ],
    [
      ['https://example.org', '--timeout-ms', '0'],
      /positive integer.*--timeout-ms/,
    ],
    [
      ['https://example.org', '--timeout-ms', 'abc'],
      /positive integer.*--timeout-ms/,
    ],
    [['https://example.org', '--timeout-ms', '2147483648'], /--timeout-ms/],
    [
      ['https://example.org', '--max-download-bytes', '1.5'],
      /--max-download-bytes/,
    ],
    [['--file', fixture, '--log-level', 'noisy'], /--log-level/],
    [['https://example.org', '--header', 'broken'], /--header "Name: value"/],
    [['--request-header', 'X-Test: value'], /Unknown option/],
    [['--url', 'https://example.org'], /Unknown option/],
  ]) {
    await assert.rejects(run(dir, ...args), {
      code: 1,
      stdout: '',
      stderr: message,
    });
  }
  assert.deepEqual(await readdir(dir), []);
});

test('CLI timeout applies to a stalled HTTP feed before writing output', async (t) => {
  const dir = await tempDirectory(t);
  const url = await serve(t, (_req, res) => {
    res.write('partial');
  });
  await assert.rejects(run(dir, url, '--timeout-ms', '100', '--output', '-'), {
    code: 1,
    stdout: '',
    stderr: /timed out after 100 ms/,
  });
  assert.deepEqual(await readdir(dir), []);
});

test('stdout contains only the JSON feed, with no output file', async (t) => {
  const dir = await tempDirectory(t);
  const result = await run(dir, '--file', fixture, '--output', '-');
  assert.deepEqual(
    JSON.parse(result.stdout),
    JSON.parse(
      await readFile(new URL('../examples/trip-update.json', import.meta.url)),
    ),
  );
  assert.match(result.stderr, /Reading GTFS-Realtime/);
  const silent = await run(
    dir,
    '-f',
    fixture,
    '-o',
    '-',
    '--log-level',
    'silent',
  );
  assert.deepEqual(silent, { stdout: result.stdout, stderr: '' });
  await assert.rejects(run(dir, '--file', 'missing.pb', '--output', '-'), {
    code: 1,
    stdout: '',
    stderr: /Could not read/,
  });
  assert.deepEqual(await readdir(dir), []);
});

test('rejects duplicate options including short aliases and inline values', async (t) => {
  const dir = await tempDirectory(t);
  for (const args of [
    ['-f', fixture, '--file=' + fixture],
    ['--file', fixture, '-o', 'a.json', '--output=b.json'],
    ['--timeout-ms', '100', '--timeout-ms=200'],
    ['--overwrite', '--overwrite'],
    ['--log-level', 'info', '-l', 'silent'],
    ['--max-download-bytes', '5', '--max-download-bytes', '6'],
  ]) {
    await assert.rejects(run(dir, ...args), {
      code: 1,
      stdout: '',
      stderr: /Duplicate option/,
    });
  }
  assert.deepEqual(await readdir(dir), []);
});

test('CLI download limits apply before writing to stdout', async (t) => {
  const dir = await tempDirectory(t);
  const bytes = await readFile(fixture);
  const url = await serve(t, (_req, res) => res.end(bytes));
  await assert.rejects(
    run(dir, url, '--max-download-bytes', '1', '--output', '-'),
    {
      code: 1,
      stdout: '',
      stderr: /--max-download-bytes/,
    },
  );
  const result = await run(
    dir,
    url,
    '--max-download-bytes',
    String(bytes.length),
    '--output',
    '-',
  );
  assert.equal(JSON.parse(result.stdout).entity[0].id, '1001663');
  assert.deepEqual(await readdir(dir), []);
});
