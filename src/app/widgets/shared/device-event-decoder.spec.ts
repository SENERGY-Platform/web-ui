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

import { decodeDeviceEvent } from './device-event-decoder';

describe('decodeDeviceEvent', () => {
    const received = new Date('2026-11-27T10:00:00Z');
    const protocol = { protocol_segments: [{ id: 'seg-metrics', name: 'metrics' }, { id: 'seg-state', name: 'state' }] };
    const text = 'https://schema.org/Text';
    const float = 'https://schema.org/Float';

    function service(outputs: { name: string; segment: string; serialization: string; type?: string }[]) {
        return {
            outputs: outputs.map(o => ({
                protocol_segment_id: o.segment,
                serialization: o.serialization,
                content_variable: { name: o.name, type: o.type },
            })),
        } as never;
    }

    it('reads json values by their path below the top-level content variable', () => {
        const payload = {
            metrics: '{"level": 42, "title": "event", "ok": true, "list": [1, 2.5]}',
            timestamp_rfc3339nano: '2026-11-27T12:29:32.635834087+01:00',
        };
        const result = decodeDeviceEvent(service([{ name: 'metrics', segment: 'seg-metrics', serialization: 'json' }]), protocol,
            [['metrics.level', 'metrics.title', 'metrics.ok', 'metrics.list.1', 'metrics.missing']], payload, received);

        expect([...result.values]).toEqual([['metrics.level', 42], ['metrics.title', 'event'], ['metrics.ok', true], ['metrics.list.1', 2.5]]);
    });

    it('takes the event time from timestamp_rfc3339nano, cutting the nanoseconds', () => {
        const result = decodeDeviceEvent(service([]), protocol, [], { timestamp_rfc3339nano: '2026-11-27T12:29:32.635834087+01:00' }, received);

        expect(result.time.toISOString()).toBe('2026-11-27T11:29:32.635Z');
    });

    it('falls back to the receive time without a usable timestamp', () => {
        expect(decodeDeviceEvent(service([]), protocol, [], {}, received).time).toBe(received);
        expect(decodeDeviceEvent(service([]), protocol, [], { timestamp_rfc3339nano: 'yesterday' }, received).time).toBe(received);
        expect(decodeDeviceEvent(service([]), protocol, [], { timestamp_rfc3339nano: 5 }, received).time).toBe(received);
    });

    it('takes a plain-text segment as the string for a Text output', () => {
        const result = decodeDeviceEvent(service([{ name: 'state', segment: 'seg-state', serialization: 'plain-text', type: text }]), protocol,
            [['state']], { state: ' ON ' }, received);

        expect([...result.values]).toEqual([['state', ' ON ']]);
    });

    it('gives no value for a plain-text output that is not Text, as the connector rejects such a message', () => {
        const result = decodeDeviceEvent(service([{ name: 'state', segment: 'seg-state', serialization: 'plain-text', type: float }]), protocol,
            [['state']], { state: '21.5' }, received);

        expect(result.values.size).toBe(0);
    });

    it('does not decode xml or unknown serializations', () => {
        const result = decodeDeviceEvent(service([
            { name: 'a', segment: 'seg-metrics', serialization: 'xml' },
            { name: 'b', segment: 'seg-state', serialization: 'csv' },
        ]), protocol, [['a.x'], ['b']], { metrics: '<a><x>1</x></a>', state: '1' }, received);

        expect(result.values.size).toBe(0);
    });

    it('gives no value for an output whose segment is missing, whose json is broken, or whose value is not scalar', () => {
        const result = decodeDeviceEvent(service([
            { name: 'a', segment: 'seg-metrics', serialization: 'json' },
            { name: 'b', segment: 'seg-state', serialization: 'json' },
            { name: 'c', segment: 'seg-unknown', serialization: 'json' },
        ]), protocol, [['a.obj', 'a.nothing', 'a.num'], ['b.x'], ['c.x']], { metrics: '{"obj": {"x": 1}, "nothing": null, "num": 3}', state: '{broken' }, received);

        expect([...result.values]).toEqual([['a.num', 3]]);
    });

    it('keeps the outputs apart and ignores a segment that is not a string', () => {
        const result = decodeDeviceEvent(service([
            { name: 'metrics', segment: 'seg-metrics', serialization: 'json' },
            { name: 'status', segment: 'seg-state', serialization: 'json' },
        ]), protocol, [['metrics.level'], ['status.code']], { metrics: '{"level": 1}', state: 7 }, received);

        expect([...result.values]).toEqual([['metrics.level', 1]]);
    });

    it('gives no values for a payload that is not an object or without a protocol', () => {
        const s = service([{ name: 'metrics', segment: 'seg-metrics', serialization: 'json' }]);
        expect(decodeDeviceEvent(s, protocol, [['metrics.level']], 'text', received).values.size).toBe(0);
        expect(decodeDeviceEvent(s, undefined, [['metrics.level']], { metrics: '{"level": 1}' }, received).values.size).toBe(0);
    });
});
