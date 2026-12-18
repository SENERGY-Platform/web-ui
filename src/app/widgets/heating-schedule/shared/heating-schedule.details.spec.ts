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

import { parseHeatingPlan } from './heating-schedule.plan';
import { DeviceTypeModel } from 'src/app/modules/metadata/device-types-overview/shared/device-type.model';
import {
    AIR_ASPECT,
    BATTERY_FUNCTION,
    BINARY_STATE_FUNCTION,
    BOOLEAN_CHARACTERISTIC,
    CELSIUS_CHARACTERISTIC,
    HEATING_ASPECT,
    HeatingDeviceValues,
    PERCENT_CHARACTERISTIC,
    READING_ASPECT,
    TARGET_ASPECT,
    TEMPERATURE_FUNCTION,
    batteryText,
    detailRows,
    instanceStatus,
    lowBatteries,
    manualOverride,
    manualLineText,
    manualStart,
    matchValueSources,
    parseManualStage,
    meanRoom,
    readCommands,
    setPointReports,
    valuesFromResponses,
    zoneHeating,
    zoneSentence,
} from './heating-schedule.details';

const variable = (functionId: string, aspectIds: string[], sub: unknown[] = []) => ({ function_id: functionId, aspect_ids: aspectIds, sub_content_variables: sub, is_void: false, serialization_options: [] });
const service = (id: string, ...variables: unknown[]) => ({ id, outputs: variables.map((content_variable) => ({ content_variable })) });
const deviceType = (...services: unknown[]) => ({ id: 'dt', services } as unknown as DeviceTypeModel);

