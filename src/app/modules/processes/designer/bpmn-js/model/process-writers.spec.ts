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

import { createProcessModeler } from '../bpmn-js';
import { modelServices, ModelServices } from './bpmn-elements';
import {
    getPayload,
    getTaskName,
    hasEditableInputs,
    hasOutputsForTopic,
    readConditionalEvent,
    readDeviceTask,
    readHistoricDataConfig,
    readIncident,
    readNotification,
    readProcessIo,
    readTimer,
    writeConditionalEvent,
    writeDeviceTask,
    writeHistoricDataConfig,
    writeIncident,
    writeNotification,
    writeProcessIo,
    writeTimer,
} from './process-writers';
import { defaultProcessIoDesignerConfig } from '../../../process-io/shared/process-io.model';
import { fetchText, importXml, mountModeler, MountedModeler, saveXml } from '../../../../../../testing/bpmn-modeler';
import { parseXml } from '../../../../../../testing/bpmn-xml-compare';

const air = { id: 'urn:infai:ses:aspect:air', name: 'Air', root_id: 'urn:infai:ses:aspect:air', parent_id: '', child_ids: [], ancestor_ids: [], descendent_ids: [] };
const water = { id: 'urn:infai:ses:aspect:water', name: 'Water', root_id: 'urn:infai:ses:aspect:water', parent_id: '', child_ids: [], ancestor_ids: [], descendent_ids: [] };
const measuring = { id: 'urn:infai:ses:measuring-function:temperature', name: 'Get Temperature', rdf_type: 'https://senergy.infai.org/ontology/MeasuringFunction' };
const controlling = { id: 'urn:infai:ses:controlling-function:on', name: 'Set On', rdf_type: 'https://senergy.infai.org/ontology/ControllingFunction' };
const deviceClass = { id: 'urn:infai:ses:device-class:lamp', name: 'Lamp' };
const integer = (name: string) => ({ id: 'urn:infai:ses:characteristic:' + name, name, type: 'https://schema.org/Integer' });
const rgb = { id: 'urn:infai:ses:characteristic:rgb', name: 'rgb', type: 'https://schema.org/StructuredValue', sub_characteristics: [integer('r'), integer('g'), integer('b')] };

const connectorInfo = (overrides: any) => ({
    function: measuring,
    device_class: null,
    aspect: null,
    aspects: [],
    characteristic: { id: 'urn:infai:ses:characteristic:celsius' },
    completionStrategy: 'pessimistic',
    retries: 0,
    prefer_events: false,
    ...overrides,
});

const serviceElement = (payload: any, topic = 'pessimistic', attrs: { [name: string]: string } = {}) => ({
    businessObject: {
        get: (name: string) => (name === 'camunda:topic' ? topic : attrs[name]),
        extensionElements: { values: [{ inputParameters: [{ name: 'payload', value: JSON.stringify(payload) }] }] },
    },
});

describe('process writers: task payload', () => {
    it('writes aspect null and no aspects for a task without an aspect, as before the list', () => {
        const payload = JSON.parse(getPayload(connectorInfo({ function: controlling, device_class: deviceClass }), false));
        expect(payload.aspect).toBeNull();
        expect('aspects' in payload).toBe(false);
        expect(payload.device_class).toEqual(deviceClass);
    });

    it('writes a single aspect in both fields', () => {
        const payload = JSON.parse(getPayload(connectorInfo({ aspect: air, aspects: [air] }), false));
        expect(payload.aspect).toEqual(air);
        expect(payload.aspects).toEqual([air]);
    });

    it('writes the aspects sorted by id and the first of them as the deprecated aspect', () => {
        const payload = JSON.parse(getPayload(connectorInfo({ aspect: water, aspects: [water, air] }), false));
        expect(payload.aspect).toEqual(air);
        expect(payload.aspects).toEqual([air, water]);
    });

    it('writes the same text for the same selection in any order', () => {
        expect(getPayload(connectorInfo({ aspect: air, aspects: [water, air] }), false)).toBe(
            getPayload(connectorInfo({ aspect: air, aspects: [air, water] }), false),
        );
    });

    it('keeps the payload fields around the aspects unchanged', () => {
        const payload = JSON.parse(getPayload(connectorInfo({ aspect: air, aspects: [air], retries: 3, prefer_events: true }), false));
        expect(Object.keys(payload)).toEqual([
            'version', 'function', 'device_class', 'aspect', 'aspects', 'label', 'input', 'characteristic_id', 'retries', 'prefer_event',
        ]);
        expect(payload.label).toBe(measuring.name);
        expect(payload.retries).toBe(3);
        expect(payload.prefer_event).toBe(true);
    });

    it('reads the aspects of a payload back into the selection', () => {
        const selection: any = readDeviceTask(serviceElement({ function: measuring, device_class: null, aspect: air, aspects: [air, water] }));
        expect(selection.aspect).toEqual(air);
        expect(selection.aspects).toEqual([air, water]);
        expect(selection.completionStrategy).toBe('pessimistic');
    });

    it('reads a payload written before the list as a list of its single aspect', () => {
        const selection: any = readDeviceTask(serviceElement({ function: measuring, device_class: null, aspect: air }));
        expect(selection.aspect).toEqual(air);
        expect(selection.aspects).toEqual([air]);
    });

    it('reads the group concurrency of the task, and null where the engine decides', () => {
        const payload = { function: measuring, device_class: null, aspect: air };

        expect(readDeviceTask(serviceElement(payload, 'pessimistic', { 'senergy:groupConcurrency': '3' })).groupConcurrency).toBe(3);
        expect(readDeviceTask(serviceElement(payload)).groupConcurrency).toBeNull();
    });

    it('reads no aspects for a controlling task', () => {
        const selection: any = readDeviceTask(serviceElement({ function: controlling, device_class: deviceClass, aspect: null }, 'optimistic'));
        expect(selection.aspects).toEqual([]);
    });
});

