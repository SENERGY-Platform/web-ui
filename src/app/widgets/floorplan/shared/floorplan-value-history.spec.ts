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

import { beforeElement, historyElement, HistoryRange, historyStep, HistoryTarget, valueHistory } from './floorplan-value-history';
import { valueHistoryChart, valueHistoryTooltip } from './floorplan-value-history-chartjs';

const HOUR = 60 * 60 * 1000;
const from = Date.UTC(2026, 11, 22, 12);
const day: HistoryRange = { from, to: from + 24 * HOUR };
const iso = (hours: number) => new Date(from + hours * HOUR).toISOString();
const target: HistoryTarget = {
    deviceGroupId: 'group',
    criteria: { function_id: 'temperature', aspect_id: 'air', device_class_id: '', interaction: 'event', value: { message: 21 } } as HistoryTarget['criteria'],
    characteristicId: 'celsius',
    numeric: true,
};

describe('the request for the history of a value', () => {
    it('averages numbers in buckets that follow the length of the period', () => {
        const element = historyElement(target, day);

        expect(element.groupTime).toBe('5m');
        expect(element.columns[0].groupType).toBe('mean');
        expect(element.columns[0].targetCharacteristicId).toBe('celsius');
        expect(element.time).toEqual({ start: iso(0), end: iso(24) });
        expect(historyStep({ from, to: from + 30 * 24 * HOUR }, true)?.text).toBe('3h');
    });

    it('takes the last value of a bucket for a state, which cannot be averaged', () => {
        expect(historyElement({ ...target, numeric: false }, day).columns[0].groupType).toBe('last');
    });

    it('asks for every value of a short period', () => {
        const element = historyElement(target, { from, to: from + HOUR });

        expect(element.groupTime).toBeUndefined();
        expect(element.columns[0].groupType).toBeUndefined();
    });

    it('leaves out the value the widget keeps on its criteria', () => {
        expect('value' in (historyElement(target, day).columns[0].criteria as object)).toBeFalse();
    });

    it('orders by time for the newest value before the period', () => {
        const element = beforeElement(target, day);

        expect(element.limit).toBe(1);
        expect(element.orderColumnIndex).toBe(0);
        expect(element.orderDirection).toBe('desc');
        expect(element.time?.end).toBe(iso(0));
    });
});

describe('valueHistory', () => {
    it('draws numbers oldest first, one line per device, without empty buckets', () => {
        const history = valueHistory([
            { deviceId: 'a', serviceId: 's', data: [[[iso(2), 22], [iso(1), null], [iso(-0.01), 20]]] },
            { deviceId: 'b', serviceId: 's', data: [[[iso(3), 18]]] },
        ], null, day, day.to);

        expect(history.states).toBeUndefined();
        expect(history.lines).toEqual([
            { deviceId: 'a', points: [{ x: from, y: 20 }, { x: from + 2 * HOUR, y: 22 }] },
            { deviceId: 'b', points: [{ x: from + 3 * HOUR, y: 18 }] },
        ]);
    });

    it('carries a state in from before the period and on to its end', () => {
        const history = valueHistory([{ deviceId: 'a', data: [[[iso(5), true]]] }], [{ deviceId: 'a', data: [[[iso(-50), false]]] }], day, day.to + HOUR);

        expect(history.states).toEqual(['Off', 'On']);
        expect(history.lines[0].points).toEqual([{ x: from, y: 0 }, { x: from + 5 * HOUR, y: 1 }, { x: day.to, y: 1 }]);
    });

    it('does not carry a state into the future', () => {
        const history = valueHistory([{ deviceId: 'a', data: [[[iso(5), true]]] }], null, day, from + 6 * HOUR);

        expect(history.lines[0].points.at(-1)).toEqual({ x: from + 6 * HOUR, y: 1 });
    });

    it('names the texts it draws as states', () => {
        const history = valueHistory([{ deviceId: 'a', data: [[[iso(1), 'heat'], [iso(2), 'cool']]] }], null, day, from + 2 * HOUR);

        expect(history.states).toEqual(['cool', 'heat']);
        expect(history.lines[0].points.map(p => p.y)).toEqual([1, 0]);
    });

    it('knows the newest value before a period without any', () => {
        const history = valueHistory([], [{ deviceId: 'a', data: [[[iso(-3), 19.456]]] }], day, day.to);

        expect(history.lines).toEqual([]);
        expect(history.before).toEqual({ time: from - 3 * HOUR, label: '19.46' });
    });
});

describe('the chart of the history', () => {
    const history = valueHistory([{ deviceId: 'a', data: [[[iso(1), 21.234]]] }], null, day, day.to);

    it('spans the whole period, also where nothing was measured', () => {
        const x = valueHistoryChart(history, ['Kitchen'], '°C', day, () => undefined).options.scales?.['x'];

        expect(x?.min).toBe(day.from);
        expect(x?.max).toBe(day.to);
    });

    it('hands over the period marked by dragging', () => {
        const selected: HistoryRange[] = [];
        const options = valueHistoryChart(history, ['Kitchen'], '°C', day, range => selected.push(range)).options;

        options.plugins?.zoom?.zoom?.onZoomComplete?.({ chart: { scales: { x: { min: from + 10.4, max: from + HOUR } } } } as any);

        expect(options.plugins?.zoom?.zoom?.drag?.enabled).toBeTrue();
        expect(selected).toEqual([{ from: from + 10, to: from + HOUR }]);
    });

    it('names a value with its unit and a state by its name', () => {
        const items = [{ datasetIndex: 0, dataIndex: 0 }] as any;
        const states = valueHistory([{ deviceId: 'a', data: [[[iso(1), true]]] }], null, day, day.to);

        expect(valueHistoryTooltip(history, ['Kitchen'], '°C', items)?.rows?.[0]).toEqual(jasmine.objectContaining({ label: 'Kitchen', value: '21.23 °C' }));
        expect(valueHistoryTooltip(states, ['Kitchen'], '', items)?.rows?.[0].value).toBe('On');
    });
});
