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

import { is } from 'bpmn-js/lib/util/ModelUtil';
import { buttonEntry } from './properties-provider/senergy-entries';

/*
 * Duplicating a task in the process and the smart-service designer (SNRGY-2370): the copy gets new ids and the
 * content of the task, its attached boundary events with their flows, and, depending on the mode, flows of its own.
 * It is one command, so that one undo takes it back. Designers that keep something under the task id listen to
 * TASK_DUPLICATED_EVENT and adapt the copy, e.g. the smart-service designer renames its result variables.
 */

export type DuplicateMode = 'unconnected' | 'series' | 'parallel';

export const DUPLICATE_MODES: { mode: DuplicateMode; label: string; title: string }[] = [
    { mode: 'unconnected', label: 'Duplicate unconnected', title: 'Place a copy of the task below it, without flows' },
    {
        mode: 'series', label: 'Duplicate in series',
        title: 'Insert the copy after the task: the task flows into the copy, the outgoing flows of the task leave from the copy',
    },
    {
        mode: 'parallel', label: 'Duplicate in parallel',
        title: 'Give the copy copies of all incoming and outgoing flows of the task; without a joining gateway the successors run once per task',
    },
];

/** Fired inside the duplicate command once the copy exists and before it is connected. */
export const TASK_DUPLICATED_EVENT = 'senergy.taskDuplicated';

export interface TaskDuplicatedEvent {
    original: any;
    copy: any;
}

const COMMAND = 'senergy.duplicateTask';
/** vertical gap between the task and its copy */
const GAP = 60;

export function canDuplicate(element: any): boolean {
    return !!element && is(element, 'bpmn:Task') && !element.labelTarget;
}

class DuplicateTaskHandler {
    static $inject = ['copyPaste', 'modeling', 'moddleCopy', 'bpmnFactory', 'eventBus'];

    constructor(private copyPaste: any, private modeling: any, private moddleCopy: any, private bpmnFactory: any, private eventBus: any) {
    }

    postExecute(context: { element: any; mode: DuplicateMode; copy?: any }) {
        const original = context.element;
        const point = { x: original.x + original.width / 2, y: original.y + original.height * 1.5 + GAP };
        // the attached boundary events come along; flows only where both ends are copied, so none here
        const pasted: any[] = this.copyPaste.duplicate([original], { element: original.parent, point }) || [];
        const copy = pasted.find((e) => is(e, 'bpmn:Task'));
        if (copy === undefined) {
            return;
        }
        context.copy = copy;
        this.copySenergyAttributes(original, copy);
        this.connectBoundaryEvents(original, copy, pasted);

        this.eventBus.fire(TASK_DUPLICATED_EVENT, { original, copy } as TaskDuplicatedEvent);

        switch (context.mode) {
        case 'series':
            // snapshot, reconnecting changes the list
            [...(original.outgoing || [])].forEach((flow: any) => this.modeling.reconnectStart(flow, copy, this.dock(copy)));
            this.modeling.connect(original, copy, { type: 'bpmn:SequenceFlow' });
            break;
        case 'parallel':
            [...(original.incoming || [])].forEach((flow: any) => this.copyFlow(flow, flow.source, copy));
            [...(original.outgoing || [])].forEach((flow: any) => this.copyFlow(flow, copy, flow.target));
            break;
        }
    }

    /** senergy:* attributes are untyped $attrs, which moddle copying leaves out. */
    private copySenergyAttributes(original: any, copy: any) {
        const attrs = original.businessObject.$attrs || {};
        const senergy: Record<string, unknown> = {};
        Object.keys(attrs).filter((name) => name.startsWith('senergy:')).forEach((name) => (senergy[name] = attrs[name]));
        if (Object.keys(senergy).length > 0) {
            this.modeling.updateProperties(copy, senergy);
        }
    }

    /** Each copied boundary event leads where the one of the task led. */
    private connectBoundaryEvents(original: any, copy: any, pasted: any[]) {
        const originals = (original.attachers || []).filter((a: any) => is(a, 'bpmn:BoundaryEvent'));
        const copies = (copy.attachers || []).filter((a: any) => is(a, 'bpmn:BoundaryEvent') && pasted.includes(a));
        originals.forEach((boundary: any, i: number) => {
            const copied = copies[i];
            if (copied !== undefined) {
                (boundary.outgoing || []).forEach((flow: any) => this.copyFlow(flow, copied, flow.target));
            }
        });
    }

    /** A new sequence flow from source to target with the name and the condition of the given one. */
    private copyFlow(flow: any, source: any, target: any) {
        const created = this.modeling.connect(source, target, { type: 'bpmn:SequenceFlow' });
        const bo = flow.businessObject;
        const properties: Record<string, unknown> = {};
        if (bo.name) {
            properties['name'] = bo.name;
        }
        if (bo.conditionExpression) {
            properties['conditionExpression'] = this.moddleCopy.copyElement(bo.conditionExpression, this.bpmnFactory.create(bo.conditionExpression.$type));
        }
        if (Object.keys(properties).length > 0) {
            this.modeling.updateProperties(created, properties);
        }
        return created;
    }

