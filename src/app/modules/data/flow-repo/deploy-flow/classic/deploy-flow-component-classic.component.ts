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

import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { map } from 'rxjs/operators';
import { ParserService } from '../../shared/parser.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfigModel, ParseModel } from '../../shared/parse.model';
import { DeviceInstancesService } from '../../../../devices/device-instances/shared/device-instances.service';
import {
    DeviceTypeContentModel,
    DeviceTypeContentVariableModel,
    DeviceTypeModel,
    DeviceTypeServiceModel,
} from '../../../../metadata/device-types-overview/shared/device-type.model';
import { DeviceTypeService } from '../../../../metadata/device-types-overview/shared/device-type.service';
import { FlowEngineService } from '../../shared/flow-engine.service';
import { NodeInput, NodeModel, NodeValue, PipelineRequestModel } from '../shared/pipeline-request.model';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DeviceInstanceModel } from 'src/app/modules/devices/device-instances/shared/device-instances.model';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatErrorMessagesDirective } from '../../../../../core/directives/matError.directive';
import { MtxSelect } from '@ng-matero/extensions/select';
import { MatCheckbox } from '@angular/material/checkbox';
import { SpinnerComponent } from '../../../../../core/components/spinner/spinner.component';
import { PageHeaderComponent } from '../../../../../core/components/page-header/page-header.component';
import { FormSectionComponent } from '../../../../../core/components/form-section/form-section.component';
import { SaveBarComponent } from '../../../../../core/components/save-bar/save-bar.component';
import { snackError, snackSuccess } from 'src/app/core/services/snack-bar-messages';
import { PagedSelectDirective } from '../../../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../../../core/components/paged-select/paged-select-source';

