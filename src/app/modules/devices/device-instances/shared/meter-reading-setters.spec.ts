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

import {
    DeviceTypeContentVariableModel,
    DeviceTypeFunctionModel,
    DeviceTypeInteractionEnum,
    DeviceTypeServiceModel
} from '../../../metadata/device-types-overview/shared/device-type.model';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { findMeterReadingSetters, METER_PULSE_FACTOR_ATTRIBUTE, METER_READING_ATTRIBUTE, MeterReadingDetectionInput } from './meter-reading-setters';

const FLOAT = 'https://schema.org/Float';
const STRUCT = 'https://schema.org/StructuredValue';

// the traversal does not use the injected services, so the prototype is enough to call it
const valuePaths = (root: DeviceTypeContentVariableModel) =>
    DeviceTypeService.prototype.getValuePathsAndContentVariables.call(DeviceTypeService.prototype, root);

const fn = (id: string, conceptId: string): DeviceTypeFunctionModel =>
    ({ id, name: id, display_name: id, description: '', rdf_type: '', concept_id: conceptId });
const leaf = (name: string, functionId: string, aspectIds: string[], characteristicId = 'char:m3', type = FLOAT): DeviceTypeContentVariableModel =>
    ({ name, type, function_id: functionId, aspect_ids: aspectIds, characteristic_id: characteristicId, is_void: false, serialization_options: [] });
const root = (name: string, subs: DeviceTypeContentVariableModel[]): DeviceTypeContentVariableModel =>
    ({ name, type: STRUCT, sub_content_variables: subs, is_void: false, serialization_options: [] });
const service = (id: string, interaction: DeviceTypeInteractionEnum, inputs: DeviceTypeContentVariableModel[], outputs: DeviceTypeContentVariableModel[], attributes: { key: string; value: string; origin: string }[] = []): DeviceTypeServiceModel =>
    ({
        id, local_id: id, name: id, description: '', protocol_id: 'p', interaction, attributes,
        inputs: inputs.map(variable => ({ id: 'in', content_variable: variable, content_variable_raw: '', serialization: 'json', protocol_segment_id: 's' })),
        outputs: outputs.map(variable => ({ id: 'out', content_variable: variable, content_variable_raw: '', serialization: 'json', protocol_segment_id: 's' })),
    });

