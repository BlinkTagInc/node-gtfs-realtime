import {
  link,
  mkdir,
  mkdtemp,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  GtfsError,
  GtfsErrorCode,
  isGtfsError,
} from '../diagnostics/errors.ts';
import { resolveFilePath } from './file.ts';

async function checkOutputFile(file: string, output: string) {
  // Follow symlinks in both paths and compare file identities, including hard links.
  const destination = await stat(output, { bigint: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      return undefined;
    },
  );
  if (destination) {
    const source = await stat(resolveFilePath(file), { bigint: true });
    if (source.dev === destination.dev && source.ino === destination.ino) {
      throw new GtfsError('Choose an output file different from the input.', {
        code: GtfsErrorCode.EXPORT_INPUT_CONFLICT,
      });
    }
  }
}

// Publish only complete files. An exclusive link also protects against concurrent writers.
export async function writeOutput(
  output: string,
  json: string,
  overwrite: boolean,
  file?: string,
) {
  try {
    const directory = dirname(output);
    await mkdir(directory, { recursive: true });
    const stage = await mkdtemp(join(directory, '.gtfs-realtime-'));
    try {
      const stagedFile = join(stage, 'feed.json');
      await writeFile(stagedFile, json);
      if (file !== undefined) {
        await checkOutputFile(file, output);
      }
      if (overwrite) {
        await rename(stagedFile, output);
      } else {
        await link(stagedFile, output);
      }
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  } catch (cause) {
    if (isGtfsError(cause)) {
      throw cause;
    }
    if (
      !overwrite &&
      (cause as NodeJS.ErrnoException).code === 'EEXIST' &&
      (cause as NodeJS.ErrnoException).syscall === 'link'
    ) {
      throw new GtfsError('File already exists: ' + output, {
        code: GtfsErrorCode.EXPORT_OUTPUT_EXISTS,
        cause,
      });
    }
    throw new GtfsError('Could not write GTFS-Realtime output: ' + output, {
      code: GtfsErrorCode.EXPORT_WRITE_FAILED,
      cause,
    });
  }
}
