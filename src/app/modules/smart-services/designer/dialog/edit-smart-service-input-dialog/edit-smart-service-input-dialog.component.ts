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
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import {
    SmartServiceInputsDescription,
    SmartServiceInput, SmartServiceInputProperty
} from '../../shared/designer.model';
import { BpmnElement } from '../../../../processes/designer/shared/designer.model';
import { FunctionsPermSearchModel } from '../../../../metadata/functions/shared/functions-perm-search.model';
import { FunctionsService } from '../../../../metadata/functions/shared/functions.service';
import { DeviceClassesService } from '../../../../metadata/device-classes/shared/device-classes.service';
import { DeviceGroupsService } from '../../../../devices/device-groups/shared/device-groups.service';
import { DeviceTypeService } from '../../../../metadata/device-types-overview/shared/device-type.service';
import {
    DeviceTypeAspectModel,
    DeviceTypeAspectNodeModel,
    DeviceTypeCharacteristicsModel,
    DeviceTypeDeviceClassModel,
    DeviceTypeFunctionModel,
} from '../../../../metadata/device-types-overview/shared/device-type.model';
import { CharacteristicsService } from '../../../../metadata/characteristics/shared/characteristics.service';
import { AbstractControl, ValidationErrors, FormsModule } from '@angular/forms';
import { AspectClassification, aspectTreeFromAspectNodes, classifyAspects, withStoredAspects } from '../../../../../core/components/aspect-select/aspect-select.model';
import {
    criteriaAspectsLabel,
    criteriaHasAspectClassCollision,
    criteriaListHasAspectClassCollision,
    editableCriteria,
    setCriteriaAspects,
    SmartServiceCriteria,
    storableCriteria,
} from '../../shared/smart-service-criteria';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../../../core/directives/close-mtx-select-on-scroll.directive';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, MatExpansionPanelDescription } from '@angular/material/expansion';
import { MatFormField, MatLabel, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { GenericValidator } from '../../../../../core/validators/generc-validator.directive';
import { MatErrorMessagesDirective } from '../../../../../core/directives/matError.directive';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MtxSelect, MtxOption } from '@ng-matero/extensions/select';
import { MatDivider } from '@angular/material/divider';
import { AspectSelectComponent } from '../../../../../core/components/aspect-select/aspect-select.component';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatIcon } from '@angular/material/icon';
import { PagedSelectConfig, PagedSelectDirective } from '../../../../../core/components/paged-select/paged-select.directive';
import { forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';

@Component({
    templateUrl: './edit-smart-service-input-dialog.component.html',
    styleUrls: ['./edit-smart-service-input-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatDialogTitle, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, MatExpansionPanelDescription, MatFormField, MatLabel, MatInput, FormsModule, GenericValidator, MatError, MatErrorMessagesDirective, MatCheckbox, MatTooltip, MtxSelect, MtxOption, MatDivider, AspectSelectComponent, MatButton, MatRadioGroup, MatRadioButton, MatIconButton, MatSuffix, MatIcon, MatDialogActions, PagedSelectDirective]
})
export class EditSmartServiceInputDialogComponent {
    private dialogRef = inject<MatDialogRef<EditSmartServiceInputDialogComponent>>(MatDialogRef);
    private functionsService = inject(FunctionsService);
    private deviceTypesService = inject(DeviceTypeService);
    private deviceClassService = inject(DeviceClassesService);
    private characteristicsService = inject(CharacteristicsService);
    private deviceGroupsService = inject(DeviceGroupsService);
    private dialogParams = inject<{
        info: SmartServiceInputsDescription;
        element: BpmnElement;
    }>(MAT_DIALOG_DATA);

    abstract: AbstractSmartServiceInput[] = [];

    /*
     * Functions and device classes the criteria refer to, for their labels. Not the whole list: a name is
     * fetched by id once a criteria refers to it, and a picked one is fetched when it is picked.
     */
    functions: (FunctionsPermSearchModel | { id?: string; name: string })[] = [];
    deviceClasses: (DeviceTypeDeviceClassModel | { id?: string; name: string })[] = [];
    private requestedFunctions = new Set<string>();
    private requestedDeviceClasses = new Set<string>();

    functionSource: PagedSelectConfig<DeviceTypeFunctionModel> = {
        page: (search, limit, offset) => this.functionsService.getFunctions(search, limit, offset, 'name', 'asc')
            .pipe(map(value => ({items: value.result, total: value.total}))),
        byIds: ids => forkJoin(ids.map(id => this.functionsService.getFunction(id)))
            .pipe(map(functions => functions.filter((f): f is DeviceTypeFunctionModel => f !== null))),
    };
    deviceClassSource: PagedSelectConfig<DeviceTypeDeviceClassModel> = {
        page: (search, limit, offset) => this.deviceClassService.getDeviceClasses(search, limit, offset, 'name', 'asc')
            .pipe(map(value => ({items: value.result, total: value.total}))),
        byIds: ids => this.deviceGroupsService.getDeviceClassListByIds(ids),
    };
    characteristicSource: PagedSelectConfig<DeviceTypeCharacteristicsModel> = {
        page: (search, limit, offset) => this.characteristicsService.getCharacteristics(search, limit, offset, 'name', 'asc')
            .pipe(map(value => ({items: value.result, total: value.total}))),
        byIds: ids => this.characteristicsService.getCharacteristics('', ids.length, 0, 'name', 'asc', ids)
            .pipe(map(value => value.result)),
    };

    aspects: DeviceTypeAspectModel[] = [];
    private aspectNames = new Map<string, string>();
    private classified = new Map<string, AspectClassification>();

    constructor() {
        const dialogParams = this.dialogParams;

        this.setAbstractByDescription(dialogParams.info);
        const storedCriteria = this.abstract.flatMap((input) => (Array.isArray(input.criteria_list) ? input.criteria_list : []));
        this.nameFunctions(storedCriteria.map((criteria) => criteria?.function_id));
        this.nameDeviceClasses(storedCriteria.map((criteria) => criteria?.device_class_id));
        this.deviceTypesService.getAspectNodesWithFunctionOfDevicesOnly().subscribe((nodes: DeviceTypeAspectNodeModel[]) => {
            this.aspectNames = new Map(nodes.map((node) => [node.id, node.name]));
            // offered under its id rather than dropped: ok() writes every criteria back, edited or not
            const stored = this.abstract.flatMap((input) => (Array.isArray(input.criteria_list) ? input.criteria_list : []))
                .flatMap((criteria) => criteria?.aspect_ids || []);
            this.aspects = withStoredAspects(aspectTreeFromAspectNodes(nodes), stored);
            this.classified = classifyAspects(this.aspects);
        });
    }

    isValidCamundaVariableNameValidator(c: AbstractControl): ValidationErrors | null {
        const variableName: string = c.value;
        const err = {
            validateCamundaVariableName: {
                valid: false
            }
        };
        if (isValidCamundaVariableName(variableName)) {
            return null;
        } else {
            return err;
        }
    }

    readAbstractAsDescription(): SmartServiceInputsDescription {
        return abstractSmartServiceInputToSmartServiceInputsDescription(this.abstract);
    }

    setAbstractByDescription(value: SmartServiceInputsDescription) {
        this.abstract = smartServiceInputsDescriptionToAbstractSmartServiceInput(value);
    }

    useIotSelectors(condition: boolean, input: AbstractSmartServiceInput) {
        if (condition) {
            if (!input.iot_selectors) {
                input.iot_selectors = [];
            }
            if (!input.criteria_list) {
                input.criteria_list = [];
            }
            if (input.options) {
                input.options = undefined;
            }
        } else {
            if (input.iot_selectors) {
                input.iot_selectors = undefined;
            }
            if (input.criteria_list) {
                input.criteria_list = undefined;
            }
            if (!input.options) {
                input.options = [];
            }
        }
    }

    isIotInputProvider(input: AbstractSmartServiceInput): boolean {
        return !!input.iot_selectors;
    }

    removeOption(input: AbstractSmartServiceInput, optionKey: string) {
        if (input.options) {
            input.options = input.options.filter(value => value.key !== optionKey);
        }
    }

    addOption(input: AbstractSmartServiceInput) {
        let value;
        switch (input.type) {
            case 'string':
                value = '';
                break;
            case 'long':
                value = 0;
                break;
            case 'boolean':
                value = false;
                break;
        }
        if (input.options) {
            input.options.push({ key: '', value });
        } else {
            input.options = [{ key: '', value }];
        }
    }

    removeCriteria(input: AbstractSmartServiceInput, index: number) {
        input.criteria_list?.splice(index, 1);
    }

    addCriteria(input: AbstractSmartServiceInput) {
        if (input.criteria_list) {
            input.criteria_list?.push({});
        } else {
            input.criteria_list = [{}];
        }
    }

    removeInput(index: number) {
        this.abstract?.splice(index, 1);
    }

    addInput() {
        this.abstract?.push({
            id: '',
            label: '',
            type: 'string',
            order: 0,
            multiple: false,
            optional: false,
            auto_select_all: false
        });
    }

    compareById(a: any, b: any): boolean {
        return a && b && a.id === b.id;
    }

    /** Fetches the names of the functions not yet known, for the criteria labels. */
    nameFunctions(ids: (string | null | undefined)[]): void {
        const missing = [...new Set(ids)].filter((id): id is string => !!id && !this.requestedFunctions.has(id) && !this.functions.some((f) => f.id === id));
        if (missing.length === 0) {
            return;
        }
        missing.forEach((id) => this.requestedFunctions.add(id));
        forkJoin(missing.map((id) => this.functionsService.getFunction(id))).subscribe((found) => {
            this.functions = [...this.functions, ...found.filter((f): f is DeviceTypeFunctionModel => f !== null)];
        });
    }

    /** Fetches the names of the device classes not yet known, for the criteria labels. */
    nameDeviceClasses(ids: (string | null | undefined)[]): void {
        const missing = [...new Set(ids)].filter((id): id is string => !!id && !this.requestedDeviceClasses.has(id) && !this.deviceClasses.some((c) => c.id === id));
        if (missing.length === 0) {
            return;
        }
        missing.forEach((id) => this.requestedDeviceClasses.add(id));
        this.deviceGroupsService.getDeviceClassListByIds(missing).subscribe((found) => {
            this.deviceClasses = [...this.deviceClasses, ...found];
        });
    }

    setAspects(criteria: SmartServiceCriteria, aspectIds: string[] | null) {
        setCriteriaAspects(criteria, aspectIds);
    }

    criteriaToLabel(criteria: SmartServiceCriteria): string {
        let functionName = '';
        if (criteria.function_id) {
            functionName = this.functions.find(v => v.id === criteria.function_id)?.name || criteria.function_id;
        }
        let deviceClassName = '';
        if (criteria.device_class_id) {
            deviceClassName = this.deviceClasses.find(v => v.id === criteria.device_class_id)?.name || criteria.device_class_id;
        }
        const aspectName = criteriaAspectsLabel(criteria, this.aspectNames);

        const parts: string[] = [];
        if (criteria.interaction) {
            parts.push(criteria.interaction);
        }
        if (aspectName) {
            parts.push(aspectName);
        }
        if (deviceClassName) {
            parts.push(deviceClassName);
        }
        if (functionName) {
            parts.push(functionName);
        }
        return parts.join(' | ');
    }

    close(): void {
        this.dialogRef.close();
    }

    ok(): void {
        if (this.hasAspectClassCollision() || this.abstract.some((input) => this.inputLacksIotSelector(input))) {
            return;
        }
        this.dialogRef.close(this.readAbstractAsDescription());
    }

    isValid() {
        return !this.abstract.some(value => !isValidCamundaVariableName(value.id)) && !this.hasAspectClassCollision()
            && !this.abstract.some((input) => this.inputLacksIotSelector(input));
    }

    /**
     * An IoT input without a selector is written without its iot property, so it would read back as no IoT input and
     * lose its criteria and EntityOnly; it blocks Save instead.
     */
    inputLacksIotSelector(input: AbstractSmartServiceInput): boolean {
        return Array.isArray(input.iot_selectors) && input.iot_selectors.length === 0;
    }

    hasAspectClassCollision(criteria?: SmartServiceCriteria): boolean {
        return criteria === undefined
            ? this.abstract.some((input) => this.inputHasAspectClassCollision(input))
            : criteriaHasAspectClassCollision(criteria, this.classified);
    }

    /** For the header of a collapsed input panel. */
    inputHasAspectClassCollision(input: AbstractSmartServiceInput): boolean {
        return criteriaListHasAspectClassCollision(input.criteria_list, this.classified);
    }

    /** Names the inputs that block Save, so the reason is visible without opening any panel; empty if there is none. */
    saveDisabledHint(): string {
        const named = (inputs: AbstractSmartServiceInput[]) => (inputs.length > 1 ? 'inputs ' : 'input ')
            + inputs.map((input) => input.label || input.id || 'new-input').join(', ');
        const reasons: string[] = [];
        const colliding = this.abstract.filter((input) => this.inputHasAspectClassCollision(input));
        if (colliding.length > 0) {
            reasons.push('aspect class collision in ' + named(colliding));
        }
        const unselected = this.abstract.filter((input) => this.inputLacksIotSelector(input));
        if (unselected.length > 0) {
            reasons.push('no IoT selector in ' + named(unselected));
        }
        return reasons.length > 0 ? 'Save is disabled, ' + reasons.join('; ') : '';
    }
}

export interface AbstractSmartServiceInput {
    id: string;
    label: string;
    type: string;
    default_value?: any;

    description?: string;

    iot_selectors?: string[];
    criteria_list?: SmartServiceCriteria[];
    entity_only?: boolean;
    same_entity?: string;
    options?: { key: string; value: any }[];
    characteristic_id?: string;
    order: number;
    multiple: boolean;
    auto_select_all: boolean;
    optional: boolean;
}

export function abstractSmartServiceInputToSmartServiceInputsDescription(abstract: AbstractSmartServiceInput[]): SmartServiceInputsDescription {
    const inputs: SmartServiceInput[] = abstract.map(input => {
        const properties: SmartServiceInputProperty[] = [];
        if (input.description) {
            properties.push({ id: 'description', value: input.description });
        }
        if (input.iot_selectors && input.iot_selectors.length > 0) {
            properties.push({ id: 'iot', value: input.iot_selectors.join(',') });
        }
        if (input.criteria_list && input.criteria_list.length > 0) {
            input.criteria_list = input.criteria_list.map(storableCriteria).map(criteria => {
                criteria.function_id = criteria.function_id || undefined;
                criteria.aspect_id = criteria.aspect_id || undefined;
                criteria.device_class_id = criteria.device_class_id || undefined;
                criteria.interaction = criteria.interaction || undefined;
                return criteria;
            });
            properties.push({ id: 'criteria_list', value: JSON.stringify(input.criteria_list) });
        }
        if (input.entity_only && input.iot_selectors && input.iot_selectors.length > 0) {
            properties.push({ id: 'entity_only', value: 'true' });
        }
        if (input.same_entity) {
            properties.push({ id: 'same_entity', value: input.same_entity });
        }
        if (input.order !== null && input.order !== undefined) {
            properties.push({ id: 'order', value: input.order.toString() });
        }
        if (input.multiple) {
            properties.push({ id: 'multiple', value: JSON.stringify(input.multiple) });
        }
        if (input.auto_select_all) {
            properties.push({ id: 'auto_select_all', value: JSON.stringify(input.auto_select_all) });
        }
        if (input.optional) {
            properties.push({ id: 'optional', value: JSON.stringify(input.optional) });
        }
        if (input.characteristic_id) {
            properties.push({ id: 'characteristic_id', value: input.characteristic_id });
        } else if (input.options && input.options.length > 0) {
            const obj: any = {};
            input.options.forEach(element => {
                obj[element.key] = element.value;
            });
            properties.push({ id: 'options', value: JSON.stringify(obj) });
        }
        let defaultValue = input.default_value;
        if (defaultValue === undefined || defaultValue === null) {
            switch (input.type) {
                case 'string':
                    defaultValue = '';
                    break;
                case 'long':
                    defaultValue = 0;
                    break;
                case 'boolean':
                    defaultValue = false;
                    break;
            }
        }
        return {
            id: input.id,
            label: input.label,
            type: input.type,
            default_value: defaultValue,
            properties
        };
    });

    return {
        inputs
    };
}

export function smartServiceInputsDescriptionToAbstractSmartServiceInput(value: SmartServiceInputsDescription): AbstractSmartServiceInput[] {
    return value.inputs.map(input => {
        const result = {
            id: input.id,
            label: input.label,
            type: input.type,
            default_value: input.default_value,
            order: 0,
            multiple: false,
            auto_select_all: false,
            optional: false,
        } as AbstractSmartServiceInput;
        input.properties.forEach(property => {
            try {
                if (property.id === 'description' && property.value !== '') {
                    result.description = property.value;
                }
                if (property.id === 'iot' && property.value !== '') {
                    result.iot_selectors = property.value.split(',').map(value2 => value2.trim());
                }
                if (property.id === 'criteria' && property.value !== '') {
                    result.criteria_list = [editableCriteria(JSON.parse(property.value))];
                }
                if (property.id === 'criteria_list' && property.value !== '') {
                    const criteriaList = JSON.parse(property.value);
                    result.criteria_list = Array.isArray(criteriaList) ? criteriaList.map(editableCriteria) : criteriaList;
                }
                if (property.id === 'entity_only' && property.value !== '') {
                    result.entity_only = JSON.parse(property.value);
                }
                if (property.id === 'same_entity' && property.value !== '') {
                    result.same_entity = property.value;
                }
                if (property.id === 'order' && property.value !== '') {
                    result.order = parseInt(property.value, 10);
                }
                if (property.id === 'multiple' && property.value !== '') {
                    result.multiple = JSON.parse(property.value);
                }
                if (property.id === 'auto_select_all' && property.value !== '') {
                    result.auto_select_all = JSON.parse(property.value);
                }
                if (property.id === 'optional' && property.value !== '') {
                    result.optional = JSON.parse(property.value);
                }
                if (property.id === 'characteristic_id' && property.value !== '') {
                    result.characteristic_id = property.value;
                }
                if (property.id === 'options' && property.value !== '') {
                    const obj = JSON.parse(property.value);
                    result.options = Object.entries(obj).map(([k, v]) => ({ key: k, value: v }));
                }
            } catch (e) {
                console.error(e);
            }
        });
        if (result.characteristic_id) {
            result.options = undefined;
        }
        // smart-service-repository reads criteria only next to an iot property, and the dialog shows them only with
        // iot selectors; dropping them here keeps unreachable criteria from blocking Save.
        if (!result.iot_selectors) {
            result.criteria_list = undefined;
        }
        return result;
    });
}

function isValidCamundaVariableName(variableName: string): boolean {
    if (!variableName) {
        return false;
    }
    // may not start with number
    if (variableName.match(/^\d/)) {
        return false;
    }
    // may not contain whitespaces
    if (variableName.match(/\s/g)) {
        return false;
    }
    // my not contain operators like +, -, *, /, =, >, ?, .
    if (['+', '-', '*', '\\', '/', '=', '>', '<', '?', '.', '&', '|', ',', '%', '!'].some(e => variableName.includes(e))) {
        return false;
    }
    // my not be literals like null, true, false
    if (['null', 'true', 'false'].some(e => variableName === e)) {
        return false;
    }
    // my not contain keywords like function, if, then, else, for, between, instance, of, not
    if (['function', 'if', 'then', 'else', 'for', 'between', 'instance', 'of', 'not'].some(e => variableName === e)) {
        return false;
    }
    return true;
}