describe('findMeterReadingSetters', () => {
    const measuring = [fn('get-volume', 'concept:volume'), fn('get-temperature', 'concept:temperature')];
    const controlling = [fn('set-volume', 'concept:volume'), fn('set-temperature', 'concept:temperature')];
    const characteristics = [{ id: 'char:m3', name: 'm3', display_unit: 'm³', type: FLOAT }];
    const gasAspects = ['aspect:gas', 'aspect:consumption', 'aspect:reading'];
    const marked = [{ key: METER_READING_ATTRIBUTE, value: 'true', origin: 'device-type' }];

    const sensor = (aspects = gasAspects, functionId = 'get-volume') => service('SENSOR', DeviceTypeInteractionEnum.Event, [],
        [root('GAS', [leaf('Value', functionId, aspects)])]);
    const setReading = (functionId = 'set-volume', interaction = DeviceTypeInteractionEnum.Request, attributes = marked) =>
        service('GasStand', interaction, [leaf('value', functionId, gasAspects)], [], attributes);

    function detect(services: DeviceTypeServiceModel[]) {
        const input: MeterReadingDetectionInput = {
            deviceType: { services }, measuringFunctions: measuring, controllingFunctions: controlling,
            characteristics, valuePaths,
        };
        return findMeterReadingSetters(input);
    }

    it('pairs a marked request service that sets a volume with the event value of the same concept', () => {
        const setters = detect([sensor(), setReading()]);

        expect(setters.length).toBe(1);
        expect(setters[0].setService.id).toBe('GasStand');
        expect(setters[0].functionId).toBe('set-volume');
        expect(setters[0].aspectIds).toEqual(gasAspects);
        expect(setters[0].readService.id).toBe('SENSOR');
        expect(setters[0].readPath).toBe('GAS.Value');
        expect(setters[0].characteristicId).toBe('char:m3');
        expect(setters[0].unit).toBe('m³');
    });

    it('accepts a marked event+request service, and the attribute value in any case', () => {
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.EventAndRequest)]).length).toBe(1);
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.Request, [{ ...marked[0], value: 'True' }])]).length).toBe(1);
    });

    it('finds nothing for the same service without the attribute, with another value or another key', () => {
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.Request, [])])).toEqual([]);
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.Request, [{ ...marked[0], value: 'false' }])])).toEqual([]);
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.Request, [{ ...marked[0], key: 'Senergy/meter-reading' }])])).toEqual([]);
    });

    it('finds nothing when the attribute is on the read service instead of the set service', () => {
        const markedSensor = service('SENSOR', DeviceTypeInteractionEnum.Event, [], [root('GAS', [leaf('Value', 'get-volume', gasAspects)])], marked);

        expect(detect([markedSensor, setReading('set-volume', DeviceTypeInteractionEnum.Request, [])])).toEqual([]);
    });

    it('does not need an aspect on the read value', () => {
        expect(detect([sensor([]), setReading()]).length).toBe(1);
    });

    it('finds nothing when the controlling function belongs to another concept', () => {
        expect(detect([sensor(), setReading('set-temperature')])).toEqual([]);
    });

    it('does not take the output of a request-only service for the reading', () => {
        const requestOnly = service('SENSOR', DeviceTypeInteractionEnum.Request, [], [root('GAS', [leaf('Value', 'get-volume', gasAspects)])]);

        expect(detect([requestOnly, setReading()])).toEqual([]);
        expect(detect([{ ...requestOnly, interaction: DeviceTypeInteractionEnum.EventAndRequest }, setReading()]).length).toBe(1);
    });

    it('marks a setter with an Integer input as integer only', () => {
        const integer = service('GasStand', DeviceTypeInteractionEnum.Request, [leaf('value', 'set-volume', gasAspects, 'char:m3', 'https://schema.org/Integer')], [], marked);

        expect(detect([sensor(), integer])[0].integerOnly).toBeTrue();
        expect(detect([sensor(), setReading()])[0].integerOnly).toBeFalse();
    });

    it('finds nothing when no event service reports a value of the concept', () => {
        expect(detect([sensor(gasAspects, 'get-temperature'), setReading()])).toEqual([]);
    });

    it('finds nothing when the service with the controlling function only sends events', () => {
        expect(detect([sensor(), setReading('set-volume', DeviceTypeInteractionEnum.Event)])).toEqual([]);
    });

    it('finds nothing when the input is a structure with two numeric leaves', () => {
        const two = service('Two', DeviceTypeInteractionEnum.Request,
            [root('in', [leaf('a', 'set-volume', gasAspects), leaf('b', 'set-volume', gasAspects)])], [], marked);
        expect(detect([sensor(), two])).toEqual([]);
    });

    it('finds nothing when the input is not numeric', () => {
        const text = service('Text', DeviceTypeInteractionEnum.Request,
            [leaf('value', 'set-volume', gasAspects, 'char:m3', 'https://schema.org/Text')], [], marked);
        expect(detect([sensor(), text])).toEqual([]);
    });

    it('prefers the read value whose aspects overlap most with the input, the first on a tie', () => {
        const other = service('OTHER', DeviceTypeInteractionEnum.Event, [],
            [root('B', [leaf('Value', 'get-volume', ['aspect:consumption'], 'char:other')])]);
        const better = service('BETTER', DeviceTypeInteractionEnum.Event, [], [root('C', [leaf('Value', 'get-volume', gasAspects, 'char:best')])]);
        const tie = service('TIE', DeviceTypeInteractionEnum.Event, [], [root('D', [leaf('Value', 'get-volume', gasAspects, 'char:tie')])]);

        expect(detect([other, better, tie, setReading()])[0].readService.id).toBe('BETTER');
        expect(detect([other, setReading()])[0].readService.id).toBe('OTHER');
    });

    describe('pulse factor', () => {
        const INTEGER = 'https://schema.org/Integer';
        const factorMeasuring = [...measuring, fn('get-constant', 'concept:constant')];
        const factorControlling = [...controlling, fn('set-constant', 'concept:constant')];
        const factorAttribute = [{ key: METER_PULSE_FACTOR_ATTRIBUTE, value: 'true', origin: 'device-type' }];
        const sensorWithFactor = (constantFunction = 'get-constant') => service('SENSOR', DeviceTypeInteractionEnum.Event, [],
            [root('GAS', [leaf('Value', 'get-volume', gasAspects), leaf('Teiler', constantFunction, ['aspect:gas'], 'char:imp', INTEGER)])]);
        const setFactor = (attributes = factorAttribute) =>
            service('GasTeiler', DeviceTypeInteractionEnum.Request, [leaf('value', 'set-constant', ['aspect:gas'], 'char:imp', INTEGER)], [], attributes);

        function detectFactor(services: DeviceTypeServiceModel[]) {
            return findMeterReadingSetters({
                deviceType: { services }, measuringFunctions: factorMeasuring, controllingFunctions: factorControlling,
                characteristics: [...characteristics, { id: 'char:imp', name: 'imp', display_unit: 'imp/m³', type: INTEGER }], valuePaths,
            });
        }

        it('finds the reading setter first and the pulse factor setter second', () => {
            const setters = detectFactor([sensorWithFactor(), setFactor(), setReading()]);

            expect(setters.map(s => s.kind)).toEqual(['reading', 'pulse-factor']);
            expect(setters[0].readPath).toBe('GAS.Value');
            expect(setters[1].setService.id).toBe('GasTeiler');
            expect(setters[1].functionId).toBe('set-constant');
            expect(setters[1].readPath).toBe('GAS.Teiler');
            expect(setters[1].characteristicId).toBe('char:imp');
            expect(setters[1].unit).toBe('imp/m³');
            expect(setters[1].integerOnly).toBeTrue();
        });

        it('skips a service that carries both attributes', () => {
            expect(detectFactor([sensorWithFactor(), setFactor([...factorAttribute, ...marked])])).toEqual([]);
        });

        it('finds nothing when no event value is measured for the concept of the factor', () => {
            expect(detectFactor([sensorWithFactor('get-temperature'), setFactor()])).toEqual([]);
        });
    });
});
