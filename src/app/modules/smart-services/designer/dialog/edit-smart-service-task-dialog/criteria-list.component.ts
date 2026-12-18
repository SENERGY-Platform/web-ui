/*
 * Copyright 2022 InfAI (CC SES)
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



import { Component, EventEmitter, Input, OnInit, Output, ChangeDetectionStrategy, inject } from '@angular/core';
import {
    DeviceTypeAspectModel,
    DeviceTypeAspectNodeModel,
    DeviceTypeDeviceClassModel,
    DeviceTypeFunctionModel,
} from '../../../../metadata/device-types-overview/shared/device-type.model';
import { FunctionsService } from '../../../../metadata/functions/shared/functions.service';
import { DeviceTypeService } from '../../../../metadata/device-types-overview/shared/device-type.service';
import { DeviceClassesService } from '../../../../metadata/device-classes/shared/device-classes.service';
import { FunctionsPermSearchModel } from '../../../../metadata/functions/shared/functions-perm-search.model';
import { AspectClassification, aspectTreeFromAspectNodes, classifyAspects, withStoredAspects } from '../../../../../core/components/aspect-select/aspect-select.model';
import {
    copyCriteriaInto,
    criteriaAspectsLabel,
    criteriaHasAspectClassCollision,
    editableCriteria,
    InputCriteriaOption,
    setCriteriaAspects,
    SmartServiceCriteria,
    storableCriteria,
} from '../../shared/smart-service-criteria';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, MatExpansionPanelDescription } from '@angular/material/expansion';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MtxSelect, MtxOption } from '@ng-matero/extensions/select';
import { FormsModule } from '@angular/forms';
import { MatErrorMessagesDirective } from '../../../../../core/directives/matError.directive';
import { AspectSelectComponent } from '../../../../../core/components/aspect-select/aspect-select.component';
import { MatButton } from '@angular/material/button';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { PagedSelectConfig, PagedSelectDirective } from '../../../../../core/components/paged-select/paged-select.directive';
import { DeviceGroupsService } from '../../../../devices/device-groups/shared/device-groups.service';
import { forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';

@Component({
    selector: 'senergy-criteria-list',
    templateUrl: './criteria-list.component.html',
    styleUrls: ['./criteria-list.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, MatExpansionPanelDescription, MatFormField, MatLabel, MtxSelect, FormsModule, MtxOption, MatError, MatErrorMessagesDirective, AspectSelectComponent, MatButton, PagedSelectDirective, MatMenu, MatMenuItem, MatMenuTrigger, MatTooltip]
})
export class CriteriaListComponent implements OnInit {
    private functionsService = inject(FunctionsService);
    private deviceTypesService = inject(DeviceTypeService);
    private deviceClassService = inject(DeviceClassesService);
    private deviceGroupsService = inject(DeviceGroupsService);


    @Input() criteria_json = '[]';
    /** criteria of the smart-service inputs, offered to copy into a criteria of the list (SNRGY-2404) */
    @Input() inputCriteria: InputCriteriaOption[] = [];
    /** explains which criteria are offered for copying */
    @Input() inputCriteriaHint = '';
    @Output() changed: EventEmitter<string> = new EventEmitter<string>();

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
    aspects: DeviceTypeAspectModel[] = [];

    criteriaList: SmartServiceCriteria[] = [];

    private aspectNodes: DeviceTypeAspectNodeModel[] | null = null;
    private aspectNames = new Map<string, string>();
    private classified = new Map<string, AspectClassification>();

    constructor() {
        this.deviceTypesService.getAspectNodesWithFunctionOfDevicesOnly().subscribe((nodes: DeviceTypeAspectNodeModel[]) => {
            this.aspectNodes = nodes;
            this.aspectNames = new Map(nodes.map((node) => [node.id, node.name]));
            this.rebuildAspects();
        });
    }

    ngOnInit(): void {
        const parsed = JSON.parse(this.criteria_json);
        this.criteriaList = Array.isArray(parsed) ? parsed.map(editableCriteria) : parsed;
        if (Array.isArray(this.criteriaList)) {
            this.nameFunctions(this.criteriaList.map((criteria) => criteria?.function_id));
            this.nameDeviceClasses(this.criteriaList.map((criteria) => criteria?.device_class_id));
        }
        // the names of the offered criteria, for the items of the copy menu
        this.nameFunctions(this.inputCriteria.map((option) => option.criteria.function_id));
        this.nameDeviceClasses(this.inputCriteria.map((option) => option.criteria.device_class_id));
        this.rebuildAspects();
    }

    emitUpdate() {
        this.changed.emit(JSON.stringify(this.criteriaList.map(storableCriteria)));
    }

    setAspects(criteria: SmartServiceCriteria, aspectIds: string[] | null) {
        setCriteriaAspects(criteria, aspectIds);
        this.emitUpdate();
    }

    /** Copies the criteria of an input into one of the list, once; a later change of the input is not followed. */
    copyInputCriteria(criteria: SmartServiceCriteria, option: InputCriteriaOption) {
        copyCriteriaInto(criteria, option.criteria);
        this.rebuildAspects();
        this.emitUpdate();
    }

    hasAspectClassCollision(criteria: SmartServiceCriteria): boolean {
        return criteriaHasAspectClassCollision(criteria, this.classified);
    }

    removeCriteria(list: SmartServiceCriteria[], index: number): SmartServiceCriteria[] {
        list.splice(index, 1);
        return list;
    }

    addCriteria(list: SmartServiceCriteria[]): SmartServiceCriteria[] {
        list.push({ interaction: 'request', aspect_id: '', device_class_id: '', function_id: '' });
        return list;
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

    /**
     * The listing only holds aspects some device uses with a function, so a stored aspect it lacks (a deleted one,
     * or one no device uses anymore) is offered under its id: this list is re-emitted whole on every edit, and
     * opening it empty would drop that aspect on an unrelated change.
     */
    private rebuildAspects() {
        if (this.aspectNodes === null) {
            return;
        }
        const stored = Array.isArray(this.criteriaList) ? this.criteriaList.flatMap((c) => c?.aspect_ids || []) : [];
        this.aspects = withStoredAspects(aspectTreeFromAspectNodes(this.aspectNodes), stored);
        this.classified = classifyAspects(this.aspects);
    }
}