describe('process writers: task name', () => {
    it('names the device class of a controlling task', () => {
        expect(getTaskName(connectorInfo({ function: controlling, device_class: deviceClass }), 'Task')).toBe('Lamp Set On');
    });

    it('names device class and aspects of a controlling task', () => {
        expect(getTaskName(connectorInfo({ function: controlling, device_class: deviceClass, aspect: air, aspects: [air] }), 'Task')).toBe(
            'Lamp Air Set On',
        );
    });

    it('names the aspects of a controlling task without device class', () => {
        expect(getTaskName(connectorInfo({ function: controlling, aspect: air, aspects: [air] }), 'Task')).toBe('Air Set On');
    });

    it('names a single aspect as before', () => {
        expect(getTaskName(connectorInfo({ aspect: air, aspects: [air] }), 'Task')).toBe('Air Get Temperature');
    });

    it('names every aspect of a list', () => {
        expect(getTaskName(connectorInfo({ aspect: air, aspects: [water, air] }), 'Task')).toBe('Air, Water Get Temperature');
    });

    it('keeps the current name when neither is set', () => {
        expect(getTaskName(connectorInfo({}), 'Task')).toBe('Task Get Temperature');
    });
});

describe('process writers on the process designer modeler', () => {
    let mounted: MountedModeler;
    let modeler: any;
    let services: ModelServices;

    beforeEach(async () => {
        mounted = mountModeler(createProcessModeler);
        modeler = mounted.modeler;
        expect(await importXml(modeler, await fetchText('/bpmn-fixtures/process/writers.bpmn'))).not.toContain(jasmine.stringMatching(/^unresolved/));
        services = modelServices(modeler);
    });

    afterEach(() => mounted.destroy());

    const element = (id: string) => modeler.get('elementRegistry').get(id);
    /** replaceTask selects the element it created. */
    const selected = () => modeler.get('selection').get()[0];
    const saved = async () => parseXml(await saveXml(modeler));
    const byId = (doc: Document, id: string) => Array.from(doc.getElementsByTagName('*')).find((el) => el.getAttribute('id') === id) as Element;
    const parameters = (el: Element, tag: string): Record<string, string> =>
        Object.fromEntries(Array.from(el.getElementsByTagName(tag)).map((p) => [p.getAttribute('name') || '', p.textContent || '']));
    /** Saves and imports the model again, as a reload or a restored draft does. */
    const reload = async () => importXml(modeler, await saveXml(modeler));

    // a value saved empty is an element without content, which moddle reads back without a value; the dialogs get ''
    describe('values saved empty, after a reload', () => {
        it('reads an empty incident message as empty text', async () => {
            writeIncident(services, element('Task_1'), { message: '' });
            const id = selected().id;
            await reload();
            expect(readIncident(element(id))).toEqual({ message: '' });
        });

        it('reads an empty subject and text of a notification connector as empty text', async () => {
            const connector = element('Task_connector').businessObject.extensionElements.values[0].inputOutput;
            connector.inputParameters.filter((p: any) => p.name === 'subject' || p.name === 'text').forEach((p: any) => (p.value = ''));
            await reload();
            expect(readNotification(element('Task_connector'))).toEqual({ subject: '', content: '', duplicateWindow: null });
        });

        it('reads an empty process io value and default as empty text', async () => {
            const config = defaultProcessIoDesignerConfig;
            const infos = {
                set: [{ key: 'counter', instanceBound: true, definitionBound: true, value: '' }],
                get: [{ key: 'limit', instanceBound: false, definitionBound: true, outputVariableName: 'limit', defaultValue: '' }],
            };
            writeProcessIo(services, element('Task_1'), config, infos);
            const id = selected().id;
            await reload();
            expect(readProcessIo(config, element(id))).toEqual(infos);
        });
    });

    describe('incident', () => {
        it('makes the task an optimistic external task with the incident message', async () => {
            writeIncident(services, element('Task_1'), { message: 'pump failed' });

            expect(selected().id).toBe('Task_1');
            const task = byId(await saved(), 'Task_1');
            expect(task.tagName).toBe('bpmn:serviceTask');
            expect(task.getAttribute('name')).toBe('Task');
            expect(task.getAttribute('camunda:type')).toBe('external');
            expect(task.getAttribute('camunda:topic')).toBe('optimistic');
            expect(parameters(task, 'camunda:inputParameter')).toEqual({ incident: 'pump failed' });
            expect(readIncident(selected())).toEqual({ message: 'pump failed' });
        });

        it('keeps the flows connected and can be undone', () => {
            writeIncident(services, element('Task_1'), { message: 'pump failed' });
            const replaced = selected();
            expect(replaced.incoming.map((flow: any) => flow.id)).toEqual(['Flow_1']);
            expect(replaced.outgoing.map((flow: any) => flow.id)).toEqual(['Flow_2']);

            modeler.get('commandStack').undo();

            expect(element(replaced.id)).toBeUndefined();
            expect(element('Task_1').businessObject.$type).toBe('bpmn:Task');
        });
    });

    describe('notification', () => {
        it('writes the http-connector with the payload the process-deployment parses', async () => {
            writeNotification(services, element('Task_1'), 'Alarm', 'too hot');

            const task = byId(await saved(), selected().id);
            expect(task.tagName).toBe('bpmn:serviceTask');
            expect(task.getAttribute('name')).toBe('send notification');
            expect(task.hasAttribute('camunda:type')).toBe(false);
            expect(task.getElementsByTagName('camunda:connectorId')[0].textContent).toBe('http-connector');
            const inputs = parameters(task, 'camunda:inputParameter');
            expect(JSON.parse(inputs['payload'])).toEqual({ message: 'too hot', title: 'Alarm' });
            expect(inputs['deploymentIdentifier']).toBe('notification');
        });

        it('prefills from the subject and text parameters of a connector', () => {
            expect(readNotification(element('Task_connector'))).toEqual({ subject: 'Hello', content: 'World', duplicateWindow: null });
        });

        // SNRGY-3911
        it('writes the duplicate window into the payload only when given and reads it back', async () => {
            writeNotification(services, element('Task_1'), 'Alarm', 'too hot', 600);
            const written = selected();
            const task = byId(await saved(), written.id);
            expect(JSON.parse(parameters(task, 'camunda:inputParameter')['payload'])).toEqual({ message: 'too hot', title: 'Alarm', ignore_duplicates_within_seconds: 600 });
            expect(readNotification(written)).toEqual({ subject: 'Alarm', content: 'too hot', duplicateWindow: 600 });

            writeNotification(services, written, 'Alarm', 'too hot', null);
            const without = selected();
            expect(JSON.parse(parameters(byId(await saved(), without.id), 'camunda:inputParameter')['payload'])).toEqual({ message: 'too hot', title: 'Alarm' });
            expect(readNotification(without)).toEqual({ subject: 'Alarm', content: 'too hot', duplicateWindow: null });
        });
    });

    describe('process io', () => {
        const config = defaultProcessIoDesignerConfig;

        it('writes set and get entries with their placeholders and reads them back', async () => {
            const infos = {
                set: [{ key: 'counter', instanceBound: true, definitionBound: true, value: '${counter}' }],
                get: [{ key: 'limit', instanceBound: false, definitionBound: true, outputVariableName: 'limit', defaultValue: '10' }],
            };
            writeProcessIo(services, element('Task_1'), config, infos);

            const task = byId(await saved(), selected().id);
            expect(task.getAttribute('camunda:topic')).toBe('process_io');
            expect(parameters(task, 'camunda:inputParameter')).toEqual({
                'io.write.{{DefinitionId}}_{{InstanceId}}_counter': '${counter}',
                'io.read.limit_local': '{{DefinitionId}}_limit',
                'io.default.{{DefinitionId}}_limit': '10',
            });
            expect(parameters(task, 'camunda:outputParameter')).toEqual({ limit: '${limit_local}' });
            expect(readProcessIo(config, selected())).toEqual(infos);
        });

        // the old reader shared one definitionBound variable across all inputs
        it('does not carry definition binding over from a previous entry', () => {
            writeProcessIo(services, element('Task_1'), config, {
                set: [{ key: 'counter', instanceBound: false, definitionBound: true, value: '1' }],
                get: [{ key: 'limit', instanceBound: true, definitionBound: false, outputVariableName: 'limit', defaultValue: 'null' }],
            });

            const read = readProcessIo(config, selected());
            expect(read.set[0].definitionBound).toBe(true);
            expect(read.get[0].definitionBound).toBe(false);
            expect(read.get[0].instanceBound).toBe(true);
        });

        it('reads nothing from a task whose first extension holds no parameters', () => {
            expect(readProcessIo(config, element('Task_connector'))).toEqual({ set: [], get: [] });
        });
    });

    describe('device task', () => {
        it('writes a controlling task with its payload and one input per characteristic field', async () => {
            writeDeviceTask(services, element('Task_1'), connectorInfo({
                function: controlling, device_class: deviceClass, characteristic: rgb, completionStrategy: 'optimistic',
            }));

            const task = byId(await saved(), selected().id);
            expect(task.getAttribute('name')).toBe('Lamp Set On');
            expect(task.getAttribute('camunda:type')).toBe('external');
            expect(task.getAttribute('camunda:topic')).toBe('optimistic');
            const inputs = parameters(task, 'camunda:inputParameter');
            expect(Object.keys(inputs)).toEqual(['payload', 'inputs.r', 'inputs.g', 'inputs.b']);
            expect(inputs['inputs.r']).toBe('0');
            const payload = JSON.parse(inputs['payload']);
            expect(payload.input).toEqual({ r: 0, g: 0, b: 0 });
            expect(payload.aspect).toBeNull();
            expect(task.getElementsByTagName('camunda:outputParameter').length).toBe(0);
        });

        it('writes a measuring task with both aspect fields and one output per characteristic field', async () => {
            writeDeviceTask(services, element('Task_1'), connectorInfo({ aspect: water, aspects: [water, air], characteristic: rgb }));

            const task = byId(await saved(), selected().id);
            expect(task.getAttribute('name')).toBe('Air, Water Get Temperature');
            const payload = JSON.parse(parameters(task, 'camunda:inputParameter')['payload']);
            expect(payload.aspect.id).toBe(air.id);
            expect(payload.aspects.map((node: any) => node.id)).toEqual([air.id, water.id]);
            expect(parameters(task, 'camunda:outputParameter')).toEqual({
                'outputs.r': '${result.r}',
                'outputs.g': '${result.g}',
                'outputs.b': '${result.b}',
                'outputs_results': '${results}',
            });
            expect(readDeviceTask(selected()).aspects.map((node: any) => node.id)).toEqual([air.id, water.id]);
            expect(hasOutputsForTopic(selected(), 'pessimistic')).toBe(true);
            expect(hasOutputsForTopic(selected(), 'export')).toBe(false);
        });

        it('writes the group concurrency as senergy:groupConcurrency and leaves it out without one', async () => {
            writeDeviceTask(services, element('Task_1'), connectorInfo({ aspect: air, aspects: [air], groupConcurrency: 2 }));

            expect(byId(await saved(), selected().id).getAttribute('senergy:groupConcurrency')).toBe('2');
            expect(readDeviceTask(selected()).groupConcurrency).toBe(2);

            writeDeviceTask(services, selected(), connectorInfo({ aspect: air, aspects: [air], groupConcurrency: null }));

            expect(byId(await saved(), selected().id).getAttribute('senergy:groupConcurrency')).toBeNull();
            expect(readDeviceTask(selected()).groupConcurrency).toBeNull();
        });

        // the old writer put an undefined entry into the output list for an unknown characteristic type
        it('writes no output for a characteristic field of an unknown type', async () => {
            const unknown = { id: 'urn:infai:ses:characteristic:x', name: 'x', type: 'https://schema.org/Unknown' };
            writeDeviceTask(services, element('Task_1'), connectorInfo({ characteristic: { ...rgb, sub_characteristics: [integer('r'), unknown] } }));

            const task = byId(await saved(), selected().id);
            expect(parameters(task, 'camunda:outputParameter')).toEqual({ 'outputs.r': '${result.r}', 'outputs_results': '${results}' });
        });

        it('offers Edit Input only for inputs besides the payload', () => {
            writeDeviceTask(services, element('Task_1'), connectorInfo({ characteristic: integer('level') }));
            expect(hasEditableInputs(selected())).toBe(false);

            writeDeviceTask(services, selected(), connectorInfo({ function: controlling, device_class: deviceClass, characteristic: rgb }));
            expect(hasEditableInputs(selected())).toBe(true);
        });

        describe('configured anew', () => {
            const celsius = { id: 'urn:infai:ses:characteristic:celsius', name: 'celsius', type: 'https://schema.org/Float' };
            const fahrenheit = { ...celsius, id: 'urn:infai:ses:characteristic:fahrenheit' };
            const controllingInfo = (aspects: any[], characteristic = celsius) =>
                connectorInfo({ function: controlling, aspect: aspects[0], aspects, characteristic, completionStrategy: 'optimistic' });
            const io = () => selected().businessObject.extensionElements.values[0];

            it('keeps the edited input values when the aspects change and the characteristic stays', () => {
                writeDeviceTask(services, element('Task_1'), controllingInfo([air]));
                expect(io().inputParameters[1].value).toBe('0');
                io().inputParameters[1].value = '${target}';

                writeDeviceTask(services, selected(), controllingInfo([air, water]));

                expect(io().inputParameters.map((p: any) => p.name)).toEqual(['payload', 'inputs']);
                expect(io().inputParameters[1].value).toBe('${target}');
                expect(JSON.parse(io().inputParameters[0].value).aspects.map((node: any) => node.id)).toEqual([air.id, water.id]);
            });

            it('writes the default input values for another characteristic', () => {
                writeDeviceTask(services, element('Task_1'), controllingInfo([air]));
                io().inputParameters[1].value = '21';

                writeDeviceTask(services, selected(), controllingInfo([air], fahrenheit));

                expect(io().inputParameters[1].value).toBe('0');
                expect(JSON.parse(io().inputParameters[0].value).characteristic_id).toBe(fahrenheit.id);
            });

            it('keeps the renamed output variables when the aspects change and the characteristic stays', () => {
                writeDeviceTask(services, element('Task_1'), connectorInfo({ aspect: air, aspects: [air], characteristic: celsius }));
                expect(io().outputParameters.map((p: any) => [p.name, p.value])).toEqual([
                    ['outputs', '${result}'],
                    ['outputs_results', '${results}'],
                ]);
                io().outputParameters[0].name = 'temperature';
                io().outputParameters[1].name = 'readings';

                writeDeviceTask(services, selected(), connectorInfo({ aspect: water, aspects: [water], characteristic: celsius }));

                expect(io().outputParameters.map((p: any) => [p.name, p.value])).toEqual([
                    ['temperature', '${result}'],
                    ['readings', '${results}'],
                ]);
            });

            it('maps the device, service and value of every answer of a measuring task to outputs_results', () => {
                writeDeviceTask(services, element('Task_1'), connectorInfo({ aspect: air, aspects: [air], characteristic: celsius }));
                expect(io().outputParameters.find((p: any) => p.value === '${results}')?.name).toBe('outputs_results');
            });

            it('maps no results for a controlling task, which reads nothing', () => {
                writeDeviceTask(services, element('Task_1'), controllingInfo([air]));
                expect(io().outputParameters).toEqual([]);
            });
        });

        describe('additional functions', () => {
            const dimming = { ...controlling, id: 'urn:infai:ses:controlling-function:transition', name: 'Set Transition' };
            const rgbOther = { ...rgb, id: 'urn:infai:ses:characteristic:rgb-other' };
            const extra = (characteristic: any, aspects: any[] = [air]) => ({
                name: 'transition',
                function: dimming,
                characteristic,
                aspects,
            });
            const primary = (additionalFunctions?: any[], characteristic: any = integer('brightness')) =>
                connectorInfo({
                    function: controlling,
                    device_class: deviceClass,
                    aspect: air,
                    aspects: [air],
                    characteristic,
                    completionStrategy: 'optimistic',
                    ...(additionalFunctions ? { additionalFunctions } : {}),
                });
            const io = () => selected().businessObject.extensionElements.values[0];

            it('writes each additional function with its payload entry and an input per field', async () => {
                writeDeviceTask(services, element('Task_1'), primary([extra(rgb)]));

                const task = byId(await saved(), selected().id);
                const inputs = parameters(task, 'camunda:inputParameter');
                expect(Object.keys(inputs)).toEqual(['payload', 'inputs', 'inputs:transition.r', 'inputs:transition.g', 'inputs:transition.b']);
                expect(inputs['inputs:transition.r']).toBe('0');
                const payload = JSON.parse(inputs['payload']);
                expect(payload.additional_functions).toEqual([
                    {
                        name: 'transition',
                        function: dimming,
                        characteristic_id: rgb.id,
                        aspects: [air],
                        input: { r: 0, g: 0, b: 0 },
                    },
                ]);
                expect(Object.keys(payload).slice(-1)).toEqual(['additional_functions']);
            });

            it('writes no additional_functions key and no parameter for a task without additional functions', async () => {
                writeDeviceTask(services, element('Task_1'), primary([]));

                const inputs = parameters(byId(await saved(), selected().id), 'camunda:inputParameter');
                expect(Object.keys(inputs)).toEqual(['payload', 'inputs']);
                expect(JSON.parse(inputs['payload']).additional_functions).toBeUndefined();
                expect(JSON.parse(inputs['payload']).prefer_event).toBe(false);
            });

            it('reads the additional functions back, and none for a task without them', () => {
                writeDeviceTask(services, element('Task_1'), primary([extra(rgb, [water, air])]));
                expect(readDeviceTask(selected()).additionalFunctions).toEqual([
                    { name: 'transition', function: dimming, characteristic_id: rgb.id, aspects: [air, water] },
                ]);

                writeDeviceTask(services, selected(), primary());
                expect(readDeviceTask(selected()).additionalFunctions).toEqual([]);
            });

            it('keeps the edited input values of an additional function when its characteristic stays', () => {
                writeDeviceTask(services, element('Task_1'), primary([extra(rgb)]));
                io().inputParameters.find((p: any) => p.name === 'inputs:transition.r').value = '50';

                writeDeviceTask(services, selected(), primary([extra(rgb, [air, water])]));

                expect(io().inputParameters.find((p: any) => p.name === 'inputs:transition.r').value).toBe('50');
                expect(JSON.parse(io().inputParameters[0].value).additional_functions[0].aspects.map((node: any) => node.id)).toEqual([air.id, water.id]);
            });

            it('writes the default input of an additional function whose characteristic changed, and keeps the primary edits', () => {
                writeDeviceTask(services, element('Task_1'), primary([extra(rgb)]));
                io().inputParameters.find((p: any) => p.name === 'inputs:transition.r').value = '50';
                io().inputParameters.find((p: any) => p.name === 'inputs').value = '${target}';

                writeDeviceTask(services, selected(), primary([extra(rgbOther)]));

                expect(io().inputParameters.find((p: any) => p.name === 'inputs:transition.r').value).toBe('0');
                expect(io().inputParameters.find((p: any) => p.name === 'inputs').value).toBe('${target}');
            });

            it('keeps the edits of each additional function apart', () => {
                writeDeviceTask(services, element('Task_1'), primary([extra(rgb), { ...extra(rgb), name: 'speed' }]));
                io().inputParameters.find((p: any) => p.name === 'inputs:speed.g').value = '7';

                writeDeviceTask(services, selected(), primary([extra(rgbOther), { ...extra(rgb), name: 'speed' }]));

                expect(io().inputParameters.find((p: any) => p.name === 'inputs:speed.g').value).toBe('7');
                expect(io().inputParameters.find((p: any) => p.name === 'inputs:transition.g').value).toBe('0');
            });
        });

        it('opens the selection empty for a task without a payload', () => {
            expect(readDeviceTask(element('Task_connector'))).toBeUndefined();
            expect(readDeviceTask(element('Task_1'))).toBeUndefined();
        });
    });

    describe('conditional event', () => {
        const reply = (aspect: string, aspects: string[]) => ({
            aspect,
            aspects,
            iotfunction: measuring.id,
            characteristic: 'urn:infai:ses:characteristic:celsius',
            script: 'value > 20',
            valueVariableName: 'value',
            variables: '{"limit": "20"}',
            qos: '1',
            label: 'Get Temperature',
        });

        it('writes every attribute, both aspect spellings and the label, and keeps use_marshaller', async () => {
            writeConditionalEvent(services, element('Event_msg'), reply(water.id, [water.id, air.id]));

            const event = byId(await saved(), 'Event_msg');
            expect(event.getAttribute('senergy:aspects')).toBe(`${air.id},${water.id}`);
            expect(event.getAttribute('senergy:aspect')).toBe(air.id);
            expect(event.getAttribute('senergy:function')).toBe(measuring.id);
            expect(event.getAttribute('senergy:characteristic')).toBe('urn:infai:ses:characteristic:celsius');
            expect(event.getAttribute('senergy:script')).toBe('value > 20');
            expect(event.getAttribute('senergy:value_variable_name')).toBe('value');
            expect(event.getAttribute('senergy:variables')).toBe('{"limit": "20"}');
            expect(event.getAttribute('senergy:qos')).toBe('1');
            expect(event.getAttribute('senergy:use_marshaller')).toBe('true');
            expect(event.getAttribute('name')).toBe('Get Temperature');
        });

        it('removes both aspect attributes for an empty selection', async () => {
            writeConditionalEvent(services, element('Event_msg'), reply('', []));

            const event = byId(await saved(), 'Event_msg');
            expect(event.hasAttribute('senergy:aspect')).toBe(false);
            expect(event.hasAttribute('senergy:aspects')).toBe(false);
        });

        it('reads an element written before the list as a list of its single aspect', () => {
            const model = readConditionalEvent(element('Event_msg'));
            expect(model.aspect).toBe(air.id);
            expect(model.aspects).toEqual([air.id]);
            expect(model.iotfunction).toBe(measuring.id);
        });

        it('can be undone', () => {
            writeConditionalEvent(services, element('Event_msg'), reply(water.id, [water.id]));
            modeler.get('commandStack').undo();
            expect(element('Event_msg').businessObject.get('senergy:aspect')).toBe(air.id);
        });
    });

    describe('historic data', () => {
        const config = { analysisAction: 'mean', interval: { value: '1', type: 'h' }, dateInterval: { start: '', end: '' } };

        it('makes the task an export task with the config and the export result', async () => {
            writeHistoricDataConfig(services, element('Task_1'), config);

            const task = byId(await saved(), selected().id);
            expect(task.getAttribute('camunda:topic')).toBe('export');
            expect(task.getAttribute('name')).toBe('mean');
            expect(JSON.parse(parameters(task, 'camunda:inputParameter')['config'])).toEqual(config);
            expect(parameters(task, 'camunda:outputParameter')).toEqual({ export_result: '${global_export_result}' });
            expect(readHistoricDataConfig(selected())).toEqual(config);
            expect(hasOutputsForTopic(selected(), 'export')).toBe(true);
        });

        // the old reader threw on a first input that is not JSON, so the button did nothing
        it('reads no config from a first input that is not JSON', () => {
            writeIncident(services, element('Task_1'), { message: 'pump failed' });
            expect(readHistoricDataConfig(selected())).toBeUndefined();
            expect(readHistoricDataConfig(element('Task_extract'))).toBeUndefined();
        });
    });

    describe('timer', () => {
        it('replaces the timer expression and names the event after it', async () => {
            expect(readTimer(element('Timer_1'), 'timeDate')).toBe('2020-05-12T23:13:00.000Z');

            writeTimer(services, element('Timer_1'), 'timeDuration', 'PT5M', '5 minutes');

            const definition = byId(await saved(), 'Timer_1').getElementsByTagName('bpmn:timerEventDefinition')[0];
            expect(Array.from(definition.children).map((child) => child.tagName)).toEqual(['bpmn:timeDuration']);
            expect(definition.children[0].textContent).toBe('PT5M');
            expect(definition.children[0].getAttribute('xsi:type')).toBe('bpmn:tFormalExpression');
            expect(element('Timer_1').businessObject.name).toBe('5 minutes');
            expect(readTimer(element('Timer_1'), 'timeDate')).toBeUndefined();
        });
    });
});