@Component({
    selector: 'senergy-deploy-flow-classic',
    templateUrl: './deploy-flow-component-classic.component.html',
    styleUrls: ['./deploy-flow-component-classic.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatFormField, MatLabel, MatInput, FormsModule, MatError, MatErrorMessagesDirective, MtxSelect, PagedSelectDirective, MatCheckbox, SpinnerComponent, PageHeaderComponent, FormSectionComponent, SaveBarComponent]
})
export class DeployFlowClassicComponent {
    private parserService = inject(ParserService);
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    snackBar = inject(MatSnackBar);
    private deviceInstanceService = inject(DeviceInstancesService);
    private deviceTypeService = inject(DeviceTypeService);
    private flowEngineService = inject(FlowEngineService);

    ready = false;
    inputs: ParseModel[] = [];
    id = '' as string;
    name = '';
    description = '';

    deviceTypes = [] as any;
    paths = [] as any;

    /** Device select of each input port (operator, port), paged from the server. A new object makes the select reload. */
    deviceSources: PagedSelectConfig<DeviceInstanceModel>[][] = [];
    private allDeviceSource = this.devicePageSource();
    private deviceSourcesByType = new Map<string, PagedSelectConfig<DeviceInstanceModel>>();

    Arr = Array;

    selectedValues = new Map();

    windowTime = 30;

    mergeStrategy = 'inner';

    allMessages = false;

    metrics = true;

    vals = [] as string[];

    pipeReq: PipelineRequestModel = {} as PipelineRequestModel;

    constructor() {
        const id = this.route.snapshot.paramMap.get('id');
        if (id !== null) {
            this.id = id;
        }

        this.pipeReq = {
            id: null,
            flowId: this.id,
            name: '',
            description: '',
            nodes: [],
            windowTime: this.windowTime,
            mergeStrategy: this.mergeStrategy,
            metrics: this.metrics,
            consumeAllMessages: this.allMessages,
        };

        this.parserService.getInputs(this.id).subscribe((resp: ParseModel[]) => {
            this.inputs = resp;
            // every operator renders at once, so each port needs its source before the select is shown
            this.deviceSources = (this.inputs ?? []).map((input) => (input.inPorts ?? []).map(() => this.allDeviceSource));
            this.createMappingVars();
            this.ready = true;
        });
    }

    /** The same minimum as the new deployment form, where a pipeline needs a name and nothing else is required. */
    saveStatus(): string {
        return this.name.trim() === '' ? 'Fill in the required fields to deploy the flow' : 'Ready to deploy';
    }

    /** There is nothing stored to restore on a new pipeline, so Discard returns to the flows. */
    discard() {
        this.router.navigate(['/data/flow-repo']);
    }

    trimExtendedId(id: string): string{
        return id.split('$')[0];
    }

    startPipeline() {
        const self = this;
        this.ready = false;
        this.pipeReq.nodes.forEach((pipeReqNode: NodeModel) => {
            pipeReqNode.config = [];
            pipeReqNode.inputs = [];
            for (const formDeviceEntry of this.selectedValues.get(pipeReqNode.nodeId).entries()) {
                const nodeValues = [] as NodeValue[];
                const operatorFieldName = formDeviceEntry[0];
                const formDeviceInfo: { device: DeviceInstanceModel[]; service: DeviceTypeServiceModel; path: string } =
                    formDeviceEntry[1];

                // check if device and service are selected
                if (operatorFieldName === '_config') {
                    for (const config of formDeviceEntry[1].entries()) {
                        pipeReqNode.config.push({ name: config[0], value: config[1] });
                    }
                } else {
                    let deviceIds = '';
                    formDeviceInfo.device.forEach((device) => {
                        if (deviceIds === '') {
                            deviceIds = this.trimExtendedId(device.id);
                        } else {
                            deviceIds += ',' + this.trimExtendedId(device.id);
                        }
                    });
                    // parse input of form fields
                    const nodeValue = { name: operatorFieldName, path: formDeviceInfo.path } as NodeValue;
                    nodeValues.push(nodeValue);

                    // add values from input form
                    const nodeInput = {
                        filterIds: deviceIds,
                        filterType: 'devcieId',
                        values: nodeValues,
                    } as NodeInput;

                    // check if node is local or cloud and set input topic accordingly
                    if (pipeReqNode.deploymentType === 'local') {
                        formDeviceInfo.device.forEach((device: DeviceInstanceModel) => {
                            if (nodeInput.topicName === undefined) {
                                nodeInput.topicName = 'event/' + device.local_id + '/' + formDeviceInfo.service.local_id;
                            } else {
                                nodeInput.topicName += ',event/' + device.local_id + '/' + formDeviceInfo.service.local_id;
                            }
                        });
                    } else {
                        if (formDeviceInfo.service !== undefined && formDeviceInfo.service.id !== undefined) {
                            nodeInput.topicName = formDeviceInfo.service.id.replace(/#/g, '_').replace(/:/g, '_');
                        }
                    }
                    this.populateRequestNodeInputs(pipeReqNode, deviceIds, nodeValue, nodeInput);
                }
            }
        });

        this.pipeReq.windowTime = this.windowTime;
        this.pipeReq.consumeAllMessages = this.allMessages;
        this.pipeReq.metrics = this.metrics;
        this.pipeReq.name = this.name;
        this.pipeReq.description = this.description;
        this.ready = true;
        this.flowEngineService.startPipeline(this.pipeReq).subscribe(function(result) {
            if (result === null) {
                snackError(self.snackBar, 'The pipeline could not be started');
                return;
            }
            self.router.navigate(['/data/pipelines']);
            snackSuccess(self.snackBar, 'Pipeline started');
        });
    }

    deviceChanged(device: DeviceInstanceModel[], inputId: string, port: string, operatorKey: number, deviceKey: number) {
        if (device.length === 0) {
            this.deviceSources[operatorKey][deviceKey] = this.allDeviceSource;
        } else {
            this.deviceTypeService.getDeviceType(device[0].device_type_id).subscribe((resp: DeviceTypeModel | null) => {
                if (resp !== null) {
                    this.deviceTypes[inputId][port] = resp;
                    this.paths[inputId][port] = [];
                    this.deviceSources[operatorKey][deviceKey] = this.deviceSourceOfType(device[0].device_type_id);
                }
            });
        }
    }

    /** Pages of the devices, narrowed to one device type when given. */
    private devicePageSource(deviceTypeId?: string): PagedSelectConfig<DeviceInstanceModel> {
        return {
            page: (searchText, limit, offset) =>
                this.deviceInstanceService.getDeviceInstances({ limit, offset, searchText, deviceTypeIds: deviceTypeId ? [deviceTypeId] : undefined }).pipe(
                    map((resp) => ({ items: resp.result, total: resp.total })),
                ),
            byIds: (ids) => this.deviceInstanceService.getDeviceListByIds(ids),
        };
    }

    /** One source per device type, so a port that keeps its type keeps its loaded pages. */
    private deviceSourceOfType(deviceTypeId: string): PagedSelectConfig<DeviceInstanceModel> {
        let source = this.deviceSourcesByType.get(deviceTypeId);
        if (source === undefined) {
            source = this.devicePageSource(deviceTypeId);
            this.deviceSourcesByType.set(deviceTypeId, source);
        }
        return source;
    }

    serviceChanged(service: DeviceTypeServiceModel, inputId: string, port: string) {
        const input = this.inputs.find((x) => x.id === inputId);
        this.vals = [];
        let pathString = 'value';
        if (input !== undefined && input.deploymentType === 'local') {
            pathString = '';
            service.outputs.forEach((out: DeviceTypeContentModel) => {
                this.traverseDataStructure(pathString, out.content_variable, true);
            });
        } else {
            service.outputs.forEach((out: DeviceTypeContentModel) => {
                this.traverseDataStructure(pathString, out.content_variable, false);
            });
        }
        this.paths[inputId][port] = this.vals;
    }

    private createMappingVars() {
        this.inputs.forEach((parseModel: ParseModel, key) => {
            this.pipeReq.nodes[key] = {
                nodeId: parseModel.id,
                inputs: undefined,
                config: undefined,
                deploymentType: parseModel.deploymentType,
            } as NodeModel;
            // create map for inputs
            if (parseModel.inPorts !== undefined) {
                parseModel.inPorts.forEach((port: string, _) => {
                    if (!this.selectedValues.has(parseModel.id)) {
                        this.selectedValues.set(parseModel.id, new Map());
                    }
                    if (this.deviceTypes[parseModel.id] === undefined) {
                        this.deviceTypes[parseModel.id] = [];
                    }
                    if (this.paths[parseModel.id] === undefined) {
                        this.paths[parseModel.id] = [];
                    }
                    this.selectedValues.get(parseModel.id).set(port, {
                        device: [] as DeviceInstanceModel[],
                        service: {} as DeviceTypeServiceModel,
                        path: '',
                    });
                    this.deviceTypes[parseModel.id][port] = {} as DeviceTypeModel;
                });
            }
            // create map for config
            if (parseModel.config !== undefined) {
                if (!this.selectedValues.has(parseModel.id)) {
                    this.selectedValues.set(parseModel.id, new Map());
                }
                parseModel.config.forEach((config: ConfigModel) => {
                    if (!this.selectedValues.get(parseModel.id).has('_config')) {
                        this.selectedValues.get(parseModel.id).set('_config', new Map());
                    }
                    this.selectedValues.get(parseModel.id).get('_config').set(config.name, '');
                });
            }
        });
    }

    private populateRequestNodeInputs(pipeReqNode: NodeModel, deviceIds: string, nodeValue: NodeValue, nodeInput: NodeInput) {
        if (pipeReqNode.inputs !== undefined) {
            if (pipeReqNode.inputs.length > 0) {
                let inserted = false;
                let counter = 0;
                const length = pipeReqNode.inputs.length;
                // Try to add current entry to existing input
                pipeReqNode.inputs.forEach((pipeReqNodeInput: NodeInput) => {
                    counter++;
                    if (pipeReqNodeInput.filterIds === deviceIds && pipeReqNodeInput.topicName === nodeInput.topicName) {
                        if (pipeReqNodeInput.values.length > 0) {
                            pipeReqNodeInput.values.push(nodeValue);
                            inserted = true;
                        }
                    }
                    if (counter === length && !inserted && pipeReqNode.inputs) {
                        // No existing input found for device ID, create new input
                        pipeReqNode.inputs.push(nodeInput);
                    }
                });
            } else {
                pipeReqNode.inputs.push(nodeInput);
            }
        }
    }

    private traverseDataStructure(pathString: string, field: DeviceTypeContentVariableModel, isLocal: boolean) {
        if (field.type === 'https://schema.org/StructuredValue' && field.type !== undefined && field.type !== null) {
            if (pathString !== '') {
                pathString += '.' + field.name;
            } else {
                if (field.name !== undefined) {
                    pathString = field.name;
                }
            }
            if (field.sub_content_variables !== undefined) {
                field.sub_content_variables.forEach((innerField: DeviceTypeContentVariableModel) => {
                    this.traverseDataStructure(pathString, innerField, isLocal);
                });
            }
        } else {
            let out = pathString + '.' + field.name;
            if (isLocal) {
                out = (pathString + '.' + field.name).split(/\.(.+)/)[1];
            }
            this.vals.push(out);
        }
    }
}
