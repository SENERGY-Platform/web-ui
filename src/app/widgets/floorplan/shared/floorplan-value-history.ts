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

import { DeviceGroupCriteriaModel } from 'src/app/modules/devices/device-groups/shared/device-groups.model';
import type { QueriesRequestV2ElementTimescaleModel } from '../../shared/export-data.model';
import { EPOCH_START } from './floorplan-history';
import { stateLabel, valueText } from './floorplan-markers';

/** A period in ms since the epoch. */
export interface HistoryRange {
    from: number;
    to: number;
}

export interface HistoryPreset {
    label: string;
    millis: number;
}

/** What the history is asked for. */
export interface HistoryTarget {
    deviceGroupId: string;
    criteria: DeviceGroupCriteriaModel;
    /** the characteristic the widget shows the value in, which its unit belongs to */
    characteristicId?: string;
    /** only numbers can be averaged */
    numeric: boolean;
}

/** One line of the chart, a device of the group. */
export interface HistoryLine {
    deviceId: string;
    points: { x: number; y: number }[];
}

export interface ValueHistory {
    lines: HistoryLine[];
    /** the names of the states the y values stand for; undefined for a measured number */
    states?: string[];
    /** the newest value before the period, which explains an empty chart */
    before?: { time: number; label: string };
}

