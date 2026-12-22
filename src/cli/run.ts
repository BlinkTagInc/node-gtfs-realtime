import { parseArgs } from 'node:util';
import pkg from '../../package.json' with { type: 'json' };
import {
  defaults,
  validateLogLevel,
  validateMaxDownloadBytes,
  validateTimeoutMs,
  type RealtimeExportConfig,
} from '../options.ts';
import { loadFeed } from '../realtime/feed.ts';
import { exportGtfsRealtime } from '../export.ts';

const help = `Usage: gtfs-realtime <url> [options]
       gtfs-realtime --file <path> [options]

  url                           Download a GTFS-Realtime feed over HTTP or HTTPS

  -f, --file <path>             Read a local protobuf feed
  -H, --header <name:value>     Set an HTTP request header (repeatable)
      --timeout-ms <n>          Total HTTP timeout in milliseconds (default: ${defaults.timeoutMs})
      --max-download-bytes <n>  Limit decompressed HTTP data (default: ${defaults.maxDownloadBytes / 1024 ** 2} MiB)
  -o, --output <path>           Write JSON to a file or use - for stdout
      --overwrite               Replace an existing file
  -l, --log-level <level>       silent, error, warn, info (default)
  -h, --help                    Show help
  -v, --version                 Print version

Example: gtfs-realtime https://agency.example.com/tripupdates -H "Authorization: Bearer <token>"`;

function parseHeaders(headers: string[]) {
  const parsed = new Headers();
  for (const header of headers) {
    const colon = header.indexOf(':');
    if (colon <= 0) {
      throw new Error('Expected --header "Name: value".');
    }
    try {
      parsed.set(header.slice(0, colon).trim(), header.slice(colon + 1).trim());
    } catch (cause) {
      throw new Error('Expected --header "Name: value".', { cause });
    }
  }
  return Object.fromEntries(parsed);
}

export async function run(args: string[]) {
  const { values, tokens, positionals } = parseArgs({
    allowPositionals: true,
    tokens: true,
    args,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      file: { type: 'string', short: 'f' },
      header: { type: 'string', short: 'H', multiple: true },
      'timeout-ms': { type: 'string' },
      'max-download-bytes': { type: 'string' },
      output: { type: 'string', short: 'o' },
      overwrite: { type: 'boolean' },
      'log-level': { type: 'string', short: 'l' },
    },
  });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'option' || token.name === 'header') {
      continue;
    }
    if (seen.has(token.name)) {
      throw new Error('Duplicate option --' + token.name + '.');
    }
    seen.add(token.name);
  }
  if (values.help || values.version) {
    console.log(values.help ? help : pkg.version);
    return;
  }
  if (positionals.length > 1) {
    throw new Error('Provide only one feed URL.');
  }
  const [url] = positionals;
  const {
    file,
    header: headers,
    'timeout-ms': timeoutMs,
    'max-download-bytes': maxDownloadBytes,
    'log-level': logLevel = 'info',
    output,
    overwrite,
  } = values;

  let options: RealtimeExportConfig;
  if (url !== undefined) {
    if (file !== undefined) {
      throw new Error('Choose either a feed URL or --file.');
    }
    if (!url.trim()) {
      throw new Error('Expected an HTTP or HTTPS feed URL.');
    }
    options = { url };
    if (headers) {
      options.requestHeaders = parseHeaders(headers);
    }
    if (timeoutMs !== undefined) {
      options.timeoutMs = validateTimeoutMs(Number(timeoutMs), '--timeout-ms');
    }
    if (maxDownloadBytes !== undefined) {
      options.maxDownloadBytes = validateMaxDownloadBytes(
        Number(maxDownloadBytes),
        '--max-download-bytes',
      );
    }
  } else {
    if (!file?.trim()) {
      throw new Error('Provide a feed URL or --file <path>. See --help.');
    }
    if (headers || timeoutMs !== undefined || maxDownloadBytes !== undefined) {
      throw new Error(
        '--header, --timeout-ms and --max-download-bytes require a feed URL.',
      );
    }
    options = { path: file };
  }
  if (output !== undefined) {
    if (!output.trim()) {
      throw new Error('Provide a path or - for --output.');
    }
    options.output = output;
  }
  if (overwrite) {
    options.overwrite = true;
  }
  options.reporting = {
    level: validateLogLevel(logLevel, '--log-level'),
    reporter: ({ message }) => console.error(message),
  };
  if (output === '-') {
    const { feed } = await loadFeed(options);
    process.stdout.write(JSON.stringify(feed, null, 2) + '\n');
    return;
  }
  await exportGtfsRealtime(options);
}
