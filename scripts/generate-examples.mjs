import { exportGtfsRealtime } from '../dist/index.js';

await exportGtfsRealtime({
  path: 'examples/trip-update.pb',
  output: 'examples/trip-update.json',
  overwrite: true,
});
