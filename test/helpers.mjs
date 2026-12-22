import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const fixture = fileURLToPath(
  new URL('../examples/trip-update.pb', import.meta.url),
);

export async function tempDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'gtfs-realtime-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

export async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return 'http://127.0.0.1:' + server.address().port;
}
