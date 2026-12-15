/*
 * Copyright 2026 InfAI (CC SES)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { createProcessModeler } from './bpmn-js';
import { createSmartServiceModeler } from '../../../smart-services/designer/smart-service-modeler';
import { DUPLICATE_MODES } from './duplicate-task';
import { fetchText, importXml, mountModeler, MountedModeler, panelSettled } from '../../../../../testing/bpmn-modeler';

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" '
    + 'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" '
    + 'xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:senergy="https://senergy.infai.org" '
    + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn"';

const shape = (id: string, x: number, y: number, w = 100, h = 80) =>
    `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" /></bpmndi:BPMNShape>`;
const edge = (id: string, ...points: [number, number][]) =>
    `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join('')}</bpmndi:BPMNEdge>`;

/** start → gateway → (condition "big") Task_A → end; Task_A carries a senergy attribute and an output */
const gatewayProcess = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS}>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start" />
    <bpmn:exclusiveGateway id="Gateway" />
    <bpmn:serviceTask id="Task_A" name="set light" camunda:type="external" camunda:topic="pessimistic" senergy:groupConcurrency="2">
      <bpmn:extensionElements><camunda:inputOutput><camunda:outputParameter name="brightness">\${result}</camunda:outputParameter></camunda:inputOutput></bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:endEvent id="End" />
    <bpmn:sequenceFlow id="Flow_start" sourceRef="Start" targetRef="Gateway" />
    <bpmn:sequenceFlow id="Flow_big" name="big" sourceRef="Gateway" targetRef="Task_A">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="JavaScript">x &gt; 1</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_end" sourceRef="Task_A" targetRef="End" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
    ${shape('Start', 100, 140, 36, 36)}${shape('Gateway', 200, 133, 50, 50)}${shape('Task_A', 320, 118)}${shape('End', 500, 140, 36, 36)}
    ${edge('Flow_start', [136, 158], [200, 158])}${edge('Flow_big', [250, 158], [320, 158])}${edge('Flow_end', [420, 158], [500, 158])}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** start → Task_1 (process_deployment) → wait for its done event → end, as the task dialog writes it */
const smartService = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS}>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start" />
    <bpmn:serviceTask id="Task_1" name="deploy" camunda:type="external" camunda:topic="process_deployment">
      <bpmn:extensionElements><camunda:inputOutput>
        <camunda:inputParameter name="process_deployment.process_model_id">model</camunda:inputParameter>
        <camunda:outputParameter name="Task_1_process_deployment_id">\${process_deployment_id}</camunda:outputParameter>
        <camunda:outputParameter name="Task_1_done_event">\${done_event}</camunda:outputParameter>
        <camunda:outputParameter name="other_variable">\${other}</camunda:outputParameter>
      </camunda:inputOutput></bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:intermediateCatchEvent id="Wait_1" senergy:messageName="Task_1_done_event"><bpmn:messageEventDefinition /></bpmn:intermediateCatchEvent>
    <bpmn:endEvent id="End" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Wait_1" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Wait_1" targetRef="End" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
    ${shape('Start', 100, 140, 36, 36)}${shape('Task_1', 200, 118)}${shape('Wait_1', 380, 140, 36, 36)}${shape('End', 480, 140, 36, 36)}
    ${edge('Flow_1', [136, 158], [200, 158])}${edge('Flow_2', [300, 158], [380, 158])}${edge('Flow_3', [416, 158], [480, 158])}
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

