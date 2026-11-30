/*
 * Copyright 2026 InfAI (CC SES)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { DeviceTypeProtocolModel, DeviceTypeServiceModel } from '../../modules/metadata/device-types-overview/shared/device-type.model';

/** Type of a content variable that holds text; the only type a plain-text segment can fill. */
const TEXT_TYPE = 'https://schema.org/Text';

/** Key of the event payload that carries the time the connector assigned to the event. */
export const EVENT_TIMESTAMP_KEY = 'timestamp_rfc3339nano';

export type EventValue = string | number | boolean;

export interface DecodedDeviceEvent {
    /** The time of the event: `timestamp_rfc3339nano` of the payload, else the time it was received. */
    time: Date;
    /** Raw value per output path; a path without an entry is not updated by this event. */
    values: Map<string, EventValue>;
}

/**
 * Decodes one event of the platform broker the way the platform-connector-lib does before it writes to Kafka and
 * Timescale (`unmarshalMsg`): the payload is an object with one key per protocol segment name holding the raw
 * segment as a string; each output reads the segment of its protocol segment id.
 *
 * - json: the segment is parsed, the rest of the path walks into the result.
 * - plain-text: the segment is the value as it is. The connector keeps it a string and rejects it for any content
 *   variable that is not Text, so only a Text output gets a value; a number or boolean would never reach Timescale.
 * - xml and unknown serializations are not decoded: their paths are not updated live.
 *
 * A missing segment, a parse error, a value that is not a plain number, string or boolean (object, array, null)
 * and a path the segment has no entry for give no value.
 *
 * `outputPaths` holds the paths of `service.outputs[i]` at index i, as DeviceTypeService.getValuePathsAndContentVariables
 * returns them; the first segment of a path is the name of the output's top-level content variable.
 */
export function decodeDeviceEvent(
    service: Pick<DeviceTypeServiceModel, 'outputs'>,
    protocol: Pick<DeviceTypeProtocolModel, 'protocol_segments'> | undefined,
    outputPaths: string[][],
    payload: unknown,
    receivedAt: Date,
): DecodedDeviceEvent {
    const values = new Map<string, EventValue>();
    const time = eventTime(payload, receivedAt);
    if (!isRecord(payload) || protocol === undefined) {
        return { time, values };
    }
    (service.outputs ?? []).forEach((output, outputIndex) => {
        const root = output.content_variable?.name;
        if (!root) {
            return; // the connector skips an output without a name
        }
        const segmentName = protocol.protocol_segments?.find(s => s.id === output.protocol_segment_id)?.name;
        const raw = segmentName === undefined || !Object.hasOwn(payload, segmentName) ? undefined : payload[segmentName];
        if (typeof raw !== 'string') {
            return;
        }
        let decoded: unknown;
        if (output.serialization === 'json') {
            try {
                decoded = JSON.parse(raw);
            } catch {
                return;
            }
        } else if (output.serialization === 'plain-text' && output.content_variable.type === TEXT_TYPE) {
            decoded = raw;
        } else {
            return;
        }
        (outputPaths[outputIndex] ?? []).forEach(path => {
            const rest = pathBelow(path, root);
            const value = rest === undefined ? undefined : walk(decoded, rest);
            if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
                values.set(path, value);
            }
        });
    });
    return { time, values };
}

/** The names below the root in `path`: [] for the root itself, undefined for a path of another root. */
function pathBelow(path: string, root: string): string[] | undefined {
    if (path === root) {
        return [];
    }
    return path.startsWith(root + '.') ? path.slice(root.length + 1).split('.') : undefined;
}

function walk(value: unknown, names: string[]): unknown {
    let current = value;
    for (const name of names) {
        if (Array.isArray(current)) {
            current = /^\d+$/.test(name) ? current[Number(name)] : undefined;
        } else if (isRecord(current)) {
            current = Object.hasOwn(current, name) ? current[name] : undefined;
        } else {
            return undefined;
        }
    }
    return current;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The payload's `timestamp_rfc3339nano`, else `receivedAt`. */
function eventTime(payload: unknown, receivedAt: Date): Date {
    const stamp = isRecord(payload) ? payload[EVENT_TIMESTAMP_KEY] : undefined;
    return (typeof stamp === 'string' ? parseTimestamp(stamp) : undefined) ?? receivedAt;
}

/**
 * An RFC 3339 time with up to nanoseconds, as the connector and Timescale write it. Date parses at most milliseconds
 * portably, so the further digits are cut off. Undefined for text that is no time.
 */
export function parseTimestamp(text: string): Date | undefined {
    const parsed = new Date(text.replace(/(\.\d{3})\d+/, '$1'));
    return Number.isNaN(parsed.valueOf()) ? undefined : parsed;
}