describe('heating schedule device details', () => {
    describe('value sources', () => {
        it('tells room and target apart by aspect, searches nested variables and takes the first match', () => {
            const type = deviceType(
                service('s-other', variable('urn:other', [])),
                service('s-target', variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT])),
                service('s-temp',
                    variable('', [], [variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT]), variable('', [], [variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT])])]),
                    variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT])),
                service('s-temp2', variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT])),
                service('s-battery', variable(BATTERY_FUNCTION, ['urn:aspect:device'])),
            );

            expect(matchValueSources('d1', type)).toEqual([
                { deviceId: 'd1', kind: 'room', serviceId: 's-temp', aspectIds: [AIR_ASPECT, READING_ASPECT] },
                { deviceId: 'd1', kind: 'target', serviceId: 's-target', aspectIds: [TARGET_ASPECT] },
                { deviceId: 'd1', kind: 'battery', serviceId: 's-battery', aspectIds: ['urn:aspect:device'] },
            ]);
        });

        it('leaves out what the type does not deliver, and the battery aspect when the variable has none', () => {
            const type = deviceType(service('s1', variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT])), service('s2', variable(BATTERY_FUNCTION, [])));

            expect(matchValueSources('d1', type)).toEqual([
                { deviceId: 'd1', kind: 'target', serviceId: 's1', aspectIds: [TARGET_ASPECT] },
                { deviceId: 'd1', kind: 'battery', serviceId: 's2' },
            ]);
        });

        it('picks the room variable by Air and Reading even when the set point variable comes first', () => {
            const setPoint = variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT, AIR_ASPECT, 'urn:aspect:indoor']);
            const room = variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, 'urn:aspect:indoor', READING_ASPECT]);
            const sources = matchValueSources('d1', deviceType(service('get', setPoint, room)));

            expect(sources).toEqual([
                { deviceId: 'd1', kind: 'room', serviceId: 'get', aspectIds: [AIR_ASPECT, READING_ASPECT] },
                { deviceId: 'd1', kind: 'target', serviceId: 'get', aspectIds: [TARGET_ASPECT] },
            ]);
            expect(readCommands(sources).map((c) => c.aspect_ids)).toEqual([[AIR_ASPECT, READING_ASPECT], [TARGET_ASPECT]]);

            const split = matchValueSources('d1', deviceType(service('set', setPoint), service('get', setPoint, room)));
            expect(split.map((s) => [s.kind, s.serviceId])).toEqual([['room', 'get'], ['target', 'set']]);
        });

        it('names the column of a Celsius set point by the path of its variable, and none otherwise', () => {
            const setPoint = (characteristic: string | undefined) => ({
                ...variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT]), name: 'occupied_heating_setpoint', characteristic_id: characteristic,
            });
            const nested = (inner: unknown) => ({ name: 'value', type: 'https://schema.org/StructuredValue', sub_content_variables: [inner], is_void: false, serialization_options: [] });
            const target = (type: unknown) => matchValueSources('d1', type as DeviceTypeModel).find((source) => source.kind === 'target');

            expect(target(deviceType(service('s1', nested(setPoint(CELSIUS_CHARACTERISTIC)))))?.columnName).toBe('value.occupied_heating_setpoint');
            expect(target(deviceType(service('s1', setPoint(CELSIUS_CHARACTERISTIC))))?.columnName).toBe('occupied_heating_setpoint');
            expect(target(deviceType(service('s1', nested(setPoint('urn:kelvin')))))?.columnName).toBeUndefined();
            expect(target(deviceType(service('s1', nested(setPoint(undefined)))))?.columnName).toBeUndefined();
        });

        it('builds one read command per source with the characteristic', () => {
            const commands = readCommands([
                { deviceId: 'd1', kind: 'room', serviceId: 's1', aspectIds: [AIR_ASPECT, READING_ASPECT] },
                { deviceId: 'd1', kind: 'battery', serviceId: 's2' },
            ]);

            expect(commands).toEqual([
                { function_id: TEMPERATURE_FUNCTION, device_id: 'd1', service_id: 's1', aspect_ids: [AIR_ASPECT, READING_ASPECT], characteristic_id: CELSIUS_CHARACTERISTIC },
                { function_id: BATTERY_FUNCTION, device_id: 'd1', service_id: 's2', characteristic_id: PERCENT_CHARACTERISTIC },
            ]);
        });

        it('reads numbers, also as text, and drops entries that are not 200 or not numeric', () => {
            const sources = [
                { deviceId: 'd1', kind: 'room' as const, serviceId: 's' },
                { deviceId: 'd1', kind: 'target' as const, serviceId: 's' },
                { deviceId: 'd1', kind: 'battery' as const, serviceId: 's' },
                { deviceId: 'd2', kind: 'room' as const, serviceId: 's' },
                { deviceId: 'd3', kind: 'room' as const, serviceId: 's' },
            ];
            const values = valuesFromResponses(sources, [
                { status_code: 200, message: 21.5 },
                { status_code: 500, message: 22 },
                { status_code: 200, message: '80' },
                { status_code: 200, message: 'n/a' },
                { status_code: 200, message: null },
            ]);

            expect(values.get('d1')).toEqual({ room: 21.5, battery: 80 });
            expect(values.has('d2')).toBeFalse();
            expect(values.has('d3')).toBeFalse();
        });

        it('reads a list of exactly one element as that element and any other list as unavailable', () => {
            const sources = ['d1', 'd2', 'd3', 'd4', 'd5'].map((deviceId) => ({ deviceId, kind: 'room' as const, serviceId: 's' }));
            const values = valuesFromResponses(sources, [
                { status_code: 200, message: [18.2] },
                { status_code: 200, message: ['19'] },
                { status_code: 200, message: [] },
                { status_code: 200, message: [18, 19] },
                { status_code: 200, message: [['x']] },
            ]);

            expect(values.get('d1')).toEqual({ room: 18.2 });
            expect(values.get('d2')).toEqual({ room: 19 });
            expect(values.has('d3')).toBeFalse();
            expect(values.has('d4')).toBeFalse();
            expect(values.has('d5')).toBeFalse();
        });
    });

    describe('heating state', () => {
        it('matches the heating state by function and aspect and reads it as Boolean', () => {
            const type = deviceType(service('s1', variable(BINARY_STATE_FUNCTION, ['urn:aspect:other']), variable(BINARY_STATE_FUNCTION, [HEATING_ASPECT])));
            const sources = matchValueSources('d1', type);

            expect(sources).toEqual([{ deviceId: 'd1', kind: 'heating', serviceId: 's1', aspectIds: [HEATING_ASPECT] }]);
            expect(readCommands(sources)).toEqual([
                { function_id: BINARY_STATE_FUNCTION, device_id: 'd1', service_id: 's1', aspect_ids: [HEATING_ASPECT], characteristic_id: BOOLEAN_CHARACTERISTIC },
            ]);
            expect(matchValueSources('d1', deviceType(service('s1', variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT]))))).toEqual([
                { deviceId: 'd1', kind: 'target', serviceId: 's1', aspectIds: [TARGET_ASPECT] },
            ]);
        });

        it('reads true and false, also as the single element of a list, and nothing else', () => {
            const sources = ['d1', 'd2', 'd3', 'd4', 'd5'].map((deviceId) => ({ deviceId, kind: 'heating' as const, serviceId: 's' }));
            const values = valuesFromResponses(sources, [
                { status_code: 200, message: [true] },
                { status_code: 200, message: [false] },
                { status_code: 200, message: true },
                { status_code: 200, message: [1] },
                { status_code: 200, message: 'true' },
            ]);

            expect(values.get('d1')).toEqual({ heating: true });
            expect(values.get('d2')).toEqual({ heating: false });
            expect(values.get('d3')).toEqual({ heating: true });
            expect(values.has('d4')).toBeFalse();
            expect(values.has('d5')).toBeFalse();
        });

        it('heats a zone when at least one thermostat reports true', () => {
            const values = new Map<string, HeatingDeviceValues>([['a', { heating: false }], ['b', { heating: true }], ['c', { room: 20 }]]);

            expect(zoneHeating(['a', 'b'], values)).toBeTrue();
            expect(zoneHeating(['a', 'c', 'x'], values)).toBeFalse();
            expect(zoneHeating([], values)).toBeFalse();
        });
    });

    describe('zone values', () => {
        const values = new Map<string, HeatingDeviceValues>([
            ['a', { room: 21, battery: 20 }],
            ['b', { room: 22.5, battery: 21 }],
            ['c', { target: 23, battery: 5.4 }],
        ]);

        it('averages the rooms that report one to one decimal and says null without any', () => {
            expect(meanRoom(['a', 'b', 'c'], values)).toBe(21.8);
            expect(meanRoom(['c'], values)).toBeNull();
            expect(meanRoom([], values)).toBeNull();
        });

        it('names thermostats at or below 20 percent only', () => {
            const devices = ['a', 'b', 'c', 'd'].map((deviceId) => ({ deviceId, label: 'T' + deviceId }));

            expect(lowBatteries(devices, values)).toEqual([{ label: 'Ta', percent: 20 }, { label: 'Tc', percent: 5 }]);
        });
    });

    describe('manual override', () => {
        const now = Date.parse('2026-11-10T20:00:00Z');
        const switched = (minutesAgo: number) => ({ at: now - minutesAgo * 60000, temperature: 21 });
        const point = (...targets: number[]) => new Map<string, HeatingDeviceValues>(targets.map((target, i) => ['d' + i, { target }]));
        const ids = ['d0', 'd1', 'd2'];

        it('needs a set point at least 0.5 degrees off, compared exactly', () => {
            expect(manualOverride(21, ids, point(21.4), now, null)).toBeNull();
            expect(manualOverride(21, ids, point(21.5), now, null)).toEqual({ temperature: 21.5 });
            expect(manualOverride(20.8, ids, point(21.3), now, null)).toEqual({ temperature: 21.3 });
            expect(manualOverride(21, ids, point(20.5), now, null)).toEqual({ temperature: 20.5 });
        });

        it('waits more than 10 minutes after the last switch', () => {
            expect(manualOverride(21, ids, point(23), now, switched(10))).toBeNull();
            expect(manualOverride(21, ids, point(23), now, switched(11))).toEqual({ temperature: 23 });
            expect(manualOverride(21, ids, point(23), now, null)).toEqual({ temperature: 23 });
        });

        it('leaves the value out when the deviating devices differ and ignores devices without a set point', () => {
            expect(manualOverride(21, ids, point(23, 24), now, null)).toEqual({ temperature: null });
            expect(manualOverride(21, ids, point(23, 23, 21), now, null)).toEqual({ temperature: 23 });
            expect(manualOverride(21, ['x'], point(23), now, null)).toBeNull();
        });

        it('words the line with the way back to the plan as available', () => {
            const next = { at: Date.parse('2026-11-10T21:00:00Z'), temperature: 17 };

            expect(manualLineText({ temperature: 23 }, next, now)).toBe('Set by hand, back to plan at 22:00');
            expect(manualLineText({ temperature: null }, next, now)).toBe('Thermostats set by hand, back to plan at 22:00');
            expect(manualLineText({ temperature: 23 }, null, now)).toBe('Set by hand');
            expect(manualLineText({ temperature: null }, null, now)).toBe('Thermostats set by hand');
        });
    });

    describe('manual stage', () => {
        const at = (text: string) => Date.parse(text);
        const plan = parseHeatingPlan('{"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"06:00","to":"22:00","temperature":20}]}', 17);
        const report = (time: string, value: number) => ({ at: at(time), value });
        const now = at('2026-11-10T13:00:00Z');
        const override = { temperature: 23 };
        const next = { at: at('2026-11-10T21:00:00Z'), temperature: 17 };

        it('reads the stage from the widget data and takes next for anything missing or unknown', () => {
            expect(parseManualStage({ manual: 'enforce' })).toEqual({ kind: 'enforce' });
            expect(parseManualStage({ manual: '60' })).toEqual({ kind: 'minutes', minutes: 60 });
            expect(parseManualStage({ manual: ' 240 ', warmup_mode: 'plan' })).toEqual({ kind: 'minutes', minutes: 240 });
            expect(parseManualStage({ manual: 90 })).toEqual({ kind: 'minutes', minutes: 90 });
            for (const data of [{}, { manual: '' }, { manual: 'next' }, { manual: '0' }, { manual: '-5' }, { manual: '1.5' }, { manual: 'soon' }, { manual: null }, null, undefined, 'x']) {
                expect(parseManualStage(data)).toEqual({ kind: 'next' });
            }
        });

        it('reads history rows oldest first and skips unreadable ones', () => {
            expect(setPointReports([['2026-11-10T12:10:00Z', 23], ['2026-11-10T12:00:00Z', 21], ['x', 1], ['2026-11-10T12:20:00Z', null], null])).toEqual([
                { at: at('2026-11-10T12:00:00Z'), value: 21 },
                { at: at('2026-11-10T12:10:00Z'), value: 23 },
            ]);
            expect(setPointReports(null)).toEqual([]);
        });

        it('starts the change at the earliest trailing run of deviating reports over all thermostats', () => {
            const first = [report('2026-11-10T11:00:00Z', 20), report('2026-11-10T12:00:00Z', 23), report('2026-11-10T12:10:00Z', 23)];
            const second = [report('2026-11-10T11:30:00Z', 20), report('2026-11-10T11:50:00Z', 22), report('2026-11-10T12:30:00Z', 22)];

            expect(manualStart(plan, [first, second])).toBe(at('2026-11-10T11:50:00Z'));
            expect(manualStart(plan, [first])).toBe(at('2026-11-10T12:00:00Z'));
        });

        it('ignores a run that ended, compares each report with the plan of its own time and needs 0.5 degrees', () => {
            const ended = [report('2026-11-10T12:00:00Z', 23), report('2026-11-10T12:30:00Z', 20)];
            // 21:30 UTC is 22:30 in Berlin, where the plan is 17: the 17 matches, the 20 before it does not
            const overSwitch = [report('2026-11-10T20:30:00Z', 17), report('2026-11-10T21:30:00Z', 17)];
            const small = [report('2026-11-10T12:00:00Z', 20.4)];

            expect(manualStart(plan, [ended])).toBeNull();
            expect(manualStart(plan, [overSwitch])).toBeNull();
            expect(manualStart(plan, [small])).toBeNull();
            expect(manualStart(plan, [[report('2026-11-10T12:00:00Z', 20.5)]])).toBe(at('2026-11-10T12:00:00Z'));
            expect(manualStart(plan, [])).toBeNull();
        });

        it('holds for the minutes from the start, but not past the next switch', () => {
            const stage = { kind: 'minutes' as const, minutes: 60 };

            expect(manualLineText(override, next, now, stage, at('2026-11-10T12:35:00Z'))).toBe('Set by hand, back to plan at 14:35');
            expect(manualLineText(override, next, now, { kind: 'minutes', minutes: 600 }, at('2026-11-10T12:35:00Z'))).toBe('Set by hand, back to plan at 22:00');
            expect(manualLineText(override, null, now, stage, at('2026-11-10T12:35:00Z'))).toBe('Set by hand, back to plan at 14:35');
        });

        it('says the plan is being set back once the time is up', () => {
            const stage = { kind: 'minutes' as const, minutes: 60 };

            expect(manualLineText(override, next, now, stage, at('2026-11-10T11:30:00Z'))).toBe('Set by hand, being set back to plan');
            expect(manualLineText(override, next, now, stage, now - 60 * 60000)).toBe('Set by hand, being set back to plan');
        });

        it('falls back to the next switch as the latest without a start', () => {
            const stage = { kind: 'minutes' as const, minutes: 60 };

            expect(manualLineText(override, next, now, stage, null)).toBe('Set by hand, back to plan by 22:00 at the latest');
            expect(manualLineText({ temperature: null }, null, now, stage, null)).toBe('Thermostats set by hand');
        });

        it('tells that the plan is sent again within a minute when enforced, and keeps the old line for next', () => {
            expect(manualLineText(override, next, now, { kind: 'enforce' })).toBe('Set by hand, the plan sets it back within a minute');
            expect(manualLineText({ temperature: null }, null, now, { kind: 'enforce' })).toBe('Thermostats set by hand, the plan sets it back within a minute');
            expect(manualLineText(override, next, now, { kind: 'next' }, at('2026-11-10T12:35:00Z'))).toBe('Set by hand, back to plan at 22:00');
        });
    });

    describe('zone sentence', () => {
        it('says what the zone does, in the order no reading, heating, reached, idle', () => {
            expect(zoneSentence(null, 22, null, true)).toEqual({ state: 'unknown', text: 'No room temperature, plan 22 °C' });
            expect(zoneSentence(20, 22, null, true)).toEqual({ state: 'heating', text: 'Heating to 22 °C' });
            expect(zoneSentence(21.5, 22, null, false)).toEqual({ state: 'reached', text: 'Target 22 °C reached' });
            expect(zoneSentence(20, 22, null, false)).toEqual({ state: 'idle', text: 'Target 22 °C' });
        });

        it('takes the common set point of a manual override as target and the plan when the devices differ', () => {
            expect(zoneSentence(20, 22, { temperature: 23 }, true).text).toBe('Heating to 23 °C');
            expect(zoneSentence(23, 22, { temperature: 23 }, false).text).toBe('Target 23 °C reached');
            expect(zoneSentence(20, 22, { temperature: null }, false).text).toBe('Target 22 °C');
        });

        it('counts a distance of exactly 0.5 degrees as reached, also where floats drift', () => {
            expect(zoneSentence(21.5, 22, null, false).state).toBe('reached');
            expect(zoneSentence(22.5, 22, null, false).state).toBe('reached');
            expect(zoneSentence(21.4, 22, null, false).state).toBe('idle');
            expect(zoneSentence(22.3, 21.8, null, false).state).toBe('reached');
        });
    });

    describe('detail rows', () => {
        const now = Date.parse('2026-11-10T20:00:00Z');
        const devices = [{ deviceId: 'a', label: 'Hall' }, { deviceId: 'b', label: 'Bath' }, { deviceId: 'c', label: 'Loft' }];
        const values = new Map<string, HeatingDeviceValues>([['a', { room: 20.8, target: 23 }], ['b', { target: 19 }], ['c', { room: 21 }]]);

        it('lists the plan, the next switch and one row per thermostat with what is missing named', () => {
            const next = { at: Date.parse('2026-11-10T21:00:00Z'), temperature: 17 };

            expect(detailRows(21, next, now, devices, values)).toEqual([
                { label: 'Plan now', value: '21 °C' },
                { label: 'Next', value: '17 °C at 22:00' },
                { label: 'Hall', value: '20.8 °C, set to 23 °C' },
                { label: 'Bath', value: 'no temperature, set to 19 °C' },
                { label: 'Loft', value: '21 °C' },
            ]);
        });

        it('leaves the next row out without a next switch and names a thermostat that reported nothing', () => {
            expect(detailRows(21, null, now, [{ deviceId: 'x', label: 'Gone' }], values)).toEqual([
                { label: 'Plan now', value: '21 °C' },
                { label: 'Gone', value: 'no temperature' },
            ]);
        });
    });

    describe('battery text', () => {
        it('names the thermostat and the level', () => {
            expect(batteryText({ label: 'Hall', percent: 12 })).toBe('Hall battery 12 %');
        });
    });

    describe('instance status', () => {
        it('lets an error win, then not ready, else running', () => {
            expect(instanceStatus({ ready: true, error: 'boom' })).toEqual({ kind: 'error', text: 'boom', title: null });
            expect(instanceStatus({ ready: false, error: 'boom' }).kind).toBe('error');
            expect(instanceStatus({ ready: false, error: null })).toEqual({ kind: 'starting', text: 'Starting', title: null });
            expect(instanceStatus({ ready: true })).toEqual({ kind: 'running', text: 'On', title: null });
        });

        it('shortens a long error and keeps the full text as title', () => {
            const long = 'x'.repeat(100);
            const status = instanceStatus({ ready: false, error: long });

            expect(status.text.length).toBeLessThan(long.length);
            expect(status.text.endsWith('…')).toBeTrue();
            expect(status.title).toBe(long);
        });
    });
});
