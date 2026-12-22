import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDirectory } from '../helpers.mjs';

test('npm installs the pnpm tarball with working ESM exports, types, CLI and samples', async (t) => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const temp = await tempDirectory(t);
  const pack = JSON.parse(
    execFileSync(
      'pnpm',
      ['pack', '--json', '--pack-destination', temp, '--ignore-scripts'],
      { cwd: root, encoding: 'utf8' },
    ),
  );
  await writeFile(
    join(temp, 'package.json'),
    '{"private":true,"type":"module"}',
  );
  execFileSync(
    'npm',
    ['install', '--engine-strict', '--no-audit', '--no-fund', pack.filename],
    { cwd: temp, stdio: 'inherit' },
  );
  const installed = join(temp, 'node_modules', 'gtfs-realtime');
  for (const file of ['LICENSE.txt', 'CITATION.cff', 'dist/index.d.ts']) {
    assert.ok((await readFile(join(installed, file))).length);
  }
  const options = { cwd: temp, encoding: 'utf8' };
  await copyFile(
    new URL('./consumer.mts', import.meta.url),
    join(temp, 'consumer.mts'),
  );
  execFileSync(
    join(root, 'node_modules/.bin/tsc'),
    [
      '--noEmit',
      '--module',
      'nodenext',
      '--strict',
      '--exactOptionalPropertyTypes',
      '--typeRoots',
      join(root, 'node_modules/@types'),
      '--types',
      'node',
      'consumer.mts',
    ],
    options,
  );
  execFileSync(process.execPath, ['consumer.mts'], options);
  const cli = join(temp, 'node_modules/.bin/gtfs-realtime');
  const file = 'node_modules/gtfs-realtime/examples/trip-update.pb';
  assert.equal(
    execFileSync(process.execPath, [cli, '-v'], options).trim(),
    pack.version,
  );
  execFileSync(
    process.execPath,
    [cli, '--file', file, '--output', 'cli.json', '--log-level', 'silent'],
    options,
  );
  const expected = JSON.parse(
    await readFile(join(installed, 'examples/trip-update.json')),
  );
  const stdout = execFileSync(
    process.execPath,
    [cli, '-f', file, '-o', '-', '-l', 'silent'],
    options,
  );
  assert.deepEqual(JSON.parse(stdout), expected);
  for (const output of ['cli.json', 'api.json']) {
    assert.deepEqual(JSON.parse(await readFile(join(temp, output))), expected);
  }
});
