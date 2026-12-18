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

import { SafeHtml } from '@angular/platform-browser';
import { PipelineInputSelectionModel } from '../../flow-repo/deploy-flow/shared/pipeline-request.model';

export interface PipelineStatus {
    running: boolean;
    transitioning: boolean;
    message: string;
    name: string;
}

export interface PipelineResponse {
    data: PipelineModel[],
    total: number
}

export interface PipelineModel {
    id: string;
    name: string;
    description: string;
    flowId: string;
    image: string | SafeHtml;
    createdAt: Date;
    updatedAt: Date;
    operators: PipelineOperatorModel[];
    consumeAllMessages?: boolean;
    windowTime?: number;
    mergeStrategy?: string;
    metrics?: boolean;
    userId: string;
    status?: PipelineStatus;
    smartServiceInstanceId?: string;
}

export interface PipelineOperatorModel {
    id: string;
    imageId: string;
    operatorId: string;
    name: string;
    deploymentType: string;
    inputTopics: OperatorInputTopic[];
    inputSelections?: PipelineInputSelectionModel[];
    config?: Map<string, string>;
    persistData?: boolean;
}

export interface OperatorInputTopic {
    name: string;
    filterType: string;
    // for 'OperatorId' '<operator id>:<pipeline id>' (a bare operator id means the same pipeline); the opposite
    // order of an export Filter, see NodeInput.filterIds in pipeline-request.model.ts
    filterValue: string;
    devices: string[];
    mappings: InputTopicsMapping[];
}

export interface InputTopicsMapping {
    dest: string;
    source: string;
}

export interface PipelineOperatorUsage {
    operatorId: string;
    count: number;
    pipelineIds: string[];
}

export interface FlowUsage {
    flowId: string;
    count: number;
    pipelineIds: string[];
}

export interface FilterSelection {
    operators?: string[];
    operatorNames: string[];
    flows?: string[];
    flowNames: string[];
}

/** Pipelines deployed before input selections existed carry none and cannot be edited. */
export function isPipelineEditable(pipe: PipelineModel): boolean {
    return pipe.operators.findIndex((op) => op.inputSelections !== undefined && op.inputSelections.length > 0) !== -1;
}
