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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatMenuModule } from '@angular/material/menu';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { EditSmartServiceTaskDialogComponent } from './edit-smart-service-task-dialog.component';
import { ProcessRepoService } from '../../../../processes/process-repo/shared/process-repo.service';
import { DeploymentsService } from '../../../../processes/deployments/shared/deployments.service';
import { FlowRepoService } from '../../../../data/flow-repo/shared/flow-repo.service';
import { ParserService } from '../../../../data/flow-repo/shared/parser.service';
import { ImportTypesService } from '../../../../imports/import-types/shared/import-types.service';
import { FunctionsService } from '../../../../metadata/functions/shared/functions.service';
import { DeviceTypeService } from '../../../../metadata/device-types-overview/shared/device-type.service';
import { DeviceClassesService } from '../../../../metadata/device-classes/shared/device-classes.service';
import { DeviceGroupsService } from '../../../../devices/device-groups/shared/device-groups.service';
import { DeviceTypeAspectNodeModel } from '../../../../metadata/device-types-overview/shared/device-type.model';
import { SmartServiceInputsDescription, SmartServiceTaskDescription, SmartServiceTaskInputDescription } from '../../shared/designer.model';
import { ParseModel } from '../../../../data/flow-repo/shared/parse.model';
import { BpmnElement } from '../../../../processes/designer/shared/designer.model';
import {
    V2DeploymentsPreparedFilterCriteriaModel,
    V2DeploymentsPreparedModel,
} from '../../../../processes/deployments/shared/deployments-prepared-v2.model';
import { HOSTILE_IMAGE, HOSTILE_OPERATOR_ID, liveMarkup } from '../../../../../core/svg-image.mock';

const node = (id: string, name: string): DeviceTypeAspectNodeModel => ({
    id,
    name,
    root_id: id,
    parent_id: '',
    child_ids: [],
    ancestor_ids: [],
    descendent_ids: [],
});

const air = node('urn:infai:ses:aspect:air', 'Air');
const water = node('urn:infai:ses:aspect:water', 'Water');
const watchKey = 'watcher.watch_devices_by_criteria';
const environmentClass = 'urn:infai:ses:aspect-class:environment';
const classifiedAir = { ...air, aspect_class_id: environmentClass };
const classifiedWater = { ...water, aspect_class_id: environmentClass };

