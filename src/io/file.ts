import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { GtfsError, GtfsErrorCode } from '../diagnostics/errors.ts';

export function resolveFilePath(file: string) {
  return resolve(file.replace(/^~(?=\/|$)/, () => homedir()));
}

export async function readFeedFile(file: string) {
  try {
    return await readFile(resolveFilePath(file));
  } catch (cause) {
    throw new GtfsError('Could not read GTFS-Realtime file: ' + file, {
      code: GtfsErrorCode.SOURCE_READ_FAILED,
      cause,
    });
  }
}
