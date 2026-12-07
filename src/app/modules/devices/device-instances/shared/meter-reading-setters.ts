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
    contentVariableAspectIds,
    DeviceTypeCharacteristicsModel,
    DeviceTypeContentVariableModel,
    DeviceTypeFunctionModel,
    DeviceTypeInteractionEnum,
    DeviceTypeModel,
    DeviceTypeServiceModel
} from '../../../metadata/device-types-overview/shared/device-type.model';

/** Service attribute (value "true") that marks a request service as setting a meter reading. */
export const METER_READING_ATTRIBUTE = 'senergy/meter-reading';

/** Service attribute (value "true") that marks a request service as setting the pulse factor of a pulse-counting meter. */
export const METER_PULSE_FACTOR_ATTRIBUTE = 'senergy/meter-pulse-factor';

const INTEGER_TYPE = 'https://schema.org/Integer';
const NUMERIC_TYPES = ['https://schema.org/Float', INTEGER_TYPE];

/** A device command that sets an absolute reading, paired with the value that reports it. */
export interface MeterReadingSetter {
    /** What the command sets: the absolute reading or the pulse factor (pulses per unit) of a pulse counter. */
    kind: 'reading' | 'pulse-factor';
    setService: DeviceTypeServiceModel;
    /** The controlling function of the input leaf. */
    functionId: string;
    /** Aspects of the input leaf, sent with the command. */
    aspectIds: string[];
    readService: DeviceTypeServiceModel;
    /** Column of the reading in the read service's last values. */
    readPath: string;
    /** Characteristic of the read leaf: the command is converted to it and the unit is taken from it. */
    characteristicId: string;
    unit: string;
    /** The input leaf is an Integer, so only whole numbers can be sent. */
    integerOnly: boolean;
}

export interface MeterReadingDetectionInput {
    deviceType: Pick<DeviceTypeModel, 'services'>;
    measuringFunctions: DeviceTypeFunctionModel[];
    controllingFunctions: DeviceTypeFunctionModel[];
    characteristics: DeviceTypeCharacteristicsModel[];
    /** Leaves of a content variable tree with their paths, as `DeviceTypeService.getValuePathsAndContentVariables`. */
    valuePaths: (root: DeviceTypeContentVariableModel) => { path: string; contentVariable: DeviceTypeContentVariableModel }[];
}

/** Whether the service carries the meter reading attribute; the key is exact, the value is compared case-insensitively. */
export function hasMeterReadingAttribute(service: DeviceTypeServiceModel): boolean {
    return hasAttribute(service, METER_READING_ATTRIBUTE);
}

function hasAttribute(service: DeviceTypeServiceModel, key: string): boolean {
    return (service.attributes ?? []).some(a => a.key === key && a.value.toLowerCase() === 'true');
}

/**
 * A request service with the meter reading or the pulse factor attribute and a single numeric controlling input leaf is a setter when an
 * event service of the same device type reports a value of a measuring function of the same concept.
 */
export function findMeterReadingSetters(input: MeterReadingDetectionInput): MeterReadingSetter[] {
    const controlling = new Map(input.controllingFunctions.map(f => [f.id, f]));
    const measuring = new Map(input.measuringFunctions.map(f => [f.id, f]));

    const services = input.deviceType.services ?? [];
    const reads: { service: DeviceTypeServiceModel; path: string; variable: DeviceTypeContentVariableModel; conceptId: string }[] = [];
    for (const service of services) {
        // a request-only service answers a call and does not report the stored reading
        if (service.interaction !== DeviceTypeInteractionEnum.Event && service.interaction !== DeviceTypeInteractionEnum.EventAndRequest) {
            continue;
        }
        for (const output of service.outputs ?? []) {
            for (const leaf of input.valuePaths(output.content_variable)) {
                const fn = measuring.get(leaf.contentVariable.function_id ?? '');
                if (fn?.concept_id && leaf.contentVariable.characteristic_id) {
                    reads.push({ service, path: leaf.path, variable: leaf.contentVariable, conceptId: fn.concept_id });
                }
            }
        }
    }

    const setters: MeterReadingSetter[] = [];
    for (const service of services) {
        if (service.interaction !== DeviceTypeInteractionEnum.Request && service.interaction !== DeviceTypeInteractionEnum.EventAndRequest) {
            continue;
        }
        const isReading = hasMeterReadingAttribute(service);
        const isFactor = hasAttribute(service, METER_PULSE_FACTOR_ATTRIBUTE);
        // a service with both attributes does not say what it sets
        if (isReading === isFactor) {
            continue;
        }
        if ((service.inputs ?? []).length !== 1) {
            continue;
        }
        const leaves = input.valuePaths(service.inputs[0].content_variable);
        if (leaves.length !== 1) {
            continue;
        }
        const variable = leaves[0].contentVariable;
        const fn = controlling.get(variable.function_id ?? '');
        if (!fn?.concept_id || !NUMERIC_TYPES.includes(variable.type ?? '')) {
            continue;
        }
        const aspectIds = contentVariableAspectIds(variable);
        let best: (typeof reads)[number] | undefined;
        let bestOverlap = -1;
        for (const read of reads) {
            if (read.conceptId !== fn.concept_id) {
                continue;
            }
            const overlap = contentVariableAspectIds(read.variable).filter(id => aspectIds.includes(id)).length;
            if (overlap > bestOverlap) {
                best = read;
                bestOverlap = overlap;
            }
        }
        if (best === undefined) {
            continue;
        }
        const characteristicId = best.variable.characteristic_id ?? '';
        setters.push({
            kind: isReading ? 'reading' : 'pulse-factor',
            setService: service,
            functionId: fn.id,
            aspectIds,
            readService: best.service,
            readPath: best.path,
            characteristicId,
            unit: input.characteristics.find(c => c.id === characteristicId)?.display_unit ?? '',
            integerOnly: variable.type === INTEGER_TYPE,
        });
    }
    // reading setters first, so the dialog opens on the reading
    return [...setters.filter(s => s.kind === 'reading'), ...setters.filter(s => s.kind === 'pulse-factor')];
}
