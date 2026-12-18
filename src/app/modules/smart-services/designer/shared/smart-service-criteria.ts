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

import { AspectClassification, collidingAspectNames } from '../../../../core/components/aspect-select/aspect-select.model';
import {
    criteriaAspectFields,
    criteriaAspectIds,
    deprecatedAspectAlias,
} from '../../../metadata/device-types-overview/shared/device-type.model';

/**
 * A device-selection criteria as the smart-service designer stores it in task and input properties, which
 * the smart-service-repository and the module workers forward to device-selection unchanged.
 */
export interface SmartServiceCriteria {
    interaction?: string;
    function_id?: string;
    device_class_id?: string;
    /** @deprecated alias of aspect_ids, written for readers that predate the list */
    aspect_id?: string;
    aspect_ids?: string[];
}

/** The aspects a stored criteria demands: the union of both fields, as device-selection folds them. Malformed fields count as absent. */
export function smartServiceCriteriaAspectIds(criteria: SmartServiceCriteria): string[] {
    const list = Array.isArray(criteria.aspect_ids) ? criteria.aspect_ids.filter((id) => typeof id === 'string' && id !== '') : [];
    const single = typeof criteria.aspect_id === 'string' ? criteria.aspect_id : undefined;
    return criteriaAspectFields(criteriaAspectIds({ aspect_ids: list, aspect_id: single })).aspect_ids || [];
}

/** A stored criteria prepared for a picker: aspect_ids holds the sorted union, and is left out without an aspect. */
export function editableCriteria(criteria: SmartServiceCriteria): SmartServiceCriteria {
    if (criteria === null || typeof criteria !== 'object') {
        return criteria;
    }
    const { aspect_ids: _, ...rest } = criteria;
    const ids = smartServiceCriteriaAspectIds(criteria);
    return ids.length > 0 ? { ...rest, aspect_ids: ids } : rest;
}

/** Applies a picker selection, keeping aspect_id on the alias so an untouched criteria keeps its stored value. */
export function setCriteriaAspects(criteria: SmartServiceCriteria, aspectIds: string[] | null): void {
    criteria.aspect_ids = aspectIds || [];
    criteria.aspect_id = deprecatedAspectAlias(criteria.aspect_ids) || '';
}

/**
 * The criteria as it is stored: the sorted list plus aspect_id as its alias. Without an aspect the list is
 * left out and aspect_id keeps whatever "no aspect" value the criteria carried.
 */
export function storableCriteria(criteria: SmartServiceCriteria): SmartServiceCriteria {
    if (criteria === null || typeof criteria !== 'object') {
        return criteria;
    }
    const { aspect_ids: _, ...rest } = criteria;
    const fields = criteriaAspectFields(smartServiceCriteriaAspectIds(criteria));
    return fields.aspect_ids ? { ...rest, ...fields } : rest;
}

/** Names every aspect of a criteria, falling back to the id for an aspect the caller has no name for. */
export function criteriaAspectsLabel(criteria: SmartServiceCriteria, aspectNames: Map<string, string>): string {
    return smartServiceCriteriaAspectIds(criteria)
        .map((id) => aspectNames.get(id) || id)
        .join(', ');
}

/** Whether a criteria names two aspects out of one classified hierarchy, which no content variable can match. */
export function criteriaHasAspectClassCollision(criteria: SmartServiceCriteria, classified: Map<string, AspectClassification>): boolean {
    if (criteria === null || typeof criteria !== 'object') {
        return false;
    }
    return collidingAspectNames(classified, smartServiceCriteriaAspectIds(criteria)).length > 0;
}

/** As criteriaHasAspectClassCollision for a stored list; anything but a list holds no criteria. */
export function criteriaListHasAspectClassCollision(criteriaList: unknown, classified: Map<string, AspectClassification>): boolean {
    return Array.isArray(criteriaList) && criteriaList.some((criteria) => criteriaHasAspectClassCollision(criteria, classified));
}

/** A criteria of a smart-service input, offered for copying into the criteria of a task (SNRGY-2404). */
export interface InputCriteriaOption {
    /** the label of the input, or its id without one */
    input: string;
    criteria: SmartServiceCriteria;
}

/**
 * Whether a criteria finds services that send events. The automation-engine reads a missing interaction of an
 * analytics criteria as event, and device-selection lets event+request through where event is asked for.
 */
export function criteriaSelectsEvents(criteria: SmartServiceCriteria): boolean {
    return !criteria.interaction || criteria.interaction === 'event' || criteria.interaction === 'event+request';
}

/**
 * Every criteria of the inputs, one option each, in the order of the inputs. An input whose list is malformed
 * offers nothing.
 */
export function inputCriteriaOptions(
    inputs: { id: string; label?: string; criteria_list?: SmartServiceCriteria[] }[],
    accept: (criteria: SmartServiceCriteria) => boolean = () => true,
): InputCriteriaOption[] {
    return inputs.flatMap((input) =>
        (Array.isArray(input.criteria_list) ? input.criteria_list : [])
            .filter((criteria) => criteria !== null && typeof criteria === 'object' && accept(criteria))
            .map((criteria) => ({ input: input.label || input.id, criteria })),
    );
}

/**
 * Makes the target a copy of the source, in place so that an open panel stays open. The copy shares no list with
 * the source: the source belongs to an input of the start event, which the dialog writes back on save.
 */
export function copyCriteriaInto(target: SmartServiceCriteria, source: SmartServiceCriteria): void {
    for (const key of Object.keys(target) as (keyof SmartServiceCriteria)[]) {
        delete target[key];
    }
    Object.assign(target, editableCriteria(source));
}
