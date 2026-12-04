/*
 * Copyright 2020 InfAI (CC SES)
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
import { MatDialogModule } from '@angular/material/dialog';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { CoreModule } from '../../../../core/core.module';
import { MatTabsModule } from '@angular/material/tabs';
import { InfiniteScrollModule } from 'ngx-infinite-scroll';
import { DevicesModule } from '../../../devices/devices.module';
import { ActivatedRoute, Router } from '@angular/router';
import { ProcessDeploymentsConfigComponent } from './deployments-config.component';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { V2DeploymentsPreparedModel } from '../shared/deployments-prepared-v2.model';
import { DeploymentsService } from '../shared/deployments.service';
import { of, throwError } from 'rxjs';
import { MatFormFieldModule } from '@angular/material/form-field';
import { ReactiveFormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { ProcessesModule } from '../../processes.module';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { FormGroup } from '@angular/forms';
import { DeploymentsConfigInitializerService } from './shared/deployments-config-initializer.service';
import { DeploymentsSelectionPathOptionModel, GenericEventSourceModel, V2DeploymentsPreparedFilterCriteriaModel } from '../shared/deployments-prepared-v2.model';
import { HubModel } from '../../../devices/networks/shared/networks.model';
import { PipelineRegistryService } from '../../../data/pipeline-registry/shared/pipeline-registry.service';
import { PipelineModel } from '../../../data/pipeline-registry/shared/pipeline.model';
import { AuthorizationService } from '../../../../core/services/authorization.service';
import { AuthorizationServiceMock } from '../../../../core/services/authorization.service.mock';
import { DeviceInstancesService } from '../../../devices/device-instances/shared/device-instances.service';
import { DeviceInstanceModel, DeviceInstancesTotalModel } from '../../../devices/device-instances/shared/device-instances.model';

const nullPath = { path: '', characteristicId: '', aspectNode: Object({}), aspectNodes: undefined, functionId: '', isVoid: false, value: null, type: '', configurables: [] };
// setSelectedPathOption(ctrl, null) writes aspectNodes as [] rather than leaving it undefined, unlike the pristine form init above.
const nullPathReset = { ...nullPath, aspectNodes: [] };

describe('ProcessDeploymentsConfigComponent', () => {
    let component: ProcessDeploymentsConfigComponent;
    let fixture: ComponentFixture<ProcessDeploymentsConfigComponent>;

    const routerSpy: Spy<Router> = createSpyFromClass<Router>(Router);
    const deploymentsServiceSpy: Spy<DeploymentsService> = createSpyFromClass<DeploymentsService>(DeploymentsService);
    const pipelineRegistryServiceSpy: Spy<PipelineRegistryService> = createSpyFromClass<PipelineRegistryService>(PipelineRegistryService);
    pipelineRegistryServiceSpy.getPipelines.and.returnValue(of([]));
    const deviceInstancesServiceSpy: Spy<DeviceInstancesService> = createSpyFromClass<DeviceInstancesService>(DeviceInstancesService);
    deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(of({ result: [], total: 0 }));

    function initSpies(): void {
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            imports: [MatDialogModule,
                MatSnackBarModule,
                CoreModule,
                MatTabsModule,
                InfiniteScrollModule,
                DevicesModule,
                MatFormFieldModule,
                ReactiveFormsModule,
                MatInputModule,
                NoopAnimationsModule,
                ProcessesModule, ProcessDeploymentsConfigComponent],
            providers: [
                { provide: Router, useValue: routerSpy },
                { provide: DeploymentsService, useValue: deploymentsServiceSpy },
                { provide: PipelineRegistryService, useValue: pipelineRegistryServiceSpy },
                { provide: DeviceInstancesService, useValue: deviceInstancesServiceSpy },
                { provide: AuthorizationService, useClass: AuthorizationServiceMock },
                {
                    provide: ActivatedRoute,
                    useValue: {
                        snapshot: {
                            queryParams: {
                                processId: '4711',
                            },
                        },
                    },
                },
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting(),
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(ProcessDeploymentsConfigComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    }

    it('should create', () => {
        deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(null));
        deploymentsServiceSpy.getConfigurables.and.returnValue(of(null));
        initSpies();
        expect(component).toBeTruthy();
    });

    it('test simple process and service auto selection', () => {
        const simpleProcess = {
            version: 3,
            description: '',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            elements: [
                {
                    bpmn_id: 'Task_0imkg6m',
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    task: {
                        parameter: {},
                        retries: 0,
                        selection: {
                            filter_criteria: {
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                            },
                            selected_device_id: '',
                            selected_service_id: '',
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,
                            selected_path: nullPath,
                            selected_path_option: undefined,
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: {
                                        'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9': [
                                            {
                                                path: 'value.root.value',
                                                characteristicId: 'testCharacteristic',
                                            },
                                        ],
                                    },
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:20b915d4-5d1e-4446-b721-64c1481a0143',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:fa650f74-0552-4819-9b2c-f56498e070a0',
                                            name: 'setOnService1',
                                        },
                                        {
                                            id: '87d5e964-b9c7-4e86-8d66-3bc9302c934e',
                                            name: 'setOnService2',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lampe_ein',
        };
        deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(simpleProcess));
        deploymentsServiceSpy.getConfigurables.and.returnValue(of(null));
        initSpies();
        const selectedDeviceIdControl = component.deploymentFormGroup.get(['elements', 0, 'task', 'selection', 'selected_device_id']);
        // set device id of first device in selectionOption => selectionOptionIndex = 0
        if (selectedDeviceIdControl) {
            selectedDeviceIdControl.patchValue('urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b');
        }
        component.changeTaskSelectionOption(0, 0);
        expect(component.processId).toBe('4711');
        expect(component.deploymentId).toBeUndefined();
        expect(component.deploymentFormGroup.getRawValue()).toEqual({
            version: 3,
            description: 'no description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            start_parameter: [],
            incident_handling: {
                restart: false,
                notify: true
            },
            elements: [
                {
                    bpmn_id: 'Task_0imkg6m',
                    group: null,
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    message_event: null,
                    conditional_event: null,
                    notification: null,
                    task: {
                        parameter: {},
                        retries: 0,
                        selection: {
                            filter_criteria: {
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                            },
                            selected_device_id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                            selected_service_id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: {
                                path: 'value.root.value',
                                characteristicId: 'testCharacteristic',
                                aspectNode: Object({}),
                                aspectNodes: [],
                                functionId: '',
                                isVoid: false,
                                value: null,
                                type: '',
                                configurables: [],
                            },
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 0,
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: {
                                        'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9': [
                                            {
                                                path: 'value.root.value',
                                                characteristicId: 'testCharacteristic',
                                            },
                                        ],
                                    },
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:20b915d4-5d1e-4446-b721-64c1481a0143',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:fa650f74-0552-4819-9b2c-f56498e070a0',
                                            name: 'setOnService1',
                                        },
                                        {
                                            id: '87d5e964-b9c7-4e86-8d66-3bc9302c934e',
                                            name: 'setOnService2',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lampe_ein',
        });

        // set device id of seconde device in selectionOption => selectionOptionIndex = 1
        if (selectedDeviceIdControl) {
            selectedDeviceIdControl.patchValue('urn:infai:ses:device:20b915d4-5d1e-4446-b721-64c1481a0143');
        }
        component.changeTaskSelectionOption(0, 1);
        expect(component.deploymentFormGroup.getRawValue()).toEqual({
            version: 3,
            description: 'no description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            start_parameter: [],
            incident_handling: {
                restart: false,
                notify: true
            },
            elements: [
                {
                    bpmn_id: 'Task_0imkg6m',
                    group: null,
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    message_event: null,
                    conditional_event: null,
                    notification: null,
                    task: {
                        parameter: {},
                        retries: 0,
                        selection: {
                            filter_criteria: {
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                            },
                            selected_device_id: 'urn:infai:ses:device:20b915d4-5d1e-4446-b721-64c1481a0143',
                            selected_service_id: null,
                            selected_device_group_id: null,
                            show: true,
                            selection_options_index: 1,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: {
                                        'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9': [
                                            {
                                                path: 'value.root.value',
                                                characteristicId: 'testCharacteristic',
                                            },
                                        ],
                                    },
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:20b915d4-5d1e-4446-b721-64c1481a0143',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:fa650f74-0552-4819-9b2c-f56498e070a0',
                                            name: 'setOnService1',
                                        },
                                        {
                                            id: '87d5e964-b9c7-4e86-8d66-3bc9302c934e',
                                            name: 'setOnService2',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lampe_ein',
        });
    });

    it('test lane process and auto selection of device and services', () => {
        const laneProcess = {
            version: 3,
            description: 'description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            elements: [
                {
                    bpmn_id: 'Task_1954wep',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0pciieh',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT10S',
                    },
                    notification: null,
                    message_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_1qz61o8',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setColorFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    task: {
                        retries: 0,
                        parameter: {
                            'inputs.b': '0',
                            'inputs.g': '0',
                            'inputs.r': '0',
                        },

                        selection: {
                            filter_criteria: {
                                characteristic_id: 'urn:infai:ses:characteristic:5b4eea52-e8e5-4e80-9455-0382f81a1b43',
                                function_id: 'urn:infai:ses:controlling-function:c54e2a89-1fb8-4ecb-8993-a7b40b355599',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:98e7baf9-a0ba-4b43-acdf-2d2b915ac69d',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0yhxn55',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT2M',
                    },
                    notification: null,
                    message_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_0m8q0z5',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOffStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:2f35150b-9df7-4cad-95bc-165fa00219fd',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:be1461ee-903d-46a2-9a28-1d7cb03b1c63',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lamp_in_Lane',
        } as V2DeploymentsPreparedModel;
        deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(laneProcess));
        initSpies();
        const selectedDeviceIdControl = component.deploymentFormGroup.get(['elements', 0, 'task', 'selection', 'selected_device_id']);
        // set device id of first device in selectionOption => selectionOptionIndex = 0
        if (selectedDeviceIdControl) {
            selectedDeviceIdControl.patchValue('urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2');
        }
        component.changeTaskSelectionOption(0, 2);
        expect(component.deploymentFormGroup.getRawValue() as V2DeploymentsPreparedModel).toEqual({
            version: 3,
            description: 'description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            start_parameter: [],
            incident_handling: {
                restart: false,
                notify: true
            },
            elements: [
                {
                    bpmn_id: 'Task_1954wep',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},
                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                            selected_service_id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 2,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0pciieh',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT10S',
                        durationUnits: { years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 10 },
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_1qz61o8',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setColorFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {
                            'inputs.b': '0',
                            'inputs.g': '0',
                            'inputs.r': '0',
                        },
                        selection: {
                            filter_criteria: {
                                characteristic_id: 'urn:infai:ses:characteristic:5b4eea52-e8e5-4e80-9455-0382f81a1b43',
                                function_id: 'urn:infai:ses:controlling-function:c54e2a89-1fb8-4ecb-8993-a7b40b355599',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:98e7baf9-a0ba-4b43-acdf-2d2b915ac69d',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                            selected_service_id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 2,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0yhxn55',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT2M',
                        durationUnits: { years: 0, months: 0, days: 0, hours: 0, minutes: 2, seconds: 0 },
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_0m8q0z5',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOffStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:2f35150b-9df7-4cad-95bc-165fa00219fd',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:be1461ee-903d-46a2-9a28-1d7cb03b1c63',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                            selected_service_id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 2,
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lamp_in_Lane',
        } as V2DeploymentsPreparedModel);
    });

    it('test lane process auto selection of device-group', () => {
        const laneProcess = {
            version: 3,
            description: 'description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            elements: [
                {
                    bpmn_id: 'Task_1954wep',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0pciieh',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT10S',
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_1qz61o8',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setColorFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {
                            'inputs.b': '0',
                            'inputs.g': '0',
                            'inputs.r': '0',
                        },

                        selection: {
                            filter_criteria: {
                                characteristic_id: 'urn:infai:ses:characteristic:5b4eea52-e8e5-4e80-9455-0382f81a1b43',
                                function_id: 'urn:infai:ses:controlling-function:c54e2a89-1fb8-4ecb-8993-a7b40b355599',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:98e7baf9-a0ba-4b43-acdf-2d2b915ac69d',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0yhxn55',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT2M',
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_0m8q0z5',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOffStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:2f35150b-9df7-4cad-95bc-165fa00219fd',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:be1461ee-903d-46a2-9a28-1d7cb03b1c63',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: null,
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPath,
                            selected_path_option: undefined,
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lamp_in_Lane',
        } as V2DeploymentsPreparedModel;
        deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(laneProcess));
        initSpies();
        component.changeTaskSelectionOption(0, 3);
        expect(component.deploymentFormGroup.getRawValue()).toEqual({
            version: 3,
            description: 'description',
            diagram: {
                svg: '',
                xml_raw: '',
                xml_deployed: '',
            },
            start_parameter: [],
            incident_handling: {
                restart: false,
                notify: true
            },
            elements: [
                {
                    bpmn_id: 'Task_1954wep',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOnStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:79e7914b-f303-4a7d-90af-dee70db05fd9',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:9ce22b54-3538-475b-bbfd-09056449f8f9',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:4535f01d-051f-4644-a747-e01c86aa3943',
                                            name: 'setOnService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 3,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0pciieh',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT10S',
                        durationUnits: { years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 10 },
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_1qz61o8',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setColorFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {
                            'inputs.b': '0',
                            'inputs.g': '0',
                            'inputs.r': '0',
                        },
                        selection: {
                            filter_criteria: {
                                characteristic_id: 'urn:infai:ses:characteristic:5b4eea52-e8e5-4e80-9455-0382f81a1b43',
                                function_id: 'urn:infai:ses:controlling-function:c54e2a89-1fb8-4ecb-8993-a7b40b355599',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:98e7baf9-a0ba-4b43-acdf-2d2b915ac69d',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:1b0ef253-16f7-4b65-8a15-fe79fccf7e70',
                                            name: 'setColorService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 3,
                        },
                    },
                },
                {
                    bpmn_id: 'IntermediateThrowEvent_0yhxn55',
                    group: 'pool:Lane_Lamp',
                    name: '',
                    order: 0,
                    time_event: {
                        type: 'timeDuration',
                        time: 'PT2M',
                        durationUnits: { years: 0, months: 0, days: 0, hours: 0, minutes: 2, seconds: 0 },
                    },
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: null,
                },
                {
                    bpmn_id: 'Task_0m8q0z5',
                    group: 'pool:Lane_Lamp',
                    name: 'Lamp setOffStateFunction',
                    order: 0,
                    time_event: null,
                    notification: null,
                    message_event: null,
                    conditional_event: null,
                    task: {
                        retries: 0,
                        parameter: {},

                        selection: {
                            filter_criteria: {
                                characteristic_id: '',
                                function_id: 'urn:infai:ses:controlling-function:2f35150b-9df7-4cad-95bc-165fa00219fd',
                                device_class_id: 'urn:infai:ses:device-class:14e56881-16f9-4120-bb41-270a43070c86',
                                aspect_id: null,
                            },
                            selection_options: [
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:7fbd37f6-ff3b-46ae-8805-3ca89766893b',
                                        name: 'LIFX Color Bulb 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:be1461ee-903d-46a2-9a28-1d7cb03b1c63',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:5d9ffa2d-c3fc-4f56-80aa-2809c6dea757',
                                        name: 'Hue color lamp 1',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: {
                                        id: 'urn:infai:ses:device:25491149-c826-44a7-a22b-4f1e2d5a78a2',
                                        name: 'Hue color lamp 2',
                                    },
                                    services: [
                                        {
                                            id: 'urn:infai:ses:service:562c2a95-5edd-4d11-8ce4-dde9a788001e',
                                            name: 'setOffService',
                                        },
                                    ],
                                    device_group: null,
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                                {
                                    device: null,
                                    services: [],
                                    device_group: {
                                        id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                                        name: 'group1',
                                    },
                                    import: null,
                                    importType: null,
                                    path_options: null,
                                },
                            ],
                            selected_device_id: null,
                            selected_service_id: null,
                            selected_device_group_id: 'urn:infai:ses:device-group:foo-bar-batz-group-1',
                            selected_import_id: null,
                            selected_generic_event_source: null,

                            selected_path: nullPathReset,
                            selected_path_option: undefined,
                            show: false,
                            selection_options_index: 3,
                        },
                    },
                },
            ],
            executable: true,
            id: '',
            name: 'Lamp_in_Lane',
        });
    });

    it('clears aspectNodes when the newly selected option does not carry the key, instead of keeping the previous list', () => {
        deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(null));
        deploymentsServiceSpy.getConfigurables.and.returnValue(of(null));
        initSpies();

        const initializer = TestBed.inject(DeploymentsConfigInitializerService);
        const ctrl = initializer.iniPathOptionFormControl(null, false) as FormGroup;

        const withAspectNodes: DeploymentsSelectionPathOptionModel = {
            path: 'value.a', characteristicId: 'char1', aspectNode: { id: 'urn:infai:ses:aspect:x' } as any,
            aspectNodes: [{ id: 'urn:infai:ses:aspect:x' } as any], functionId: 'func1', isVoid: false,
            value: null, type: 'string', configurables: [],
        };
        component.setSelectedPathOption(ctrl, withAspectNodes);
        expect(ctrl.getRawValue().aspectNodes).toEqual([{ id: 'urn:infai:ses:aspect:x' }]);

        const withoutAspectNodesKey = { ...withAspectNodes };
        delete (withoutAspectNodesKey as any).aspectNodes;
        component.setSelectedPathOption(ctrl, withoutAspectNodesKey);
        expect(ctrl.getRawValue().aspectNodes).toEqual([]);
    });

    describe('analytics operators as event source', () => {
        // a catch event without device criteria, as the automation-engine prepares it
        function eventDeployment(selectedGenericEventSource: GenericEventSourceModel | null): V2DeploymentsPreparedModel {
            return {
                id: '', name: 'Thermostat', description: '', version: 3, executable: true,
                diagram: { svg: '', xml_raw: '', xml_deployed: '' },
                elements: [{
                    bpmn_id: 'IntermediateCatchEvent_19vzrj3', group: null, name: 'Get New Timer', order: 0,
                    time_event: null, notification: null, message_event: null, task: null,
                    conditional_event: {
                        event_id: '', script: '', value_variable: 'value', variables: {}, qos: 0,
                        selection: {
                            filter_criteria: {} as V2DeploymentsPreparedFilterCriteriaModel,
                            selected_device_id: null, selected_service_id: null, selected_device_group_id: null, selected_import_id: null,
                            selected_generic_event_source: selectedGenericEventSource,
                            selected_path: null,
                            selection_options: [],
                        },
                    },
                }],
            };
        }

        const pipelines = [
            { id: 'p1', name: 'Lueften', userId: 'test', operators: [
                { id: 'o1', name: 'stopping', deploymentType: 'cloud' },
                { id: 'o2', name: 'local-stopping', deploymentType: 'local' },
            ] },
            { id: 'p2', name: 'Foreign', userId: 'someone-else', operators: [{ id: 'o1', name: 'stopping', deploymentType: 'cloud' }] },
        ] as unknown as PipelineModel[];

        afterEach(() => {
            pipelineRegistryServiceSpy.getPipelines.and.returnValue(of([]));
        });

        it('offers the cloud operators of the own pipelines and selects one as generic event source', () => {
            pipelineRegistryServiceSpy.getPipelines.and.returnValue(of(pipelines));
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment(null)));
            initSpies();

            const options = component.optionGroups.get(0) || [];
            expect(options.map((o) => component.getViewValue(o))).toEqual(['Lueften / stopping']);
            expect(options[0].group).toBe('Analytics');

            component.changeConditionalEventSelectionOption(0, 0);
            const selection = component.deploymentFormGroup.getRawValue().elements[0].conditional_event.selection;
            expect(selection.selected_generic_event_source).toEqual({ filter_type: 'operatorId', filter_ids: 'p1:o1', topic: 'analytics-stopping' });
            expect(selection.selected_device_id).toBeNull();
            expect(selection.selected_import_id).toBeNull();
            expect(selection.selected_path.path).toBe('');
            expect(component.elementsFormArray.at(0).get('conditional_event.selection.selected_path.path')?.errors).toBeNull();
        });

        it('shows the operator of a stored deployment as selected', () => {
            pipelineRegistryServiceSpy.getPipelines.and.returnValue(of(pipelines));
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment({ filter_type: 'operatorId', filter_ids: 'p1:o1', topic: '' })));
            initSpies();

            const selection = component.deploymentFormGroup.getRawValue().elements[0].conditional_event.selection;
            expect(selection.selection_options_index).toBe(0);
        });

        it('does not offer analytics operators for a deployment to a hub', () => {
            pipelineRegistryServiceSpy.getPipelines.and.returnValue(of(pipelines));
            // a fresh deployment per request, as over HTTP
            deploymentsServiceSpy.getPreparedDeployments.and.callFake(() => of(eventDeployment(null)));
            initSpies();
            expect(component.optionGroups.get(0)?.length).toBe(1);
            // choosing a hub loads the deployment again, for the hub
            component.selectedHubForm.setValue({ id: 'hub-1', name: 'Hub', device_local_ids: null } as HubModel);
            expect(component.optionGroups.get(0)).toEqual([]);
        });
    });

    describe('device connection state as event source', () => {
        // a catch event without device criteria, as the automation-engine prepares it
        function eventDeployment(selectedGenericEventSource: GenericEventSourceModel | null): V2DeploymentsPreparedModel {
            return {
                id: '', name: 'Thermostat', description: '', version: 3, executable: true,
                diagram: { svg: '', xml_raw: '', xml_deployed: '' },
                elements: [{
                    bpmn_id: 'IntermediateCatchEvent_19vzrj3', group: null, name: 'Get New Timer', order: 0,
                    time_event: null, notification: null, message_event: null, task: null,
                    conditional_event: {
                        event_id: '', script: '', value_variable: 'value', variables: {}, qos: 0,
                        selection: {
                            filter_criteria: {} as V2DeploymentsPreparedFilterCriteriaModel,
                            selected_device_id: null, selected_service_id: null, selected_device_group_id: null, selected_import_id: null,
                            selected_generic_event_source: selectedGenericEventSource,
                            selected_path: null,
                            selection_options: [],
                        },
                    },
                }],
            };
        }

        const devices = [{ id: 'd1', name: 'Philips FTV' }, { id: 'd2', name: 'Lamp' }] as DeviceInstanceModel[];
        const instances = (list: DeviceInstanceModel[]) => of({ result: list, total: list.length } as DeviceInstancesTotalModel);

        afterEach(() => {
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(of({ result: [], total: 0 }));
        });

        it('offers the devices as group Device connection and selects one as generic event source', () => {
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(instances(devices));
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment(null)));
            initSpies();

            const options = component.optionGroups.get(0) || [];
            expect(options.map((o) => component.getViewValue(o))).toEqual(['Philips FTV / connection state', 'Lamp / connection state']);
            expect(options.map((o) => o.group)).toEqual(['Device connection', 'Device connection']);

            component.changeConditionalEventSelectionOption(0, 0);
            const selection = component.deploymentFormGroup.getRawValue().elements[0].conditional_event.selection;
            expect(selection.selected_generic_event_source).toEqual({ filter_type: 'connectionState', filter_ids: 'd1', topic: '' });
            expect(selection.selected_device_id).toBeNull();
            expect(selection.selected_device_group_id).toBeNull();
            expect(selection.selected_import_id).toBeNull();
            expect(selection.selected_path.path).toBe('');
            expect(component.elementsFormArray.at(0).get('conditional_event.selection.selected_path.path')?.errors).toBeNull();
        });

        it('shows the device of a stored deployment as selected', () => {
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(instances(devices));
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment({ filter_type: 'connectionState', filter_ids: 'd2', topic: '' })));
            initSpies();

            const selection = component.deploymentFormGroup.getRawValue().elements[0].conditional_event.selection;
            expect(selection.selection_options_index).toBe(1);
        });

        it('offers the devices of the chosen hub, and loads each target once', () => {
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(instances(devices));
            // a fresh deployment per request, as over HTTP
            deploymentsServiceSpy.getPreparedDeployments.and.callFake(() => of(eventDeployment(null)));
            initSpies();
            expect(component.optionGroups.get(0)?.length).toBe(2);

            deviceInstancesServiceSpy.getDeviceInstances.calls.reset();
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(instances([{ id: 'h1', name: 'Hub device' } as DeviceInstanceModel]));
            component.selectedHubForm.setValue({ id: 'hub-1', name: 'Hub', device_local_ids: null } as HubModel);
            expect(deviceInstancesServiceSpy.getDeviceInstances).toHaveBeenCalledOnceWith(jasmine.objectContaining({ hubId: 'hub-1' }));
            expect((component.optionGroups.get(0) || []).map((o) => component.getViewValue(o))).toEqual(['Hub device / connection state']);

            // back on the platform the devices are not loaded again
            component.selectedHubForm.setValue({ id: '', name: 'Platform', device_local_ids: null } as HubModel);
            expect(deviceInstancesServiceSpy.getDeviceInstances).toHaveBeenCalledTimes(1);
            expect(component.optionGroups.get(0)?.length).toBe(2);
        });

        it('offers nothing when the devices come back empty', () => {
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment(null)));
            initSpies();
            expect(component.optionGroups.get(0)).toEqual([]);
        });

        it('does not request the devices for a deployment without conditional events', () => {
            const withoutConditionalEvent = eventDeployment(null);
            withoutConditionalEvent.elements[0].conditional_event = null;
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(withoutConditionalEvent));
            deviceInstancesServiceSpy.getDeviceInstances.calls.reset();
            initSpies();
            expect(deviceInstancesServiceSpy.getDeviceInstances).not.toHaveBeenCalled();
            expect(component.ready).toBeTrue();
        });

        it('opens the dialog without connection options when the devices fail to load', () => {
            deviceInstancesServiceSpy.getDeviceInstances.and.returnValue(throwError(() => new Error('devices unavailable')));
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(eventDeployment(null)));
            initSpies();
            expect(component.ready).toBeTrue();
            expect(component.deployment).not.toBeNull();
            expect(component.optionGroups.get(0)).toEqual([]);
        });
    });

    describe('task option with only a device', () => {
        const deployment = {
            id: '', name: 'Lamp', description: '', version: 3, executable: true,
            diagram: { svg: '', xml_raw: '', xml_deployed: '' },
            elements: [{
                bpmn_id: 'Task_1', group: null, name: 'Measure', order: 0,
                time_event: null, notification: null, message_event: null, conditional_event: null,
                task: {
                    parameter: {}, retries: 0,
                    selection: {
                        filter_criteria: {} as V2DeploymentsPreparedFilterCriteriaModel,
                        selected_device_id: null, selected_service_id: null, selected_device_group_id: null, selected_import_id: null,
                        selected_generic_event_source: null, selected_path: null,
                        selection_options: [{
                            device: { id: 'd1', name: 'Lamp' }, services: [], device_group: null, import: null, importType: null, path_options: null,
                        }],
                    },
                },
            }],
        } as unknown as V2DeploymentsPreparedModel;

        it('saves the device without a service and finds the option again', () => {
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(deployment));
            initSpies();

            component.changeTaskSelectionOption(0, 0);
            const selection = component.deploymentFormGroup.getRawValue().elements[0].task.selection;
            expect(selection.selected_device_id).toBe('d1');
            expect(selection.selected_service_id).toBeNull();
            expect(selection.selection_options_index).toBe(0);

            const option = (component.optionGroups.get(0) || [])[0];
            expect(component.getTaskIndex(component.getElement(0))(option)).toBe(0);
        });

        it('is valid without a path once the device without services is chosen', () => {
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(deployment));
            initSpies();
            const selectionGroup = component.elementsFormArray.at(0).get('task.selection');
            expect(selectionGroup?.valid).toBeFalse();

            component.changeTaskSelectionOption(0, 0);
            expect(selectionGroup?.valid).toBeTrue();
            expect(selectionGroup?.get('selected_device_id')?.value).toBe('d1');
            expect(selectionGroup?.get('selected_service_id')?.value).toBeNull();
            expect(component.elementsFormArray.at(0).get('task.selection.selected_path.path')?.errors).toBeNull();
        });
    });

    describe('task options under the heading of their kind (SNRGY-5200)', () => {
        const pathOption = { path: 'state', characteristicId: '', functionId: 'set-on', isVoid: false, value: 'ON', type: 'https://schema.org/Text', aspectNodes: [], configurables: [] };
        const device = (id: string, name: string) => ({
            device: { id, name }, services: [{ id: 's-' + id, name: 'Set On' }], device_group: null, import: null, importType: null,
            path_options: { ['s-' + id]: [pathOption] },
        });
        // the order of the automation-engine: by name across all kinds, so the device group generated for a
        // device follows it, and a group named before every device comes first
        const deployment = {
            id: '', name: 'Plug', description: '', version: 3, executable: true,
            diagram: { svg: '', xml_raw: '', xml_deployed: '' },
            elements: [{
                bpmn_id: 'Task_1', group: null, name: 'Set Device On', order: 0,
                time_event: null, notification: null, message_event: null, conditional_event: null,
                task: {
                    parameter: {}, retries: 0,
                    selection: {
                        filter_criteria: {} as V2DeploymentsPreparedFilterCriteriaModel,
                        selected_device_id: null, selected_service_id: null, selected_device_group_id: null, selected_import_id: null,
                        selected_generic_event_source: null, selected_path: null,
                        selection_options: [
                            { device: null, services: [], device_group: { id: 'g-aaa', name: 'Aaa' }, import: null, importType: null },
                            device('d-alpha', 'Alpha'),
                            device('d-plug', 'Plug'),
                            { device: null, services: [], device_group: { id: 'g-plug', name: 'Plug' }, import: null, importType: null },
                        ],
                    },
                },
            }],
        } as unknown as V2DeploymentsPreparedModel;

        // what the tests use of the ng-select inside the mtx-select of the task, which builds the panel from the items
        interface DropdownEntry { label?: string; value: { group?: string }; children?: DropdownEntry[] }
        interface Dropdown {
            itemsList: { items: DropdownEntry[]; filteredItems: DropdownEntry[] };
            toggleItem(entry: DropdownEntry | undefined): void;
        }
        function taskSelect(): Dropdown {
            const select = fixture.debugElement.query(By.css('mtx-select[formcontrolname="selection_options_index"]'));
            return select.componentInstance.ngSelect;
        }

        it('lists the devices first and the device groups after them, each under its heading', () => {
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(JSON.parse(JSON.stringify(deployment))));
            initSpies();

            expect(component.selectionItems.get(0)).toEqual([
                { value: 1, label: 'Alpha', group: 'Devices' },
                { value: 2, label: 'Plug', group: 'Devices' },
                { value: 0, label: 'Aaa', group: 'Device-Groups' },
                { value: 3, label: 'Plug', group: 'Device-Groups' },
            ]);
            const headings = taskSelect().itemsList.filteredItems.filter((item) => item.children).map((item) => item.label);
            expect(headings).toEqual(['Devices', 'Device-Groups']);
        });

        it('tells entries of the same name under one heading apart by their id, and leaves the others alone', () => {
            const withNamesakes = JSON.parse(JSON.stringify(deployment)) as V2DeploymentsPreparedModel;
            withNamesakes.elements[0].task?.selection.selection_options.push(
                { device: null, services: [], device_group: { id: 'urn:infai:ses:device-group:1111', name: 'Leistung' }, import: null, importType: null, path_options: null },
                { device: null, services: [], device_group: { id: 'urn:infai:ses:device-group:2222', name: 'Leistung' }, import: null, importType: null, path_options: null },
            );
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(withNamesakes));
            initSpies();

            const groups = (component.selectionItems.get(0) || []).filter((item) => item.group === 'Device-Groups');
            expect(groups).toEqual([
                { value: 0, label: 'Aaa', group: 'Device-Groups' },
                { value: 3, label: 'Plug', group: 'Device-Groups' },
                { value: 4, label: 'Leistung (1111)', group: 'Device-Groups' },
                { value: 5, label: 'Leistung (2222)', group: 'Device-Groups' },
            ]);
            expect((component.selectionItems.get(0) || []).find((item) => item.value === 2)?.label).toBe('Plug');
        });

        it('selects the device with its service and path, and the device group by its id', () => {
            deploymentsServiceSpy.getPreparedDeployments.and.returnValue(of(JSON.parse(JSON.stringify(deployment))));
            initSpies();
            const selection = component.elementsFormArray.at(0).get('task.selection');
            const entry = (label: string, group: string) =>
                taskSelect().itemsList.items.find((item) => !item.children && item.label === label && item.value.group === group);

            taskSelect().toggleItem(entry('Plug', 'Devices'));
            fixture.detectChanges();
            expect(selection?.get('selection_options_index')?.value).toBe(2);
            expect(selection?.get('selected_device_id')?.value).toBe('d-plug');
            expect(selection?.get('selected_service_id')?.value).toBe('s-d-plug');
            expect(selection?.get('selected_path.path')?.value).toBe('state');
            expect(selection?.valid).toBeTrue();

            taskSelect().toggleItem(entry('Plug', 'Device-Groups'));
            fixture.detectChanges();
            expect(selection?.get('selection_options_index')?.value).toBe(3);
            expect(selection?.get('selected_device_group_id')?.value).toBe('g-plug');
            expect(selection?.get('selected_device_id')?.value).toBeNull();
            expect(selection?.valid).toBeTrue();
        });
    });
});
