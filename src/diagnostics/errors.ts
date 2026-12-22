// Shared codes use the same names and values as node-GTFS.
export const GtfsErrorCode = {
  CONFIG_INVALID: 'GTFS_CONFIG_INVALID',
  SOURCE_READ_FAILED: 'GTFS_SOURCE_READ_FAILED',
  DOWNLOAD_FAILED: 'GTFS_DOWNLOAD_FAILED',
  DOWNLOAD_HTTP_FAILED: 'GTFS_DOWNLOAD_HTTP_FAILED',
  DOWNLOAD_REDIRECT_REJECTED: 'GTFS_DOWNLOAD_REDIRECT_REJECTED',
  DOWNLOAD_TIMEOUT: 'GTFS_DOWNLOAD_TIMEOUT',
  DOWNLOAD_TOO_LARGE: 'GTFS_DOWNLOAD_TOO_LARGE',
  REALTIME_PROTOBUF_INVALID: 'GTFS_REALTIME_PROTOBUF_INVALID',
  EXPORT_OUTPUT_EXISTS: 'GTFS_EXPORT_OUTPUT_EXISTS',
  EXPORT_INPUT_CONFLICT: 'GTFS_EXPORT_INPUT_CONFLICT',
  EXPORT_WRITE_FAILED: 'GTFS_EXPORT_WRITE_FAILED',
} as const;

export type GtfsErrorCode = (typeof GtfsErrorCode)[keyof typeof GtfsErrorCode];

interface GtfsErrorOptions extends ErrorOptions {
  code: GtfsErrorCode;
  statusCode?: number;
  details?: Readonly<Record<string, unknown>>;
}

export class GtfsError extends Error {
  readonly code: GtfsErrorCode;
  readonly statusCode?: number;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(message: string, options: GtfsErrorOptions) {
    super(message, options);
    this.name = 'GtfsError';
    this.code = options.code;
    if (options.statusCode !== undefined) {
      this.statusCode = options.statusCode;
    }
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

export function isGtfsError(error: unknown): error is GtfsError {
  return error instanceof GtfsError;
}

export function configError(message: string, options?: ErrorOptions) {
  return new GtfsError(message, {
    code: GtfsErrorCode.CONFIG_INVALID,
    ...options,
  });
}
