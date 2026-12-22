import { defaults, type DownloadOptions } from '../options.ts';
import {
  configError,
  GtfsError,
  GtfsErrorCode,
  isGtfsError,
} from '../diagnostics/errors.ts';

function createHeaders(requestHeaders: DownloadOptions['requestHeaders']) {
  if (
    requestHeaders !== undefined &&
    (!requestHeaders ||
      typeof requestHeaders !== 'object' ||
      Array.isArray(requestHeaders) ||
      Object.values(requestHeaders).some((value) => typeof value !== 'string'))
  ) {
    throw configError(
      'Expected requestHeaders to map header names to strings.',
    );
  }
  try {
    return new Headers(requestHeaders);
  } catch (cause) {
    throw configError('Invalid HTTP header in requestHeaders.', { cause });
  }
}

function checkDownloadSize(downloadBytes: number, maxDownloadBytes: number) {
  if (downloadBytes > maxDownloadBytes) {
    throw new GtfsError(
      'GTFS-Realtime download exceeds the size limit (' +
        maxDownloadBytes +
        ' bytes).',
      {
        code: GtfsErrorCode.DOWNLOAD_TOO_LARGE,
        details: {
          limit: 'maxDownloadBytes',
          maximum: maxDownloadBytes,
          actual: downloadBytes,
        },
      },
    );
  }
}

async function readBoundedResponse(
  response: Response,
  maxDownloadBytes: number,
) {
  const reader = response.body?.getReader();
  try {
    // Content-Length describes the encoded body. Count decoded bytes below too.
    if (!response.headers.has('content-encoding')) {
      checkDownloadSize(
        Number(response.headers.get('content-length')),
        maxDownloadBytes,
      );
    }
    let buffer = new Uint8Array(Math.min(maxDownloadBytes, 64 * 1024));
    let size = 0;
    while (reader) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      const next = size + value.byteLength;
      checkDownloadSize(next, maxDownloadBytes);
      if (next > buffer.length) {
        const grown = new Uint8Array(
          Math.min(maxDownloadBytes, Math.max(next, buffer.length * 2)),
        );
        grown.set(buffer);
        buffer = grown;
      }
      buffer.set(value, size);
      size = next;
    }
    return buffer.subarray(0, size);
  } finally {
    // A failed cancellation should never hide the size or timeout error.
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
  }
}

export async function downloadFeed(options: DownloadOptions & { url: string }) {
  let url = URL.parse(options.url);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw configError('Expected an HTTP or HTTPS feed URL.');
  }
  const {
    timeoutMs = defaults.timeoutMs,
    maxDownloadBytes = defaults.maxDownloadBytes,
  } = options;
  let headers = createHeaders(options.requestHeaders);
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    for (let redirects = 0; redirects <= 20; redirects++) {
      const response = await fetch(url, {
        headers,
        signal,
        redirect: 'manual',
      });
      if (response.ok) {
        return await readBoundedResponse(response, maxDownloadBytes);
      }
      await response.body?.cancel().catch(() => {});
      const location = response.headers.get('location');
      if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
        throw new GtfsError(
          'GTFS-Realtime download failed (HTTP ' + response.status + ').',
          {
            code: GtfsErrorCode.DOWNLOAD_HTTP_FAILED,
            statusCode: response.status,
          },
        );
      }
      const next = URL.parse(location, url);
      if (
        !next ||
        (next.protocol !== 'https:' &&
          !(next.protocol === 'http:' && url.protocol === 'http:'))
      ) {
        throw new GtfsError('Refusing an unsafe or invalid redirect.', {
          code: GtfsErrorCode.DOWNLOAD_REDIRECT_REJECTED,
        });
      }
      if (next.origin !== url.origin) {
        headers = new Headers();
      }
      url = next;
    }
    throw new GtfsError('Too many redirects downloading GTFS-Realtime.', {
      code: GtfsErrorCode.DOWNLOAD_REDIRECT_REJECTED,
    });
  } catch (cause) {
    if (isGtfsError(cause)) {
      throw cause;
    }
    if (signal.aborted) {
      throw new GtfsError(
        'GTFS-Realtime download timed out after ' + timeoutMs + ' ms.',
        {
          code: GtfsErrorCode.DOWNLOAD_TIMEOUT,
          details: { timeoutMs },
          cause,
        },
      );
    }
    throw new GtfsError('GTFS-Realtime download failed.', {
      code: GtfsErrorCode.DOWNLOAD_FAILED,
      cause,
    });
  }
}
