import type { transit_realtime as rt } from 'gtfs-realtime-bindings';

// The bindings expose protobuf input types. JSON uses decimal strings for
// 64-bit values and names for known enums (unknown enum values stay numeric).
type LongField =
  'timestamp' | 'time' | 'scheduledTime' | 'start' | 'end' | 'lastModifiedTime';

// Numeric enums have a finite set of numeric literals. Ordinary numbers
// (coordinates, delays, etc.) stay numeric in the JSON representation.
type JsonNumber<T extends number> = `${number}` extends `${T}`
  ? number
  : string | number;

type JsonValue<T> = T extends (infer Item)[]
  ? JsonValue<Item>[]
  : T extends object
    ? JsonMessage<T>
    : T extends number
      ? JsonNumber<T>
      : T;

type JsonMessage<T> = {
  [K in keyof T as Exclude<K, '$unknowns'>]: K extends LongField
    ? string
    : JsonValue<NonNullable<T[K]>>;
};

export type DecodedEntity = JsonMessage<rt.IFeedEntity>;

export interface DecodedFeed {
  header: JsonMessage<rt.IFeedHeader>;
  entity: DecodedEntity[];
}