describe('duplicating a task (SNRGY-2370)', () => {
    let mounted: MountedModeler;
    let modeler: any;

    afterEach(() => mounted.destroy());

    const get = (id: string) => modeler.get('elementRegistry').get(id);
    const duplicate = (id: string, mode?: 'unconnected' | 'series' | 'parallel') => modeler.get('taskDuplicator').duplicate(get(id), mode);
    const ids = (flows: any[]) => flows.map((f) => f.id);
    const ends = (flows: any[]) => flows.map((f) => [f.source.id, f.target.id]);
    const outputs = (element: any) => (element.businessObject.extensionElements?.values[0]?.outputParameters || []).map((p: any) => p.name);

    async function open(create: (canvas: HTMLElement, panel: HTMLElement) => any, xml: string) {
        mounted = mountModeler(create);
        modeler = mounted.modeler;
        await importXml(modeler, xml);
    }

    describe('in the process designer', () => {
        it('copies the task with a new id, its content and its senergy attributes, unconnected by default, and selects it', async () => {
            await open(createProcessModeler, gatewayProcess);
            const copy = duplicate('Task_A');
            const bo = copy.businessObject;

            expect(copy.id).not.toBe('Task_A');
            expect([bo.$type, bo.name, bo.topic, bo.get('senergy:groupConcurrency')]).toEqual(['bpmn:ServiceTask', 'set light', 'pessimistic', '2']);
            expect(outputs(copy)).toEqual(['brightness']);
            expect([copy.incoming.length, copy.outgoing.length]).toEqual([0, 0]);
            expect(copy.y).toBeGreaterThan(get('Task_A').y + get('Task_A').height);
            expect(modeler.get('selection').get()).toEqual([copy]);
            // the task itself keeps its flows
            expect(ids(get('Task_A').incoming)).toEqual(['Flow_big']);
            expect(ids(get('Task_A').outgoing)).toEqual(['Flow_end']);
        });

        it('inserts the copy after the task in series: the outgoing flows leave from the copy', async () => {
            await open(createProcessModeler, gatewayProcess);
            const copy = duplicate('Task_A', 'series');

            expect(ends(get('Task_A').outgoing)).toEqual([['Task_A', copy.id]]);
            expect(ends(copy.outgoing)).toEqual([[copy.id, 'End']]);
            expect(ids(copy.outgoing)).toEqual(['Flow_end']);
        });

        it('gives the copy in parallel copies of all flows of the task, with name and condition', async () => {
            await open(createProcessModeler, gatewayProcess);
            const copy = duplicate('Task_A', 'parallel');

            expect(ends(copy.incoming)).toEqual([['Gateway', copy.id]]);
            expect(ends(copy.outgoing)).toEqual([[copy.id, 'End']]);
            const incoming = copy.incoming[0].businessObject;
            expect(incoming.name).toBe('big');
            expect([incoming.conditionExpression.body, incoming.conditionExpression.language]).toEqual(['x > 1', 'JavaScript']);
            // a copy, not the same expression object
            expect(incoming.conditionExpression).not.toBe(get('Flow_big').businessObject.conditionExpression);
            expect(ids(get('Task_A').incoming)).toEqual(['Flow_big']);
        });

        it('copies the attached error boundary event with a flow to the same target', async () => {
            await open(createProcessModeler, await fetchText('/bpmn-fixtures/process/error_boundary.bpmn'));
            const copy = duplicate('Task_device');

            const boundaries = copy.attachers;
            expect(boundaries.length).toBe(1);
            expect(boundaries[0].id).not.toBe('Boundary_device');
            expect(boundaries[0].businessObject.eventDefinitions[0].$type).toBe('bpmn:ErrorEventDefinition');
            expect(ends(boundaries[0].outgoing)).toEqual([[boundaries[0].id, 'EndEvent_failed']]);
            expect(get('Boundary_device').host).toBe(get('Task_device'));
        });

        it('takes the whole duplicate back with one undo', async () => {
            await open(createProcessModeler, await fetchText('/bpmn-fixtures/process/error_boundary.bpmn'));
            const before = modeler.get('elementRegistry').getAll().map((e: any) => e.id).sort();
            const copy = duplicate('Task_device', 'parallel');
            expect(modeler.get('elementRegistry').get(copy.id)).toBeDefined();

            const all = () => modeler.get('elementRegistry').getAll().map((e: any) => e.id).sort();
            const after = all();
            modeler.get('commandStack').undo();
            expect(all()).toEqual(before);
            modeler.get('commandStack').redo();
            expect(all()).toEqual(after);
        });

        it('offers the three modes in the context pad menu of a task, unconnected first, and nothing for other elements', async () => {
            await open(createProcessModeler, gatewayProcess);
            const contextPad = modeler.get('contextPad');
            expect(Object.keys(contextPad.getEntries(get('Task_A')))).toContain('senergy-duplicate');
            expect(Object.keys(contextPad.getEntries(get('Gateway')))).not.toContain('senergy-duplicate');

            contextPad.open(get('Task_A'));
            (document.querySelector('.djs-context-pad [data-action="senergy-duplicate"]') as HTMLElement)
                .dispatchEvent(new MouseEvent('click', { bubbles: true }));
            const labels = Array.from(document.querySelectorAll('.djs-popup .entry')).map((e) => (e.textContent || '').trim());
            expect(labels).toEqual(DUPLICATE_MODES.map((m) => m.label));
            expect(labels[0]).toBe('Duplicate unconnected');
        });

        it('offers the modes as buttons in the properties panel of a task, and duplicates on a click', async () => {
            await open(createProcessModeler, gatewayProcess);
            modeler.get('selection').select(get('Task_A'));
            await panelSettled();
            const buttons = () => Array.from(document.querySelectorAll('[data-entry-id^="senergy-duplicate-"] button')) as HTMLButtonElement[];
            expect(buttons().map((b) => b.textContent)).toEqual(DUPLICATE_MODES.map((m) => m.label));

            buttons()[1].click();
            const copy = modeler.get('selection').get()[0];
            expect(copy.id).not.toBe('Task_A');
            expect(ends(get('Task_A').outgoing)).toEqual([['Task_A', copy.id]]);

            modeler.get('selection').select(get('Gateway'));
            await panelSettled();
            expect(buttons().length).toBe(0);
        });
    });

    describe('in the smart-service designer', () => {
        it('renames the result variables named after the task and copies no wait for the done event', async () => {
            await open(createSmartServiceModeler, smartService);
            const copy = duplicate('Task_1');

            expect(outputs(copy)).toEqual([copy.id + '_process_deployment_id', copy.id + '_done_event', 'other_variable']);
            expect(outputs(get('Task_1'))).toEqual(['Task_1_process_deployment_id', 'Task_1_done_event', 'other_variable']);
            expect([copy.incoming.length, copy.outgoing.length]).toEqual([0, 0]);
            const waits = modeler.get('elementRegistry').filter((e: any) => e.type === 'bpmn:IntermediateCatchEvent');
            expect(waits.map((e: any) => e.id)).toEqual(['Wait_1']);
        });

        it('lets the flows of a copy in series leave from the copy itself', async () => {
            await open(createSmartServiceModeler, smartService);
            const copy = duplicate('Task_1', 'series');

            expect(ends(get('Task_1').outgoing)).toEqual([['Task_1', copy.id]]);
            expect(ends(copy.outgoing)).toEqual([[copy.id, 'Wait_1']]);
        });
    });
});
