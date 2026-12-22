import { configError } from './diagnostics/errors.ts';

export const defaults = {
  timeoutMs: 30_000,
  maxDownloadBytes: 64 * 1024 ** 2,
} as const;

export const logLevels = ['silent', 'error', 'warn', 'info'] as const;
export type LogLevel = (typeof logLevels)[number];

export interface RealtimeEvent {
  readonly level: Exclude<LogLevel, 'silent'>;
  readonly message: string;
}

export interface DownloadOptions {
  requestHeaders?: Readonly<Record<string, string>>;
  /** Total download time including redirects. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** Maximum bytes after HTTP decompression. Defaults to 64 MiB. */
  maxDownloadBytes?: number;
}

interface SharedOptions {
  reporting?: {
    level?: LogLevel;
    reporter?: (event: RealtimeEvent) => void;
  };
}

export type RealtimeInput = SharedOptions &
  (
    | ({ url: string; path?: never } & DownloadOptions)
    | {
        path: string;
        url?: never;
        requestHeaders?: never;
        timeoutMs?: never;
        maxDownloadBytes?: never;
      }
  );

// Explicit exclusions also protect callers passing variables instead of literals.
export type RealtimeDecodeConfig = RealtimeInput & {
  output?: never;
  overwrite?: never;
};

interface OutputOptions {
  output?: string;
  overwrite?: boolean;
}

export type RealtimeExportConfig = RealtimeInput & OutputOptions;

export function validateLogLevel(
  logLevel: string,
  optionName = 'reporting.level',
): LogLevel {
  const level = logLevels.find((level) => level === logLevel);
  if (!level) {
    throw configError(
      'Choose silent, error, warn or info for ' + optionName + '.',
    );
  }
  return level;
}

function validateDownloadLimit(
  value: number,
  optionName: string,
  maximum: number,
) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    throw configError(
      `Expected a positive integer up to ${maximum} for ${optionName}.`,
    );
  }
  return value;
}

export function validateTimeoutMs(timeoutMs: number, optionName = 'timeoutMs') {
  return validateDownloadLimit(timeoutMs, optionName, 2_147_483_647);
}

export function validateMaxDownloadBytes(
  maxDownloadBytes: number,
  optionName = 'maxDownloadBytes',
) {
  return validateDownloadLimit(
    maxDownloadBytes,
    optionName,
    Number.MAX_SAFE_INTEGER,
  );
}

function checkOptionKeys(value: unknown, keys: string[], name: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw configError('Expected a ' + name + ' object.');
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      throw configError('Unknown ' + name + ' option: ' + key);
    }
  }
}

export function validateOptions(
  options: RealtimeDecodeConfig | RealtimeExportConfig,
  operation: 'decode' | 'export',
) {
  const keys = [
    'url',
    'path',
    'requestHeaders',
    'timeoutMs',
    'maxDownloadBytes',
    'reporting',
  ];
  if (operation === 'export') {
    keys.push('output', 'overwrite');
  }
  checkOptionKeys(options, keys, 'configuration');
  if ((options.url === undefined) === (options.path === undefined)) {
    throw configError(
      'Choose either url for a feed URL or path for a local file.',
    );
  }
  if (
    options.path !== undefined &&
    (options.requestHeaders !== undefined ||
      options.timeoutMs !== undefined ||
      options.maxDownloadBytes !== undefined)
  ) {
    throw configError(
      'requestHeaders, timeoutMs and maxDownloadBytes require a feed URL.',
    );
  }
  for (const key of ['url', 'path', 'output'] as const) {
    const value = options[key];
    if (value !== undefined && (typeof value !== 'string' || !value.trim())) {
      throw configError('Expected a non-empty string for ' + key + '.');
    }
  }
  if (
    options.overwrite !== undefined &&
    typeof options.overwrite !== 'boolean'
  ) {
    throw configError('overwrite must be a boolean.');
  }
  if (options.reporting !== undefined) {
    checkOptionKeys(options.reporting, ['level', 'reporter'], 'reporting');
    const { level: logLevel, reporter } = options.reporting;
    if (logLevel !== undefined) {
      validateLogLevel(logLevel);
    }
    if (reporter !== undefined && typeof reporter !== 'function') {
      throw configError('reporting.reporter must be a function.');
    }
  }
  const { timeoutMs, maxDownloadBytes } = options;
  if (timeoutMs !== undefined) {
    validateTimeoutMs(timeoutMs);
  }
  if (maxDownloadBytes !== undefined) {
    validateMaxDownloadBytes(maxDownloadBytes);
  }
}
