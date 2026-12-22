#!/usr/bin/env node
import { run } from '../cli/run.ts';
import { GtfsErrorCode, isGtfsError } from '../diagnostics/errors.ts';

try {
  await run(process.argv.slice(2));
} catch (error) {
  let message = error instanceof Error ? error.message : String(error);
  if (isGtfsError(error)) {
    if (error.code === GtfsErrorCode.DOWNLOAD_TOO_LARGE) {
      message += ' Adjust the limit with --max-download-bytes.';
    } else if (error.code === GtfsErrorCode.EXPORT_OUTPUT_EXISTS) {
      message += '. Use --overwrite to replace it.';
    }
  }
  console.error(message);
  process.exitCode = 1;
}
