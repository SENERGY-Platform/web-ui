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

import { firstExtension } from '../../../processes/designer/bpmn-js/model/bpmn-elements';
import { TASK_DUPLICATED_EVENT, TaskDuplicatedEvent } from '../../../processes/designer/bpmn-js/duplicate-task';

/**
 * The copy of a smart-service task writes its own result variables: those named after the task id are renamed to
 * the id of the copy (SNRGY-2370). References of other elements stay as they were. No event waiting for the done
 * event is copied: the automation-engine does not need one.
 */
export class SmartServiceTaskDuplicate {
    static $inject = ['eventBus', 'modeling'];

    constructor(eventBus: any, private modeling: any) {
        eventBus.on(TASK_DUPLICATED_EVENT, (event: TaskDuplicatedEvent) => this.renameResults(event.original, event.copy));
    }

    private renameResults(original: any, copy: any) {
        const prefix = original.id + '_';
        (firstExtension(copy)?.outputParameters || []).forEach((parameter: any) => {
            if (typeof parameter.name === 'string' && parameter.name.startsWith(prefix)) {
                this.modeling.updateModdleProperties(copy, parameter, { name: copy.id + '_' + parameter.name.slice(prefix.length) });
            }
        });
    }
}

export const smartServiceDuplicateModule = {
    __init__: ['smartServiceTaskDuplicate'],
    smartServiceTaskDuplicate: ['type', SmartServiceTaskDuplicate],
};