describe('EditSmartServiceTaskDialogComponent criteria', () => {
    let component: EditSmartServiceTaskDialogComponent;
    let dialogRef: Spy<MatDialogRef<EditSmartServiceTaskDialogComponent>>;
    let fixture: ComponentFixture<EditSmartServiceTaskDialogComponent>;

    function init(inputs: SmartServiceTaskInputDescription[], listing: DeviceTypeAspectNodeModel[] = [air, water], topic = 'watcher', render = false,
        incoming: { source: BpmnElement }[] = [], operators: ParseModel[] = [], prepared?: V2DeploymentsPreparedModel,
        smartServiceInputs: SmartServiceInputsDescription = { inputs: [] }) {
        dialogRef = createSpyFromClass<MatDialogRef<EditSmartServiceTaskDialogComponent>>(MatDialogRef);
        const deviceTypeService = createSpyFromClass(DeviceTypeService);
        deviceTypeService.getAspectNodesWithFunctionOfDevicesOnly.and.returnValue(of(listing));
        const functionsService = createSpyFromClass(FunctionsService);
        functionsService.getFunctions.and.returnValue(of({ result: [], total: 0 }));
        const deviceClassesService = createSpyFromClass(DeviceClassesService);
        deviceClassesService.getDeviceClasses.and.returnValue(of({ result: [], total: 0 }));
        const flowRepoService = createSpyFromClass(FlowRepoService);
        flowRepoService.getFlows.and.returnValue(of({ flows: [] }));
        const importTypesService = createSpyFromClass(ImportTypesService);
        importTypesService.listImportTypes.and.returnValue(of({ result: [], total: 0 }));
        // the process tab loads the process models when it is the topic
        const processRepoService = createSpyFromClass(ProcessRepoService);
        processRepoService.getProcessModels.and.returnValue(of({ result: [], total: 0 }));
        const parserService = createSpyFromClass(ParserService);
        parserService.getInputs.and.returnValue(of(operators));
        // the dialog prepares the deployment of a stored process model when it opens
        const deploymentsService = createSpyFromClass(DeploymentsService);
        if (prepared) {
            deploymentsService.getPreparedDeployments.and.returnValue(of(prepared));
        }

        const info: SmartServiceTaskDescription = { name: 'task', topic, inputs, outputs: [], smartServiceInputs };
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            imports: [EditSmartServiceTaskDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: dialogRef },
                { provide: MAT_DIALOG_DATA, useValue: { info, element: { id: 'task', incoming } as unknown as BpmnElement } },
                { provide: ProcessRepoService, useValue: processRepoService },
                { provide: DeploymentsService, useValue: deploymentsService },
                { provide: FlowRepoService, useValue: flowRepoService },
                { provide: ParserService, useValue: parserService },
                { provide: ImportTypesService, useValue: importTypesService },
                { provide: FunctionsService, useValue: functionsService },
                { provide: DeviceTypeService, useValue: deviceTypeService },
                { provide: DeviceClassesService, useValue: deviceClassesService },
                { provide: DeviceGroupsService, useValue: { getDeviceClassListByIds: () => of([]) } },
            ],
        });
        // standalone components ignore the TestBed schemas; the rendered specs read the content of every tab, which the real tab group only renders for the active one
        TestBed.overrideComponent(EditSmartServiceTaskDialogComponent, { set: { imports: [CommonModule, MatMenuModule], schemas: [NO_ERRORS_SCHEMA] } });
        if (!render) {
            TestBed.overrideTemplate(EditSmartServiceTaskDialogComponent, '');
        }
        fixture = TestBed.createComponent(EditSmartServiceTaskDialogComponent);
        component = fixture.componentInstance;
    }

    const savedWatcherCriteria = () => {
        component.ok();
        const result = dialogRef.close.calls.mostRecent().args[0] as SmartServiceTaskDescription;
        return result.inputs.find((input) => input.name === watchKey)?.value;
    };
    const watched = () => component.watcherWorkerInfo.devices_by_criteria.criteria;

    it('writes a new watcher criteria without aspect as before, with no list', () => {
        init([{ name: watchKey, type: 'text', value: '[]' }]);
        component.addCriteria(watched());
        expect(savedWatcherCriteria()).toBe('[{"interaction":"request","aspect_id":"","device_class_id":"","function_id":""}]');
    });

    it('writes one and two picked watcher aspects in both spellings, sorted', () => {
        init([{ name: watchKey, type: 'text', value: '[]' }]);
        component.addCriteria(watched());
        component.addCriteria(watched());
        component.setAspects(watched()[0], [air.id]);
        component.setAspects(watched()[1], [water.id, air.id]);
        expect(JSON.parse(savedWatcherCriteria() as string)).toEqual([
            { interaction: 'request', aspect_id: air.id, device_class_id: '', function_id: '', aspect_ids: [air.id] },
            { interaction: 'request', aspect_id: air.id, device_class_id: '', function_id: '', aspect_ids: [air.id, water.id] },
        ]);
    });

    it('opens legacy and inconsistent watcher criteria with the union, and names every aspect', () => {
        init([{ name: watchKey, type: 'text', value: `[{"aspect_id":"${air.id}"},{"aspect_id":"${water.id}","aspect_ids":["${air.id}"]}]` }]);
        expect(watched().map((c) => c.aspect_ids)).toEqual([[air.id], [air.id, water.id]]);
        expect(component.criteriaToLabel(watched()[1])).toBe('Air, Water');
    });

    it('offers a stored watcher aspect the listing lacks under its id', () => {
        const gone = 'urn:infai:ses:aspect:gone';
        init([{ name: watchKey, type: 'text', value: `[{"aspect_ids":["${gone}"]}]` }]);
        expect(component.aspects.map((a) => a.name)).toEqual(['Air', 'Water', gone]);
        expect(JSON.parse(savedWatcherCriteria() as string)).toEqual([{ aspect_id: gone, aspect_ids: [gone] }]);
    });

    describe('aspect-class collision', () => {
        const collidingJson = JSON.stringify([{ aspect_ids: [air.id, water.id] }]);

        it('blocks Save and OK for watcher criteria naming two aspects of one class, until one is removed', () => {
            init([{ name: watchKey, type: 'text', value: '[]' }], [classifiedAir, classifiedWater]);
            component.addCriteria(watched());
            component.setAspects(watched()[0], [air.id, water.id]);
            expect(component.isInvalid()).toBeTrue();
            expect(component.hasAspectClassCollision(watched()[0])).toBeTrue();
            component.ok();
            expect(dialogRef.close).not.toHaveBeenCalled();

            component.setAspects(watched()[0], [air.id]);
            expect(component.isInvalid()).toBeFalse();
            expect(component.hasAspectClassCollision(watched()[0])).toBeFalse();
            expect(JSON.parse(savedWatcherCriteria() as string)).toEqual([jasmine.objectContaining({ aspect_ids: [air.id] })]);
        });

        it('blocks a stored watcher criteria that already collides', () => {
            init([{ name: watchKey, type: 'text', value: collidingJson }], [classifiedAir, classifiedWater]);
            expect(component.isInvalid()).toBeTrue();
        });

        it('accepts two aspects without a class, as before', () => {
            init([{ name: watchKey, type: 'text', value: collidingJson }]);
            expect(component.isInvalid()).toBeFalse();
        });

        it('blocks the criteria of an analytics input', () => {
            init(
                [
                    { name: 'analytics.criteria.flow.port', type: 'text', value: '[]' },
                    { name: 'analytics.service_criteria.flow.port', type: 'text', value: collidingJson },
                ],
                [classifiedAir, classifiedWater],
                'analytics',
            );
            expect(component.isInvalid()).toBeTrue();
            component.ok();
            expect(dialogRef.close).not.toHaveBeenCalled();
        });

        describe('reason visible without expanding a panel', () => {
            const operator = (id: string, name: string) => ({ id, name, inPorts: ['port'] } as ParseModel);
            const render = (inputs: SmartServiceTaskInputDescription[], topic: string) => {
                init(inputs, [classifiedAir, classifiedWater], topic, true);
                component.currentParsedFlows = [operator('opA', 'Operator A'), operator('opB', 'Operator B')];
                component.currentFlowInputId = 'opA';
                fixture.detectChanges();
            };
            const operatorHints = () =>
                Array.from(fixture.nativeElement.querySelectorAll('mat-card > mat-accordion > mat-expansion-panel') as NodeListOf<HTMLElement>)
                    .filter((panel) => panel.querySelector(':scope > mat-expansion-panel-header > mat-panel-title')?.textContent?.trim().startsWith('Operator'))
                    .map((panel) => panel.querySelector(':scope > mat-expansion-panel-header > mat-panel-description')?.textContent?.trim());
            const saveLine = () => (fixture.nativeElement.querySelector('mat-dialog-actions > span') as HTMLElement | null)?.textContent?.trim();
            const saveButton = () => fixture.nativeElement.querySelector('mat-dialog-actions > button[color=accent]') as HTMLButtonElement;
            const analyticsInputs = (a: string, b: string): SmartServiceTaskInputDescription[] => [
                { name: 'analytics.criteria.opA.port', type: 'text', value: a },
                { name: 'analytics.service_criteria.opB.port', type: 'text', value: b },
            ];

            it('marks the header of the collapsed operator and names it next to Save', () => {
                render(analyticsInputs('[]', collidingJson), 'analytics');
                expect(operatorHints()).toEqual([undefined, 'Aspect class collision']);
                expect(saveLine()).toBe('Save is disabled, aspect class collision in operator Operator B');
                expect(saveButton().disabled).toBeTrue();
            });

            it('names every colliding operator', () => {
                render(analyticsInputs(collidingJson, collidingJson), 'analytics');
                expect(operatorHints()).toEqual(['Aspect class collision', 'Aspect class collision']);
                expect(saveLine()).toBe('Save is disabled, aspect class collision in operators Operator A, Operator B');
            });

            it('names the watcher criteria', () => {
                render([{ name: watchKey, type: 'text', value: collidingJson }], 'watcher');
                expect(saveLine()).toBe('Save is disabled, aspect class collision in the watcher criteria');
                expect(saveButton().disabled).toBeTrue();
            });

            it('shows neither without a collision', () => {
                render(analyticsInputs('[]', '[]'), 'analytics');
                expect(operatorHints()).toEqual([undefined, undefined]);
                expect(saveLine()).toBeUndefined();
                expect(saveButton().disabled).toBeFalse();
            });
        });

        it('ignores an analytics input whose text is no criteria list', () => {
            init([{ name: 'analytics.criteria.flow.port', type: 'text', value: 'not json' }], [classifiedAir, classifiedWater], 'analytics');
            expect(component.isInvalid()).toBeFalse();
        });
    });

    describe('analytics flow image', () => {
        const render = (currentOperator: string) => {
            init([{ name: 'analytics.criteria.' + HOSTILE_OPERATOR_ID + '.port', type: 'text', value: '[]' }], [air, water], 'analytics', true);
            component.flowSvg = HOSTILE_IMAGE;
            component.currentFlowInputId = currentOperator;
            fixture.detectChanges();
        };
        const image = () => fixture.nativeElement.querySelector('.image-svg-wrapper') as HTMLElement;
        const operatorRect = () => image().querySelector('[model-id="' + HOSTILE_OPERATOR_ID + '"] > rect') as SVGRectElement;

        it('puts the image into the page without anything that runs script, with the current operator marked', async () => {
            delete (window as any).svgImageXss;
            render(HOSTILE_OPERATOR_ID);
            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(image().querySelectorAll('svg').length).toBe(1);
            expect(liveMarkup(image())).toEqual([]);
            expect(operatorRect().getAttribute('stroke')).toBe('red');
            expect((window as any).svgImageXss).toBeUndefined();
        });

        it('makes the clicked operator the current one', () => {
            render('');
            expect(operatorRect().getAttribute('stroke')).toBe('black');

            operatorRect().dispatchEvent(new MouseEvent('click', { bubbles: true }));
            fixture.detectChanges();

            expect(component.currentFlowInputId).toBe(HOSTILE_OPERATOR_ID);
            expect(operatorRect().getAttribute('stroke')).toBe('red');
        });
    });

    it('documents the aspect list in the criteria struct completion', () => {
        init([]);
        const struct = component.jsCompletions({ lines: [''], row: 0, column: 0 }).find((c) => c.caption === 'filter criteria struct');
        expect(struct?.value).toContain('"aspect_ids":[]');
        expect(struct?.value).toContain('"aspect_id":""');
    });

    describe('input generated from a process task', () => {
        function generate(filterCriteria: Partial<V2DeploymentsPreparedFilterCriteriaModel>) {
            init([]);
            component.selectedProcessModelPreparation = {
                elements: [{ bpmn_id: 'bpmn-task', name: 'Measure', task: { selection: { filter_criteria: { function_id: 'f', ...filterCriteria } } } }],
            } as unknown as V2DeploymentsPreparedModel;
            const input: SmartServiceTaskInputDescription = { name: 'process_deployment.bpmn-task.selection', type: 'text', value: '' };
            component.generateInputForProcessElement(input, 'bpmn-task');
            return component.smartServiceInputs[component.smartServiceInputs.length - 1].criteria_list;
        }

        it('carries no aspect when the task names none', () => {
            expect(generate({ aspect_id: '' })).toEqual([
                { aspect_id: undefined, device_class_id: undefined, function_id: 'f', interaction: 'request' },
            ]);
        });

        it('carries a single aspect in both spellings', () => {
            expect(generate({ aspect_id: air.id })).toEqual([
                { aspect_id: air.id, aspect_ids: [air.id], device_class_id: undefined, function_id: 'f', interaction: 'request' },
            ]);
        });

        it('carries the union of both fields, sorted, with the first as the alias', () => {
            expect(generate({ aspect_id: water.id, aspect_ids: [air.id] })).toEqual([
                { aspect_id: air.id, aspect_ids: [air.id, water.id], device_class_id: undefined, function_id: 'f', interaction: 'request' },
            ]);
        });

        describe('additional functions of the task', () => {
            const lamp = 'urn:infai:ses:device-class:lamp';
            const dimming = 'urn:infai:ses:controlling-function:transition';
            const taskXml = (taskId: string, payload: object | null) => {
                const extension = payload
                    ? `<bpmn:extensionElements><camunda:inputOutput><camunda:inputParameter name="payload">${JSON.stringify(payload)}</camunda:inputParameter></camunda:inputOutput></bpmn:extensionElements>`
                    : '';
                return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1">
  <bpmn:process id="Process_1" isExecutable="true"><bpmn:serviceTask id="${taskId}" name="Lamp">${extension}</bpmn:serviceTask></bpmn:process>
</bpmn:definitions>`;
            };
            const payloadWith = (additional: object[]) => ({
                function: { id: 'set-on' },
                additional_functions: additional,
            });

            function generateFrom(diagram: { xml_raw: string; xml_deployed?: string }) {
                init([]);
                component.selectedProcessModelPreparation = {
                    diagram,
                    elements: [{
                        bpmn_id: 'bpmn-task',
                        name: 'Lamp',
                        task: { selection: { filter_criteria: { function_id: 'set-on', device_class_id: lamp, aspect_id: air.id, aspect_ids: [air.id] } } },
                    }],
                } as unknown as V2DeploymentsPreparedModel;
                const input: SmartServiceTaskInputDescription = { name: 'process_deployment.bpmn-task.selection', type: 'text', value: '' };
                component.generateInputForProcessElement(input, 'bpmn-task');
                return component.smartServiceInputs[component.smartServiceInputs.length - 1].criteria_list;
            }

            it('adds one request criterion per additional function, beside the primary one', () => {
                const criteria = generateFrom({
                    xml_raw: taskXml('bpmn-task', payloadWith([
                        { name: 'transition', function: { id: dimming }, characteristic_id: 'c', aspects: [water, air], input: {} },
                        { name: 'speed', function: { id: 'urn:infai:ses:controlling-function:speed' }, characteristic_id: 'c', aspects: [air], input: {} },
                    ])),
                });
                expect(criteria).toEqual([
                    { aspect_id: air.id, aspect_ids: [air.id], device_class_id: lamp, function_id: 'set-on', interaction: 'request' },
                    { aspect_id: air.id, aspect_ids: [air.id, water.id], device_class_id: lamp, function_id: dimming, interaction: 'request' },
                    { aspect_id: air.id, aspect_ids: [air.id], device_class_id: lamp, function_id: 'urn:infai:ses:controlling-function:speed', interaction: 'request' },
                ]);
            });

            it('reads the deployed diagram where the draft has no payload for the task', () => {
                const criteria = generateFrom({
                    xml_raw: taskXml('other-task', payloadWith([])),
                    xml_deployed: taskXml('bpmn-task', payloadWith([{ name: 'transition', function: { id: dimming }, characteristic_id: 'c', aspects: [air], input: {} }])),
                });
                expect(criteria?.map((c) => c.function_id)).toEqual(['set-on', dimming]);
            });

            it('adds no criterion for a task whose payload has no additional function', () => {
                const criteria = generateFrom({ xml_raw: taskXml('bpmn-task', payloadWith([])) });
                expect(criteria?.length).toBe(1);
            });
        });
    });

    describe('analytics operators as event source of a process deployment', () => {
        // an analytics task before the process deployment, with its pipeline id as output
        const analyticsTask = {
            id: 'Task_1',
            businessObject: {
                $type: 'bpmn:ServiceTask', name: 'Predict', topic: 'analytics',
                extensionElements: { values: [{ $type: 'camunda:InputOutput', outputParameters: [{ name: 'Task_1_pipeline_id', value: '${pipeline_id}' }], inputParameters: [{ name: 'analytics.flow_id', value: 'f1' }] }] },
            },
        } as unknown as BpmnElement;
        const operators = [{ id: 'o1', name: 'stopping' }, { id: 'o2', name: 'confidence' }] as ParseModel[];

        it('offers every operator of the flow with the pipeline of the analytics task', () => {
            init([], [air, water], 'process_deployment', false, [{ source: analyticsTask }], operators);
            expect(component.availableProcessIotSelections).toEqual([
                { name: 'Predict: stopping', value: '{"pipeline_id":"${Task_1_pipeline_id}","operator_id":"o1"}' },
                { name: 'Predict: confidence', value: '{"pipeline_id":"${Task_1_pipeline_id}","operator_id":"o2"}' },
            ]);
        });

        it('offers none without an analytics task before it', () => {
            init([], [air, water], 'process_deployment');
            expect(component.availableProcessIotSelections).toEqual([]);
        });
    });

    describe('connection state of a device in a process deployment', () => {
        it('offers the connection state of a generated device field before the field, which stays the default', () => {
            init([]);
            component.selectedProcessModelPreparation = {
                elements: [{ bpmn_id: 'bpmn-task', name: 'Measure', task: { selection: { filter_criteria: { function_id: 'f' } } } }],
            } as unknown as V2DeploymentsPreparedModel;
            const input: SmartServiceTaskInputDescription = { name: 'process_deployment.bpmn-task.selection', type: 'text', value: '' };
            component.generateInputForProcessElement(input, 'bpmn-task');

            const fieldId = component.smartServiceInputs[component.smartServiceInputs.length - 1].id;
            expect(component.availableProcessIotSelections).toEqual([
                { name: 'connection state of generated for Measure', value: '{"device_connection": ${' + fieldId + '}}' },
                { name: 'generated for Measure', value: '${' + fieldId + '}' },
            ]);
            expect(input.value).toBe('${' + fieldId + '}');
        });
    });

    describe('runtime devices of a process deployment', () => {
        const devicesKey = 'process_deployment.devices';
        const withDevices = (value: string) => init([{ name: devicesKey, type: 'text', value }], [air, water], 'process_deployment');

        it('accepts no devices, a list of device ids and a value only known at runtime', () => {
            for (const value of ['', '[]', '["urn:infai:ses:device:1", "urn:infai:ses:device:2"]', '${targets}', '["${trigger}"]']) {
                TestBed.resetTestingModule();
                withDevices(value);
                expect(component.processDevicesProblem()).withContext(value).toBe('');
                expect(component.isInvalid()).withContext(value).toBeFalse();
            }
        });

        // the automation-engine fails the task on them instead of placing the process unnoticed
        it('blocks Save on values the engine rejects', () => {
            for (const value of ['urn:infai:ses:device:1', '{"id":"urn:infai:ses:device:1"}', '[1]', '["a",']) {
                TestBed.resetTestingModule();
                withDevices(value);
                expect(component.processDevicesProblem()).withContext(value).toContain('JSON list of device ids');
                expect(component.isInvalid()).withContext(value).toBeTrue();
            }
        });

        it('saves the devices with the task', () => {
            withDevices('');
            component.processDevices = '["urn:infai:ses:device:1"]';
            component.ok();
            const result = dialogRef.close.calls.mostRecent().args[0] as SmartServiceTaskDescription;
            expect(result.inputs.find(input => input.name === devicesKey)?.value).toBe('["urn:infai:ses:device:1"]');
        });

        it('keeps the devices when another process model is chosen', () => {
            withDevices('["urn:infai:ses:device:1"]');
            const deployments = TestBed.inject(DeploymentsService) as unknown as Spy<DeploymentsService>;
            deployments.getPreparedDeployments.and.returnValue(of({ id: 'other-model', name: 'other', elements: [] } as unknown as V2DeploymentsPreparedModel));
            component.ensureProcessTaskParameter('other-model');
            expect(component.processDevices).toBe('["urn:infai:ses:device:1"]');
        });
    });

    // SNRGY-3951: a placeholder in the deployment name was replaced by the name of the model on reopening
    describe('deployment name of a process deployment', () => {
        const modelKey = 'process_deployment.process_model_id';
        const nameKey = 'process_deployment.name';
        const prepared = (id: string, name: string) => ({ id, name, elements: [] } as unknown as V2DeploymentsPreparedModel);
        const reopen = (name: string) => init([{ name: modelKey, type: 'text', value: 'm1' }, { name: nameKey, type: 'text', value: name }],
            [air, water], 'process_deployment', false, [], [], prepared('m1', 'Model One'));

        it('keeps a stored name with a placeholder when the dialog opens again', () => {
            reopen('${name} heating');
            expect(component.processProcessName).toBe('${name} heating');
        });

        it('saves the stored name unchanged', () => {
            reopen('${name} heating');
            component.ok();
            const result = dialogRef.close.calls.mostRecent().args[0] as SmartServiceTaskDescription;
            expect(result.inputs.find(input => input.name === nameKey)?.value).toBe('${name} heating');
        });

        it('takes the name of another process model when one is chosen', () => {
            reopen('${name} heating');
            const deployments = TestBed.inject(DeploymentsService) as unknown as Spy<DeploymentsService>;
            deployments.getPreparedDeployments.and.returnValue(of(prepared('m2', 'Model Two')));
            component.ensureProcessTaskParameter('m2');
            expect(component.processProcessName).toBe('Model Two');
        });

        it('takes the name of the model when the task had none', () => {
            init([{ name: modelKey, type: 'text', value: 'm1' }], [air, water], 'process_deployment', false, [], [], prepared('m1', 'Model One'));
            expect(component.processProcessName).toBe('Model One');
        });
    });

    describe('copy criteria from an input (SNRGY-2404)', () => {
        const setLamp = { interaction: 'request', function_id: 'set', device_class_id: 'lamp' };
        const getAir = { interaction: 'event', function_id: 'get', aspect_id: air.id, aspect_ids: [air.id] };
        const field = (id: string, label: string, criteria: object[]) => ({
            id, label, type: 'string', default_value: '',
            properties: [{ id: 'iot', value: 'device' }, { id: 'criteria_list', value: JSON.stringify(criteria) }],
        });
        const startInputs = (): SmartServiceInputsDescription => ({ inputs: [field('devices', 'Devices', [setLamp, getAir])] });
        const open = (topic = 'watcher', render = false, incoming: { source: BpmnElement }[] = [], own = startInputs()) =>
            init([{ name: watchKey, type: 'text', value: '[{"interaction":"request","function_id":"old"}]' }], [air, water], topic, render,
                incoming, [], undefined, own);
        const saved = () => dialogRef.close.calls.mostRecent().args[0] as SmartServiceTaskDescription;

        it('offers every criteria to the watcher, and to analytics only those that select events', () => {
            open();
            expect(component.watcherInputCriteria.map((o) => [o.input, o.criteria.function_id])).toEqual([['Devices', 'set'], ['Devices', 'get']]);
            expect(component.analyticsInputCriteria.map((o) => o.criteria.function_id)).toEqual(['get']);
        });

        it('writes the copy as the watcher criteria and leaves the input unchanged, also after editing the copy', () => {
            open();
            component.copyInputCriteria(watched()[0], component.watcherInputCriteria[1]);
            component.setAspects(watched()[0], [water.id]);
            expect(JSON.parse(savedWatcherCriteria() as string)).toEqual([
                { interaction: 'event', function_id: 'get', aspect_id: water.id, aspect_ids: [water.id] },
            ]);
            const criteriaList = saved().smartServiceInputs.inputs[0].properties.find((p) => p.id === 'criteria_list')?.value;
            expect(JSON.parse(criteriaList as string)).toEqual([setLamp, getAir]);
        });

        it('copies through the menu of a watcher criteria', () => {
            open('watcher', true);
            fixture.detectChanges();
            const button = fixture.nativeElement.querySelector('button.copy-from-input') as HTMLButtonElement;
            expect(button.disabled).toBeFalse();
            button.click();
            fixture.detectChanges();
            const items = Array.from(document.querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item'));
            expect(items.map((item) => item.textContent?.trim())).toEqual(['Devices: request | lamp | set', 'Devices: event | Air | get']);
            items[1].click();
            expect(watched()).toEqual([getAir]);
        });

        it('offers nothing to copy without criteria in the inputs', () => {
            open('watcher', true, [], { inputs: [] });
            fixture.detectChanges();
            expect((fixture.nativeElement.querySelector('button.copy-from-input') as HTMLButtonElement).disabled).toBeTrue();
        });

        it('offers the inputs of the default start event to a task behind a maintenance procedure', () => {
            const defaultStart = {
                $type: 'bpmn:StartEvent',
                extensionElements: { values: [{ $type: 'camunda:FormData', fields: [{
                    id: 'sensors', label: 'Sensors',
                    properties: { values: [{ id: 'iot', value: 'device' }, { id: 'criteria_list', value: JSON.stringify([getAir]) }] },
                }] }] },
            };
            const procedure = { $type: 'bpmn:StartEvent', eventDefinitions: [{ $type: 'bpmn:MessageEventDefinition' }] } as Record<string, unknown>;
            procedure['$parent'] = { flowElements: [procedure, defaultStart] };
            open('watcher', false, [{ source: { id: 'Procedure', businessObject: procedure } as unknown as BpmnElement }],
                { inputs: [field('devices', 'Devices', [setLamp])] });
            expect(component.watcherInputCriteria.map((o) => [o.input, o.criteria.function_id])).toEqual([['Devices', 'set'], ['Sensors', 'get']]);
            component.ok();
            expect(saved().smartServiceInputs.inputs.map((input) => input.id)).toEqual(['devices']);
        });
    });
});