export interface HistoryAnswer {
    deviceId?: string;
    serviceId?: string;
    data: any[][][];
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const historyPresets: HistoryPreset[] = [
    { label: '1h', millis: HOUR },
    { label: '6h', millis: 6 * HOUR },
    { label: '24h', millis: DAY },
    { label: '7d', millis: 7 * DAY },
    { label: '30d', millis: 30 * DAY },
];
export const defaultHistoryPreset = historyPresets[2];

/** Below this a selection on the chart holds next to nothing, and the axis has no finer labels. */
export const shortestHistoryRange = MINUTE;

const steps: { text: string; name: string; millis: number }[] = [
    { text: '10s', name: '10 seconds', millis: 10 * 1000 },
    { text: '30s', name: '30 seconds', millis: 30 * 1000 },
    { text: '1m', name: 'minute', millis: MINUTE },
    { text: '5m', name: '5 minutes', millis: 5 * MINUTE },
    { text: '15m', name: '15 minutes', millis: 15 * MINUTE },
    { text: '30m', name: '30 minutes', millis: 30 * MINUTE },
    { text: '1h', name: 'hour', millis: HOUR },
    { text: '3h', name: '3 hours', millis: 3 * HOUR },
    { text: '12h', name: '12 hours', millis: 12 * HOUR },
    { text: '1d', name: 'day', millis: DAY },
];

/**
 * The bucket the values of a period are grouped by, undefined for a period short enough to show every value.
 * States get finer buckets than numbers, because only the last one of a bucket is seen.
 */
export function historyStep(range: HistoryRange, numeric: boolean): { text: string; name: string } | undefined {
    const length = range.to - range.from;
    if (length <= HOUR) {
        return undefined;
    }
    const buckets = numeric ? 400 : 1500;
    return steps.find(s => length / s.millis <= buckets) || steps[steps.length - 1];
}

export function historyElement(target: HistoryTarget, range: HistoryRange): QueriesRequestV2ElementTimescaleModel {
    const step = historyStep(range, target.numeric);
    const time = { start: new Date(range.from).toISOString(), end: new Date(range.to).toISOString() };
    const column = { criteria: plainCriteria(target.criteria), targetCharacteristicId: target.characteristicId };
    if (step === undefined) {
        return { deviceGroupId: target.deviceGroupId, columns: [column], time };
    }
    return { deviceGroupId: target.deviceGroupId, columns: [{ ...column, groupType: target.numeric ? 'mean' : 'last' }], groupTime: step.text, time };
}

/** The newest value before the period: a state lasts until the next one, and a rare sender may have none inside. */
export function beforeElement(target: HistoryTarget, range: HistoryRange): QueriesRequestV2ElementTimescaleModel {
    return {
        deviceGroupId: target.deviceGroupId,
        columns: [{ criteria: plainCriteria(target.criteria), targetCharacteristicId: target.characteristicId }],
        time: { start: EPOCH_START, end: new Date(range.from).toISOString() },
        limit: 1,
        // without the column the wrapper does not order at all and the limit keeps any row
        orderColumnIndex: 0,
        orderDirection: 'desc',
    };
}

/** The criteria without the value the widget keeps on it. */
function plainCriteria(criteria: DeviceGroupCriteriaModel): DeviceGroupCriteriaModel {
    return { function_id: criteria.function_id, aspect_id: criteria.aspect_id, device_class_id: criteria.device_class_id, interaction: criteria.interaction };
}

interface Reading {
    time: number;
    value: number | string | boolean;
}

/** The readings per device and service, oldest first; a list or a structure cannot be drawn and is left out. */
function readings(answers: HistoryAnswer[] | null): Map<string, { deviceId: string; rows: Reading[] }> {
    const result = new Map<string, { deviceId: string; rows: Reading[] }>();
    (answers || []).forEach(answer => {
        const deviceId = answer.deviceId || '';
        const key = deviceId + '|' + (answer.serviceId || '');
        const entry = result.get(key) || { deviceId, rows: [] };
        result.set(key, entry);
        (answer.data || []).forEach(series => (series || []).forEach(row => {
            const time = Date.parse(row?.[0]);
            if (!isNaN(time) && ['number', 'string', 'boolean'].includes(typeof row[1])) {
                entry.rows.push({ time, value: row[1] });
            }
        }));
    });
    result.forEach(entry => entry.rows.sort((a, b) => a.time - b.time));
    return result;
}

function stateName(value: Reading['value']): string {
    return stateLabel(value) ?? valueText(value);
}

/**
 * The answers as lines. Numbers are drawn where they were measured. States hold until the next one, so they
 * start with the state before the period and run to its end, or to now while the period is not over.
 */
export function valueHistory(answers: HistoryAnswer[] | null, before: HistoryAnswer[] | null, range: HistoryRange, now: number): ValueHistory {
    const inside = readings(answers);
    const earlier = readings(before);
    const values = [...inside.values(), ...earlier.values()].flatMap(entry => entry.rows.map(r => r.value));
    const newest = [...earlier.values()].flatMap(entry => entry.rows).sort((a, b) => b.time - a.time)[0];
    const history: ValueHistory = {
        lines: [],
        before: newest === undefined ? undefined : { time: newest.time, label: stateName(newest.value) },
    };
    // a bucket may start before the period
    const clamp = (time: number) => Math.max(time, range.from);
    if (values.every(v => typeof v === 'number')) {
        inside.forEach(({ deviceId, rows }) => {
            if (rows.length > 0) {
                history.lines.push({ deviceId, points: rows.map(r => ({ x: clamp(r.time), y: r.value as number })) });
            }
        });
        return history;
    }
    const names = new Set(values.map(stateName));
    // both states of a switch are named even if only one of them occurred
    const states = [...names].every(n => n === 'On' || n === 'Off') ? ['Off', 'On'] : [...names].sort();
    history.states = states;
    new Set([...inside.keys(), ...earlier.keys()]).forEach(key => {
        const lead = earlier.get(key)?.rows.slice(-1) || [];
        const rows = [...lead, ...(inside.get(key)?.rows || [])];
        if (rows.length === 0) {
            return;
        }
        const points = rows.map(r => ({ x: clamp(r.time), y: states.indexOf(stateName(r.value)) }));
        const end = Math.min(range.to, now);
        if (end > points[points.length - 1].x) {
            points.push({ x: end, y: points[points.length - 1].y });
        }
        history.lines.push({ deviceId: (inside.get(key) || earlier.get(key))!.deviceId, points });
    });
    return history;
}