    private dock(element: any) {
        return { x: element.x + element.width, y: element.y + element.height / 2 };
    }
}

/** Duplicates a task as one command and selects the copy; nothing for other elements. */
export class TaskDuplicator {
    static $inject = ['commandStack', 'selection', 'eventBus'];

    private duplicating = false;

    constructor(private commandStack: any, private selection: any, eventBus: any) {
        commandStack.registerHandler(COMMAND, DuplicateTaskHandler);
        // A duplicate takes the whole content of the task. The legacy rule of extension-copy-rules.ts drops extensions
        // such as camunda:InputOutput from a pasted service task, as bpmn-js 4 did; it is skipped while duplicating.
        // ModdleCopy's own rule has nothing against these values, so skipping the rules for them changes nothing else.
        eventBus.on('moddleCopy.canCopyProperty', 2000, (event: any) => {
            if (this.duplicating && event.propertyName === 'values' && event.parent?.$type === 'bpmn:ExtensionElements') {
                event.stopPropagation();
            }
        });
    }

    duplicate(element: any, mode: DuplicateMode = 'unconnected'): any {
        if (!canDuplicate(element)) {
            return undefined;
        }
        const context: { element: any; mode: DuplicateMode; copy?: any } = { element, mode };
        this.duplicating = true;
        try {
            this.commandStack.execute(COMMAND, context);
        } finally {
            this.duplicating = false;
        }
        if (context.copy !== undefined) {
            this.selection.select(context.copy);
        }
        return context.copy;
    }
}

const DUPLICATE_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#22242a" stroke-width="2">'
    + '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>');

const POPUP_MENU = 'senergy-duplicate';

/** The context pad entry of a task opens the menu of the duplicate modes, the default one first. */
class DuplicateContextPadProvider {
    static $inject = ['contextPad', 'popupMenu'];

    constructor(contextPad: any, private popupMenu: any) {
        contextPad.registerProvider(this);
    }

    getContextPadEntries(element: any) {
        if (!canDuplicate(element)) {
            return {};
        }
        return {
            'senergy-duplicate': {
                group: 'edit',
                imageUrl: DUPLICATE_ICON,
                title: 'Duplicate task',
                action: {
                    click: (event: any, target: any) => {
                        // below the pad, as the menu of the replace entry; ContextPad#getPad is deprecated
                        const pad = (event.delegateTarget || event.target)?.closest?.('.djs-context-pad')?.getBoundingClientRect();
                        const position = pad === undefined ? { x: event.x, y: event.y } : { x: pad.left, y: pad.bottom + 5 };
                        this.popupMenu.open(target, POPUP_MENU, { ...position, cursor: { x: event.x, y: event.y } });
                    },
                },
            },
        };
    }
}

class DuplicatePopupMenuProvider {
    static $inject = ['popupMenu', 'taskDuplicator'];

    constructor(popupMenu: any, private taskDuplicator: TaskDuplicator) {
        popupMenu.registerProvider(POPUP_MENU, this);
    }

    getPopupMenuEntries(element: any) {
        const entries: Record<string, unknown> = {};
        DUPLICATE_MODES.forEach((m) => {
            entries['senergy-duplicate-' + m.mode] = {
                label: m.label,
                title: m.title,
                action: () => this.taskDuplicator.duplicate(element, m.mode),
            };
        });
        return entries;
    }
}

// after the designers' own providers, so the group comes last
const LOW_PRIORITY = 300;

/** The same modes as buttons in the properties panel of a task. */
class DuplicatePropertiesProvider {
    static $inject = ['propertiesPanel', 'taskDuplicator'];

    constructor(propertiesPanel: any, private taskDuplicator: TaskDuplicator) {
        propertiesPanel.registerProvider(LOW_PRIORITY, this);
    }

    getGroups(element: any) {
        return (groups: any[]) => !canDuplicate(element) ? groups : groups.concat([{
            id: 'senergy-duplicate',
            label: 'Duplicate',
            entries: DUPLICATE_MODES.map((m) => buttonEntry('senergy-duplicate-' + m.mode, m.label, (el: any) => this.taskDuplicator.duplicate(el, m.mode))),
        }]);
    }
}

export const duplicateTaskModule = {
    __init__: ['taskDuplicator', 'duplicateContextPadProvider', 'duplicatePopupMenuProvider', 'duplicatePropertiesProvider'],
    taskDuplicator: ['type', TaskDuplicator],
    duplicateContextPadProvider: ['type', DuplicateContextPadProvider],
    duplicatePopupMenuProvider: ['type', DuplicatePopupMenuProvider],
    duplicatePropertiesProvider: ['type', DuplicatePropertiesProvider],
};
