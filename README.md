# node-GTFS-Realtime

<p align="center"><img src="docs/images/node-gtfs-realtime-logo.svg" alt="node-GTFS-Realtime logo" width="140"></p>

Convert a [GTFS-Realtime](https://gtfs.org/documentation/realtime/reference/) protobuf message into readable JSON.

Transit agencies share live updates in a format designed for computers. This library turns those updates into text you can open and search to see how late a bus is running, where a train is, or which routes a service alert affects.

Save the results as a JSON file or use them directly in JavaScript.

Working with **static GTFS**? Use [node-GTFS](https://github.com/BlinkTagInc/node-gtfs) to quickly parse a transit agency’s schedule and look up routes, stops, and scheduled arrival times.

[Example protobuf](examples/trip-update.pb) · [Decoded JSON](examples/trip-update.json)

## Quick start

Use Node.js 24.22.3 or later. Run this command to download [BART’s live trip updates](https://www.bart.gov/schedules/developers/gtfs-realtime).

```sh
npx gtfs-realtime https://api.bart.gov/gtfsrt/tripupdate.aspx
```

The command saves a JSON file in the current directory. Here’s an excerpt from a trip updates feed.

```json
{
  "entity": [
    {
      "id": "1965484",
      "tripUpdate": {
        "trip": { "tripId": "1965484", "routeId": "4" },
        "stopTimeUpdate": [
          {
            "stopId": "S20-1",
            "arrival": { "delay": 584, "time": "1797932993" },
            "departure": { "delay": 584, "time": "1797933011" }
          }
        ]
      }
    }
  ]
}
```

Generated filenames use lowercase, hyphenated feed types and a UTC timestamp, for example `gtfs-realtime-trip-updates-2022-05-28t002330.164z.json`. Explicit output paths keep their original case.

To try a local file, install the package and convert its sample feed to `trip.json`.

```sh
npm install gtfs-realtime
npx gtfs-realtime --file node_modules/gtfs-realtime/examples/trip-update.pb --output trip.json
```

The bindings preserve 64-bit timestamps as decimal strings and use names for known enum values.

## Command line

Pass one HTTP or HTTPS feed URL directly, or use `-f` or `--file` for a local protobuf file. Each command processes one feed.

```sh
npx gtfs-realtime https://agency.example.com/vehicles \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/x-protobuf" \
  --timeout-ms 10000 \
  --output ./downloads/vehicles.json

npx gtfs-realtime --file ./snapshot.pb --output ./snapshot.json --overwrite
npx gtfs-realtime -f ./snapshot.pb -o - | jq '.entity | length'
```

| Option                        | Effect                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `-f, --file <path>`           | Decode a saved binary feed.                                                               |
| `-H, --header <name:value>`   | Set an HTTP request header. Repeat for additional headers.                                |
| `--timeout-ms <n>`            | Set the total HTTP timeout in milliseconds, including redirects. Defaults to 30,000.      |
| `--max-download-bytes <n>`    | Limit the decompressed download size. Defaults to 64 MiB.                                 |
| `-o, --output <path>`         | Choose a file or use `-` to write JSON to stdout. Missing parent directories are created. |
| `--overwrite`                 | Allow replacing an existing output file. The source file is always protected.             |
| `-l, --log-level <level>`     | Set the message threshold to `silent`, `error`, `warn` or `info` (default).               |
| `-h, --help`, `-v, --version` | Print help or the installed version.                                                      |

By default, the CLI refuses to replace an existing file. With `-o -` or `--output -`, the CLI sends only JSON to stdout and creates no output file. Progress and warnings go to stderr. A failed command prints one error to stderr and exits with status 1, even with `--log-level silent`.

The following options require a feed URL.

- `-H` or `--header` is the only repeatable option. Header names are case-insensitive. If a name appears more than once, the last value wins. Redirects to a different origin drop custom headers. HTTPS downloads reject redirects to HTTP.
- `--timeout-ms` accepts an integer from 1 to 2,147,483,647. The timeout covers the entire download.
- `--max-download-bytes` accepts a positive safe integer. An oversized response stops the download and leaves any existing output untouched.

## JavaScript and TypeScript

Use `decodeGtfsRealtime()` to get a plain JavaScript object without writing a file. Pass an options object with either `path` for a local file or `url` for an HTTP or HTTPS feed. You can also pass a `Uint8Array` or Node.js `Buffer` directly. Paths resolve from the current working directory and support `~/`. The result matches the exported JSON. An empty feed has `entity: []`.

```js
import { readFile } from 'node:fs/promises';
import { decodeGtfsRealtime } from 'gtfs-realtime';

const feed = await decodeGtfsRealtime({ path: './snapshot.pb' });
for (const entity of feed.entity) {
  console.log(entity.id, entity.tripUpdate?.trip.tripId);
}

// If you already have the bytes, pass them directly.
const bytes = await readFile('./snapshot.pb');
const snapshot = await decodeGtfsRealtime(bytes);
```

Use `exportGtfsRealtime()` to save JSON and get the absolute file path, detected feed type and entity count. Only this function accepts `output` and `overwrite`. The library treats `output` as a file path. The `-` shortcut for stdout is CLI-only. The exporter rejects destinations that point to the input file, even with `overwrite: true`.

```js
import { exportGtfsRealtime } from 'gtfs-realtime';

const { output, feedType, entityCount } = await exportGtfsRealtime({
  url: 'https://agency.example.com/tripupdates',
  requestHeaders: { Authorization: `Bearer ${process.env.TOKEN}` },
  output: './downloads/trips.json',
});

console.log(output, feedType, entityCount);
```

For HTTP feeds, both functions accept `requestHeaders` as an object of header names and string values, `timeoutMs` (default 30,000 ms including redirects) and `maxDownloadBytes` (default 64 MiB after decompression). Keep credentials out of version control.

Both functions reject on failure and are quiet by default. Pass `reporting: { reporter: ({ message }) => console.error(message) }` for progress and warnings. Use `reporting.level` to filter messages.

The detected type is `tripUpdates`, `vehiclePositions`, `alerts`, `shapes`, `stops` or `tripModifications`. A feed with several kinds is `mixed`. A feed without recognized entities is `unknown`. Entity fields in the JSON retain their original names, such as `tripUpdate` and `vehicle`.

TypeScript users can import `RealtimeDecodeConfig`, `DecodedFeed` and `DecodedEntity` for decoding, `RealtimeExportConfig` and `RealtimeExportResult` for exporting, and `RealtimeEvent`, `FeedType` and `LogLevel` for shared types. The entity types follow the bindings schema with JSON representations for timestamps and enums.

## Handling errors

Use `isGtfsError()` and `GtfsErrorCode` to handle library failures. A `GtfsError` has a stable `code`, an optional HTTP `statusCode` and optional `details`.

```js
import { decodeGtfsRealtime, GtfsErrorCode, isGtfsError } from 'gtfs-realtime';

try {
  const feed = await decodeGtfsRealtime({
    url: 'https://agency.example.com/alerts',
  });
  console.log(feed.entity.length);
} catch (error) {
  if (isGtfsError(error) && error.code === GtfsErrorCode.DOWNLOAD_HTTP_FAILED) {
    console.error('Feed returned HTTP', error.statusCode);
  } else {
    throw error;
  }
}
```

| `GtfsErrorCode` member                                                  | Meaning                                                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `CONFIG_INVALID`                                                        | Invalid or incompatible options.                                                                                         |
| `SOURCE_READ_FAILED`                                                    | The local file could not be read.                                                                                        |
| `DOWNLOAD_FAILED`, `DOWNLOAD_HTTP_FAILED`, `DOWNLOAD_REDIRECT_REJECTED` | Network failure, unsuccessful HTTP status or disallowed redirect.                                                        |
| `DOWNLOAD_TIMEOUT`, `DOWNLOAD_TOO_LARGE`                                | The request exceeded the time or size limit. For size failures, `details.maximum` and `details.actual` give byte counts. |
| `REALTIME_PROTOBUF_INVALID`                                             | The feed could not be decoded.                                                                                           |
| `EXPORT_OUTPUT_EXISTS`, `EXPORT_INPUT_CONFLICT`, `EXPORT_WRITE_FAILED`  | The destination exists, refers to the source file or could not be written.                                               |

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [MIT license](LICENSE.txt)
