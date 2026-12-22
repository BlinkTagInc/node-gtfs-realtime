import { validateOptions, type RealtimeExportConfig } from './options.ts';
import { resolveFilePath } from './io/file.ts';
import { writeOutput } from './io/output.ts';
import { loadFeed, type FeedType } from './realtime/feed.ts';

export interface RealtimeExportResult {
  output: string;
  feedType: FeedType;
  entityCount: number;
}

function defaultOutputFilename(feedType: FeedType) {
  const type = feedType.replace(/[A-Z]/g, '-$&');
  const timestamp = new Date().toISOString().replaceAll(':', '');
  return `gtfs-realtime-${type}-${timestamp}.json`.toLowerCase();
}

/** Write one decoded feed to a JSON file and return its path and summary. */
export async function exportGtfsRealtime(
  config: RealtimeExportConfig,
): Promise<RealtimeExportResult> {
  validateOptions(config, 'export');
  const { feed, feedType, report } = await loadFeed(config);
  const output = resolveFilePath(
    config.output ?? defaultOutputFilename(feedType),
  );
  await writeOutput(
    output,
    JSON.stringify(feed, null, 2) + '\n',
    config.overwrite ?? false,
    config.path,
  );
  report('info', 'GTFS-Realtime saved as JSON to ' + output);
  return { output, feedType, entityCount: feed.entity.length };
}
