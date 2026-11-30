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

import { afterNextRender, ChangeDetectorRef, Component, ElementRef, Injector, OnInit, ChangeDetectionStrategy, inject, DestroyRef, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DialogHeaderComponent } from '../../../core/components/dialog-header/dialog-header.component';
import { FormSectionComponent } from '../../../core/components/form-section/form-section.component';
import { TreeDetailLayoutComponent } from '../../../core/components/tree-detail-layout/tree-detail-layout.component';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { WidgetModel } from '../../../modules/dashboard/shared/dashboard-widget.model';
import {
    ExportModel,
    ExportValueBaseModel,
    ExportValueCharacteristicModel
} from '../../../modules/exports/shared/export.model';
import { DashboardService } from '../../../modules/dashboard/shared/dashboard.service';
import { AbstractControl, FormArray, FormControl, FormGroup, FormBuilder, ValidatorFn, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { DeviceStatusConfigConvertRuleModel } from '../../device-status/shared/device-status-properties.model';
import {
    DataTableAggregations,
    DataTableElementModel,
    DataTableElementTypesEnum,
    DataTableOrderEnum,
    DataTablePropertiesModel,
    ExportValueTypes
} from '../shared/data-table.model';
import {
    criteriaAspectIds,
    DeviceTypeAspectModel,
    DeviceTypeCharacteristicsModel,
    DeviceTypeDeviceClassModel,
    DeviceTypeFunctionModel,
    DeviceTypeInteractionEnum,
    DeviceTypeServiceModel,
} from '../../../modules/metadata/device-types-overview/shared/device-type.model';
import { DeviceInstanceModel, DeviceSelectablesModel } from '../../../modules/devices/device-instances/shared/device-instances.model';
import { DataTableHelperService, DeviceTypeAspectNodeModelWithRootName } from '../shared/data-table-helper.service';
import { ExportService } from '../../../modules/exports/shared/export.service';
import { PipelineModel, PipelineOperatorModel } from '../../../modules/data/pipeline-registry/shared/pipeline.model';
import { defer, forkJoin, Observable, of } from 'rxjs';
import { DELETE_RETRY_NOTE, describeGeneratedResource, UnsavedGeneratedResources, unsavedNotice } from '../../shared/generated-resources';
import { GeneratedResourceJanitor } from '../../shared/generated-resource-janitor';
import { finalize, flatMap, map, mergeMap, tap } from 'rxjs/operators';
import { AutomationEngineService } from '../../../core/services/automation-engine.service';
import { EngineSchedule } from '../../../core/model/automation-engine.model';
import { DataTableService } from '../shared/data-table.service';
import {
    buildImportExport,
    buildPipelineOperatorExport,
    GENERATED_DEPLOYMENT_SVG,
    GENERATED_TASK_ID,
    generatedDeploymentXml,
    generatedScheduleCron,
    isFailedDeployment,
    SaveStepFailure,
} from './data-table-edit-dialog.save';
import { MatSnackBar } from '@angular/material/snack-bar';
import { snackError } from 'src/app/core/services/snack-bar-messages';
import { boundaryValidator, elementDetailsValidator, exportValidator } from './data-table-edit-dialog.validators';
import { environment } from '../../../../environments/environment';
import { v4 as uuid } from 'uuid';
import { DashboardResponseMessageModel } from 'src/app/modules/dashboard/shared/dashboard-response-message.model';
import { ConceptsCharacteristicsModel } from 'src/app/modules/metadata/concepts/shared/concepts-characteristics.model';
import { DeviceGroupCriteriaModel, DeviceGroupModel } from 'src/app/modules/devices/device-groups/shared/device-groups.model';
import { DeviceGroupsService } from 'src/app/modules/devices/device-groups/shared/device-groups.service';
import { ConceptsService } from 'src/app/modules/metadata/concepts/shared/concepts.service';
import { SingleValueAggregations } from '../../single-value/shared/single-value.model';
import { CompareWithFn, GroupValueFn } from '../../../core/model/mtx-select.model';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../core/directives/close-mtx-select-on-scroll.directive';
import { PagedSelectDirective } from '../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../core/components/paged-select/paged-select-source';
import { WidgetSpinnerComponent } from '../../components/widget-spinner/widget-spinner.component';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../core/directives/matError.directive';
import { MtxSelect, MtxOption, MtxSelectLabelTemplate } from '@ng-matero/extensions/select';
import { MatIcon } from '@angular/material/icon';
import { NgStyle, NgTemplateOutlet } from '@angular/common';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatSlideToggle } from '@angular/material/slide-toggle';

/** A control that starts as undefined, like the `[undefined]` entries of the untyped builder did. */
function unset<T>(validators?: ValidatorFn | ValidatorFn[]): FormControl<T | null | undefined> {
    return new FormControl<T | null | undefined>(undefined, validators);
}

type ConvertRuleGroup = FormGroup<{
    status: FormControl<string | null>;
    icon: FormControl<string | null>;
    color: FormControl<string | null>;
}>;

type ElementGroup = FormGroup<{
    id: FormControl<string | null | undefined>;
    name: FormControl<string | null | undefined>;
    valueType: FormControl<ExportValueTypes | null | undefined>;
    format: FormControl<string | null | undefined>;
    exportId: FormControl<string | null | undefined>;
    exportValuePath: FormControl<string | null | undefined>;
    exportValueName: FormControl<string | null | undefined>;
    exportCreatedByWidget: FormControl<boolean | null | undefined>;
    exportTagSelection: FormControl<string[] | null | undefined>;
    exportDbId: FormControl<string | null | undefined>;
    groupType: FormControl<string | null | undefined>;
    groupTime: FormControl<string | null | undefined>;
    unit: FormControl<string | null | undefined>;
    warning: FormGroup<{
        enabled: FormControl<boolean | null>;
        lowerBoundary: FormControl<number | null | undefined>;
        upperBoundary: FormControl<number | null | undefined>;
    }>;
    elementDetails: FormGroup<{
        elementType: FormControl<DataTableElementTypesEnum | null>;
        device: FormGroup<{
            aspectId: FormControl<string | null | undefined>;
            functionId: FormControl<string | null | undefined>;
            deviceId: FormControl<string | null | undefined>;
            serviceId: FormControl<string | null | undefined>;
            deploymentId: FormControl<string | null | undefined>;
            requestDevice: FormControl<boolean | null>;
            scheduleId: FormControl<string | null | undefined>;
        }>;
        pipeline: FormGroup<{
            pipelineId: FormControl<string | null | undefined>;
            operatorId: FormControl<string | null | undefined>;
        }>;
        import: FormGroup<{
            typeId: FormControl<string | null | undefined>;
            instanceId: FormControl<string | null | undefined>;
        }>;
        deviceGroup: FormGroup<{
            deviceGroupId: FormControl<string | null | undefined>;
            deviceGroupCriteria: FormControl<DeviceGroupCriteriaModel | null | undefined>;
            targetCharacteristic: FormControl<string | null | undefined>;
            deviceGroupAggregation: FormControl<DataTableAggregations | SingleValueAggregations | null>;
        }>;
    }>;
}>;

@Component({
    templateUrl: './data-table-edit-dialog.component.html',
    styleUrls: ['../../shared/dialog-list-detail.css', './data-table-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, FormSectionComponent, TreeDetailLayoutComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, PagedSelectDirective, WidgetSpinnerComponent, FormsModule, ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MtxSelect, MtxOption, MtxSelectLabelTemplate, MatIcon, NgStyle, NgTemplateOutlet, MatIconButton, MatTooltip, MatMenu, MatMenuItem, MatMenuTrigger, MatRadioGroup, MatRadioButton, MatSlideToggle, MatDialogActions, MatButton]
})
export class DataTableEditDialogComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<DataTableEditDialogComponent>>(MatDialogRef);
    dataTableHelperService = inject(DataTableHelperService);
    private dataTableService = inject(DataTableService);
    private dashboardService = inject(DashboardService);
    private exportService = inject(ExportService);
    private fb = inject(FormBuilder);
    private automationEngineService = inject(AutomationEngineService);
    private cdref = inject(ChangeDetectorRef);
    private deviceGroupsService = inject(DeviceGroupsService);
    private conceptsService = inject(ConceptsService);
    private destroyRef = inject(DestroyRef);
    private snackBar = inject(MatSnackBar);
    private janitor = inject(GeneratedResourceJanitor);
    private injector = inject(Injector);

    dashboardId: string;
    widgetId: string;
    widget: WidgetModel = {} as WidgetModel;
    private selection = -1;
    /** Elements whose form was shown once. It stays in the DOM, hidden, like the content of a collapsed expansion panel. */
    readonly opened = new WeakSet<AbstractControl>();
    private nameFocused = false;
    @ViewChildren('aliasInput') aliasInputs?: QueryList<ElementRef<HTMLInputElement>>;
    elementTypes = DataTableElementTypesEnum;
    exportTypes = ExportValueTypes;
    orderValues = DataTableOrderEnum;
    operatorExportValueCache = new Map<string, ExportValueBaseModel[]>();
    numReady = 0;
    numReadyNeeded = 2; // helper and widget raw data
    ready = false;
    saving = false;
    // generated by attempts not yet saved: cleaned up after a save that no longer uses them, or on close
    private unsaved = new UnsavedGeneratedResources({
        delete: (resources) => this.dataTableService.deleteResources(resources),
        reportNotDeleted: (failed, unconfirmed, logged) => snackError(this.snackBar, unsavedNotice(failed, unconfirmed, logged)),
    });
    icons: string[] = [
        'power',
        'power_off',
        'toggle_on',
        'toggle_off',
        'sensor_window',
        'sensor_door',
        'meeting_room',
        'tv',
        'tv_off',
        'flash_on',
        'flash_off',
        'emoji_objects',
        'check_circle_outline',
        'highlight_off',
        'heat'
    ];
    groupTypes = [
        'mean',
        'sum',
        'count',
        'median',
        'min',
        'max',
        'first',
        'last',
        'difference-first',
        'difference-last',
        'difference-min',
        'difference-max',
        'difference-count',
        'difference-mean',
        'difference-sum',
        'difference-median',
    ];
    formGroup = this.fb.group({
        name: unset<string>(Validators.required),
        order: unset<DataTableOrderEnum>(Validators.required),
        valueAlias: unset<string>(),
        refreshTime: unset<number | string>(),
        elements: this.fb.array<ElementGroup>([]),
        convertRules: this.fb.array<ConvertRuleGroup>([]),
        valuesPerElement: [1, [Validators.min(1)]],
    });
    userHasUpdateNameAuthorization = false;
    userHasUpdatePropertiesAuthorization = false;
    aspects: DeviceTypeAspectModel[] = [];
    functions: DeviceTypeFunctionModel[] = [];
    deviceClasses: DeviceTypeDeviceClassModel[] = [];
    concepts: Map<string, ConceptsCharacteristicsModel | null> = new Map();
    /** Device groups the selects have shown or resolved, by id. getCriteria reads them. */
    private deviceGroupsById = new Map<string, DeviceGroupModel>();
    deviceGroupSource: PagedSelectConfig<DeviceGroupModel> = {
        // the criteria of a shown group need its aspects, functions and device classes, as byIds loads them
        page: (search, limit, offset) =>
            this.deviceGroupsService.getDeviceGroups(search, limit, offset, 'name', 'asc', true).pipe(
                mergeMap((resp) => {
                    const groups = this.prepareDeviceGroups(resp.result);
                    return this.loadCriteriaMetadata(groups).pipe(map(() => ({ items: groups, total: resp.total })));
                }),
            ),
        byIds: (ids) =>
            this.deviceGroupsService.getDeviceGroupListByIds(ids, true).pipe(
                mergeMap((groups) => this.loadCriteriaMetadata(this.prepareDeviceGroups(groups)).pipe(map(() => groups))),
            ),
        idOf: (group) => group.id,
    };
    aggregations = Object.values(DataTableAggregations);


    constructor() {
        const data = inject<{
            dashboardId: string;
            widgetId: string;
            userHasUpdateNameAuthorization: boolean;
            userHasUpdatePropertiesAuthorization: boolean;
        }>(MAT_DIALOG_DATA);

        this.dashboardId = data.dashboardId;
        this.widgetId = data.widgetId;
        this.userHasUpdateNameAuthorization = data.userHasUpdateNameAuthorization;
        this.userHasUpdatePropertiesAuthorization = data.userHasUpdatePropertiesAuthorization;
        this.unsaved.logTo(this.janitor.session(this.dashboardId, this.widgetId));
        this.destroyRef.onDestroy(() => this.unsaved.close());
    }

    get convertRulesControl(): FormArray<ConvertRuleGroup> {
        return this.formGroup.controls.convertRules;
    }

    ngOnInit() {
        this.dataTableHelperService.initialize().subscribe(() => {
            this.numReady++;
            this.setReady();
        });
        this.getWidgetData();
        this.formGroup.get('valuesPerElement')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(v => {
            this.formGroup.controls.elements.controls.forEach(c => {
                const dg = c.controls.elementDetails.controls.deviceGroup;
                if (dg === undefined) {
                    return;
                }
                if ((v as number) > 1) {
                    dg?.patchValue({ deviceGroupAggregation: SingleValueAggregations.Latest });
                    dg?.get('deviceGroupAggregation')?.disable();
                } else {
                    dg?.get('deviceGroupAggregation')?.enable();
                }
            });
        });
    }

    onFunctionSelected(element: AbstractControl): Observable<DeviceSelectablesModel[]> {
        const functionId = element.get('elementDetails')?.get('device')?.get('functionId')?.value;
        const aspectId = element.get('elementDetails')?.get('device')?.get('aspectId')?.value;
        if (aspectId) {
            return this.dataTableHelperService.preloadDevicesOfFunctionAndAspect(aspectId, functionId);
        }
        return of([]);
    }

    compareSelectables(a: DeviceInstanceModel, b: DeviceInstanceModel) {
        return a !== undefined && b !== undefined && a.id !== undefined && b.id !== undefined && a.id === b.id;
    }

    compareValues(a: ExportValueCharacteristicModel, b: ExportValueCharacteristicModel) {
        return (
            a !== undefined &&
            b !== undefined &&
            a.Name !== undefined &&
            b.Name !== undefined &&
            a.Path !== undefined &&
            b.Path !== undefined &&
            a.Name === b.Name &&
            a.Path === b.Path
        );
    }

    compareServices(a: DeviceTypeServiceModel, b: DeviceTypeServiceModel) {
        return a !== undefined && b !== undefined && a.id !== undefined && b.id !== undefined && a.id === b.id;
    }

    compareExportValues(a: ExportValueCharacteristicModel, b: ExportValueCharacteristicModel): boolean {
        return a !== undefined && b !== undefined && a.Path !== undefined && b.Path !== undefined && a.Path === b.Path;
    }

    compareExports(a: ExportModel, b: ExportModel) {
        return a !== undefined && b !== undefined && a.ID !== undefined && b.ID !== undefined && a.ID === b.ID;
    }

    getWidgetData() {
        if (this.dashboardId === undefined || this.widgetId === undefined) {
            return;
        }
        this.dashboardService.getWidget(this.dashboardId, this.widgetId).subscribe((widget: WidgetModel) => {
            this.widget = widget;
            this.formGroup.patchValue({
                name: widget.name,
                order: widget.properties.dataTable?.order || this.orderValues.Default,
                valueAlias: widget.properties.dataTable?.valueAlias,
                refreshTime: widget.properties.dataTable?.refreshTime || 60,
                valuesPerElement: widget.properties.dataTable?.valuesPerElement || 1,
            });

            const convertRules = widget.properties.dataTable?.convertRules || [];
            convertRules.forEach((rule) => this.addConvertRule(rule));

            const measurements: DataTableElementModel[] = this.widget.properties.dataTable?.elements || [];
            measurements.forEach((measurement) => this.addMeasurement(measurement, true));

            if (measurements.length === 0) {
                this.addNewMeasurement();
                this.step = -1; // the table settings stay selected
            }
            this.numReady++;
            this.setReady();
        });
    }

    getElements(): FormArray<ElementGroup> {
        return this.formGroup.controls.elements;
    }

    getWarningGroup(element: AbstractControl): FormGroup {
        return element.get('warning') as FormGroup;
    }

    addMeasurement(measurement: DataTableElementModel | undefined, init: boolean = false) {
        const newGroup: ElementGroup = this.fb.group(
            {
                id: unset<string>(Validators.required),
                name: unset<string>(Validators.required),
                valueType: unset<ExportValueTypes>(Validators.required),
                format: unset<string>(),
                exportId: unset<string>(Validators.required),
                exportValuePath: unset<string>(),
                exportValueName: unset<string>(),
                exportCreatedByWidget: unset<boolean>(),
                exportTagSelection: unset<string[]>(),
                exportDbId: unset<string>(),
                groupType: unset<string>(),
                groupTime: unset<string>(),
                unit: unset<string>(),
                warning: this.fb.group(
                    {
                        enabled: [false],
                        lowerBoundary: unset<number>(),
                        upperBoundary: unset<number>(),
                    },
                    { validators: [boundaryValidator()] },
                ),
                elementDetails: this.fb.group(
                    {
                        elementType: [DataTableElementTypesEnum.DEVICE, Validators.required],
                        device: this.fb.group({
                            aspectId: unset<string>(),
                            functionId: unset<string>(),
                            deviceId: unset<string>(),
                            serviceId: unset<string>(),
                            deploymentId: unset<string>(),
                            requestDevice: [false],
                            scheduleId: unset<string>(),
                        }),
                        pipeline: this.fb.group({
                            pipelineId: unset<string>(),
                            operatorId: unset<string>(),
                        }),
                        import: this.fb.group({
                            typeId: unset<string>(),
                            instanceId: unset<string>(),
                        }),
                        deviceGroup: this.fb.group({
                            deviceGroupId: unset<string>(),
                            deviceGroupCriteria: unset<DeviceGroupCriteriaModel>(),
                            targetCharacteristic: unset<string>(),
                            deviceGroupAggregation: this.fb.control<DataTableAggregations | SingleValueAggregations | null>(SingleValueAggregations.Latest),
                        }),
                    },
                    { validators: [elementDetailsValidator()] },
                ),
            },
            { validators: [exportValidator()] },
        );

        // Init valueChanges listeners
        newGroup
            .get('elementDetails')
            ?.get('elementType')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((elementType) => this.enableDisableElementDetailsFields(newGroup, elementType as DataTableElementTypesEnum));

        newGroup
            .get('elementDetails')
            ?.get('device')
            ?.get('aspectId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((aspectId) => {
                if (aspectId !== null) {
                    if (init) {
                        this.numReadyNeeded++;
                    }
                    this.dataTableHelperService.preloadMeasuringFunctionsOfAspect(aspectId as string).subscribe(() => {
                        if (init) {
                            this.numReady++;
                            this.setReady();
                        }
                    });
                }
            });

        newGroup
            .get('elementDetails')
            ?.get('device')
            ?.get('functionId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
                if (init) {
                    this.numReadyNeeded++;
                }
                this.onFunctionSelected(newGroup).subscribe(() => {
                    if (init) {
                        this.numReady++;
                        this.setReady();
                    }
                });
            });

        newGroup
            .get('elementDetails')
            ?.get('device')
            ?.get('serviceId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
                this.onServiceSelected(newGroup);
                this.onExportValueSelected(newGroup);
            }
            );

        newGroup
            .get('elementDetails')
            ?.get('device')
            ?.get('deviceId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
                this.onExportValueSelected(newGroup);
                this.runChangeDetection();  // avoids changedAfterChecked error
            });

        newGroup
            .get('elementDetails')
            ?.get('pipeline')
            ?.get('operatorId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onOperatorSelected(newGroup));

        newGroup
            .get('elementDetails.import.typeId')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => this.dataTableHelperService.preloadFullImportType(id as string | null).subscribe());

        newGroup.get('exportValuePath')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onExportValueSelected(newGroup));

        newGroup.get('valueType')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
            if (value === this.exportTypes.INTEGER || value === this.exportTypes.FLOAT) {
                this.getWarningGroup(newGroup).get('enabled')?.enable();
                newGroup.get('format')?.enable();
            } else {
                this.getWarningGroup(newGroup).disable();
                newGroup.get('format')?.disable();
            }
            this.runChangeDetection();
        });

        newGroup
            .get('warning')
            ?.get('enabled')
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((enabled) => {
                const warnGroup = this.getWarningGroup(newGroup);
                if (!enabled) {
                    warnGroup.patchValue({
                        lowerBoundary: undefined,
                        upperBoundary: undefined,
                    });
                    warnGroup.get('lowerBoundary')?.disable();
                    warnGroup.get('upperBoundary')?.disable();
                } else {
                    warnGroup.get('lowerBoundary')?.enable();
                    warnGroup.get('upperBoundary')?.enable();
                }
            });

        newGroup.get('elementDetails.deviceGroup.deviceGroupId')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
            if (!id) {
                return;
            }
            // a group the selects have shown is known; a stored one is fetched here, since its select may not be rendered yet
            const group = this.deviceGroupsById.get(id as string);
            const groups$ = group ? of([group]) : this.deviceGroupsService.getDeviceGroupListByIds([id as string], true).pipe(map((loaded) => this.prepareDeviceGroups(loaded)));
            groups$.pipe(mergeMap((loaded) => this.loadCriteriaMetadata(loaded))).subscribe();
        });

        newGroup.get('exportId')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((exportId) => {
            this.dataTableHelperService.preloadExportTags(exportId as string | null).subscribe();
            newGroup.get('exportDbId')?.setValue(this.dataTableHelperService.getPreloadedExportById(exportId as string)?.ExportDatabaseID);
        });

        newGroup.get('elementDetails.deviceGroup.deviceGroupCriteria')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(criteria => {
            if (criteria == null) {
                return;
            }
            const update = function (that: DataTableEditDialogComponent) {
                if (that.functions.length === 0) { // delay until functions populated
                    setTimeout(() => update(that), 100);
                    return;
                }
                const conceptId = that.functions.find(f => f.id === criteria.function_id)?.concept_id;
                if (conceptId !== undefined) {
                    that.conceptsService.getConceptWithCharacteristics(conceptId).subscribe(c => that.concepts.set(conceptId, c));
                }
            };
            update(this);
        });
        newGroup.get('unit')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(unit => {
            const functionId = newGroup.get('elementDetails')?.get('deviceGroup')?.get('deviceGroupCriteria')?.value?.function_id;
            const f = this.functions.find(f2 => f2.id === functionId);
            if (f === undefined) {
                return;
            }
            const characteristic = this.concepts.get(f?.concept_id)?.characteristics.find(c => this.getDisplayUnit(c) === unit);
            newGroup.controls.elementDetails.controls.deviceGroup.patchValue({ targetCharacteristic: characteristic?.id });
            if (characteristic === undefined) {
                return;
            }
            newGroup.patchValue({ valueType: DataTableHelperService.translateValueType(characteristic?.type) as ExportValueTypes });
        });

        if ((this.formGroup.get('valuesPerElement')?.value || 0) > 1) {
            newGroup.get('elementDetails.deviceGroup.deviceGroupAggregation')?.disable();
        }

        if (measurement !== undefined) {
            newGroup.patchValue(measurement);
        } else {
            newGroup.patchValue({ id: uuid() });
        }
        this.getElements().push(newGroup);
    }

    close(): void {
        this.dialogRef.close();
    }

    updateName(): Observable<DashboardResponseMessageModel> {
        const newName = this.formGroup.get('name')?.value as string;
        this.widget.name = newName;
        return this.dashboardService.updateWidgetName(this.dashboardId, this.widgetId, newName);
    }

    save(): void {
        this.saving = true;
        this.unsaved.startAttempt();
        this.ensureCorrectExportCreatedByWidget();
        const updateObs: Observable<any>[] = [];

        if (this.userHasUpdateNameAuthorization) {
            updateObs.push(this.updateName());
        }

        if (this.userHasUpdatePropertiesAuthorization) {
            const observables: Observable<any>[] = [];

            observables.push(...this.createDeploymentsAndSchedules());
            observables.push(...this.createExports());

            const obs = forkJoin(observables)
                .pipe(
                    flatMap((results) => {
                        const failures = results.filter((r): r is SaveStepFailure => r instanceof SaveStepFailure);
                        if (failures.length > 0) {
                            const texts = failures.map((f) => 'the ' + f.step + ' for ' + f.elementName);
                            snackError(this.snackBar, 'Could not create ' + texts.join(', ') + ', the widget was not saved');
                            // not an 'OK' response, so the dialog stays open
                            return of({ message: 'error' } as DashboardResponseMessageModel);
                        }
                        // widget.properties.dataTable stays the last persisted state until the save succeeded
                        const dataTable = this.formGroup.value as DataTablePropertiesModel;
                        return this.dashboardService
                            .updateWidgetProperty(this.dashboardId, this.widgetId, [], { ...this.widget.properties, dataTable })
                            .pipe(
                                tap((response) => {
                                    const sent = this.dataTableService.generatedResources(dataTable.elements);
                                    if (response.message === 'OK') {
                                        this.unsaved.propertiesSaved(sent);
                                        this.cleanUpAfterSave(dataTable);
                                    } else {
                                        this.unsaved.propertiesNotSaved(
                                            sent,
                                            this.dataTableService.generatedResources(this.widget.properties.dataTable?.elements),
                                        );
                                    }
                                }),
                            );
                    }),
                );

            updateObs.push(obs);
        }

        forkJoin(updateObs).pipe(finalize(() => this.unsaved.endAttempt())).subscribe((responses) => {
            const errorOccured = responses.find((response) => response.message != 'OK');
            if (!errorOccured) {
                this.dialogRef.close(this.widget);
            } else {
                this.saving = false;
            }
        });
    }

    /**
     * Cleans up what the last persisted widget and every attempt of this dialog generated, except what the saved widget
     * still uses, then makes the saved widget the persisted state.
     */
    private cleanUpAfterSave(dataTable: DataTablePropertiesModel): void {
        const candidates = [...this.dataTableService.generatedResources(this.widget.properties.dataTable?.elements), ...this.unsaved.takeForSave()];
        const stillUsed = [...this.dataTableService.generatedResources(dataTable.elements), ...this.unsaved.possiblyStored()];
        this.widget.properties.dataTable = dataTable;
        this.unsaved.releaseUnused(candidates, stillUsed).subscribe(({ failed, retried }) => {
            if (failed.length > 0) {
                snackError(
                    this.snackBar,
                    'The widget was saved, but the old ' + failed.map(describeGeneratedResource).join(', ') + ' could not be deleted' + (retried ? DELETE_RETRY_NOTE : ''),
                );
            }
        });
    }

    addNewMeasurement(focusAlias = false) {
        this.addMeasurement(undefined);
        this.select(this.getElements().controls.length - 1, focusAlias);
    }

    /** The entry selected in the list: -1 is the table settings, otherwise the index of an element. */
    get step(): number {
        return this.selection;
    }

    set step(index: number) {
        this.selection = index;
        const element = this.getElements().controls[index];
        if (element !== undefined) {
            this.opened.add(element);
        }
    }

    select(index: number, focusAlias = false) {
        this.step = index;
        if (focusAlias) {
            afterNextRender(() => this.focusAlias(), { injector: this.injector });
        }
    }

    /** The form renders after the dialog's own initial focus ran, so the name field is focused once when it appears. */
    @ViewChild('nameInput') set nameInput(input: ElementRef<HTMLInputElement> | undefined) {
        if (input !== undefined && !this.nameFocused) {
            this.nameFocused = true;
            afterNextRender(() => input.nativeElement.focus(), { injector: this.injector });
        }
    }

    private focusAlias() {
        const controls = this.getElements().controls;
        const shown = controls.filter((element) => this.opened.has(element));
        this.aliasInputs?.get(shown.indexOf(controls[this.step]))?.nativeElement.focus();
    }

    /** Selection from the keyboard; keys pressed on the row menu button stay with the button. */
    selectByKey(event: Event, index: number) {
        if (event.target === event.currentTarget) {
            event.preventDefault();
            this.select(index);
        }
    }

    rowLabel(index: number): string {
        return this.getElement(index).get('name')?.value || 'Element ' + (index + 1);
    }

    elementTypeLabel(element: AbstractControl): string {
        switch (element.get('elementDetails')?.get('elementType')?.value) {
            case this.elementTypes.DEVICE:
                return 'Device';
            case this.elementTypes.PIPELINE:
                return 'Pipeline';
            case this.elementTypes.IMPORT:
                return 'Import';
            case this.elementTypes.DEVICE_GROUP:
                return 'Device group';
            default:
                return '';
        }
    }

    tableInvalid(): boolean {
        const { name, order, valueAlias, refreshTime, valuesPerElement } = this.formGroup.controls;
        return [name, order, valueAlias, refreshTime, valuesPerElement].some((control) => control.invalid);
    }

    incompleteElements(): number {
        return this.getElements().controls.filter((element) => element.invalid).length;
    }

    /** The reason the widget cannot be saved, naming the incomplete elements when they are the cause. */
    configurationProblem(): string {
        const incomplete = this.incompleteElements();
        if (incomplete === 0) {
            return 'Widget not configured correctly';
        }
        return 'Widget not configured correctly: ' + incomplete + (incomplete === 1 ? ' element' : ' elements') + ' incomplete';
    }

    getBoundaryWarningTooltip(element: AbstractControl): string {
        const wg = this.getWarningGroup(element);
        const warningEnabled = wg.get('enabled') as FormControl;
        if (warningEnabled.value === true && wg.invalid) {
            if (wg.getError('lowerBiggerThanUpper') !== undefined) {
                return 'Lower boundary can\'t be bigger than upper boundary';
            }
            if (wg.getError('nothingSelected') !== undefined) {
                return 'Set at least one value';
            }
        }
        if (warningEnabled.disabled && (element.get('valueType') as FormControl).valid) {
            return 'Warnings only work with numeric types';
        }
        return '';
    }

    compareIds(a: { id: string } | string, b: { id: string } | string): boolean {
        if (typeof a === 'string' && typeof b === 'string') {
            return a === b;
        } else if (typeof a === 'object' && typeof b === 'object') {
            return a.id === b.id;
        } else if (typeof a === 'string' && typeof b === 'object') {
            return a === b.id;
        } else if (typeof a === 'object' && typeof b === 'string') {
            return a.id === b;
        }
        return false;
    }

    removeTab(index: number) {
        this.getElements().controls.splice(index, 1);
        if (this.step === index) {
            this.step = index - 1;
        } else if (this.step > index) {
            this.step--;
        }
    }

    moveUp(index: number) {
        this.changePosition(index, true);
    }

    moveDown(index: number) {
        this.changePosition(index, false);
    }

    changePosition(index: number, isUp: boolean) {
        const removed = this.getElement(index);
        this.getElements().controls.splice(index, 1);
        const target = isUp ? index - 1 : index + 1;
        this.getElements().controls.splice(target, 0, removed);
        // the selection stays with its element
        if (target >= 0 && target < this.getElements().length) {
            if (this.step === index) {
                this.step = target;
            } else if (this.step === target) {
                this.step = index;
            }
        }
    }

    addConvertRule(convertRule: DeviceStatusConfigConvertRuleModel = {} as DeviceStatusConfigConvertRuleModel) {
        this.convertRulesControl.push(this.setConvertRule(convertRule));
    }

    getIcon(index: number): string {
        return this.convertRulesControl.at(index).value.icon as string;
    }

    getColor(index: number): string {
        return this.convertRulesControl.at(index).value.color as string;
    }

    deleteConvertRule(index: number): void {
        this.convertRulesControl.removeAt(index);
    }

    isDevice(element: AbstractControl): boolean {
        return element.get('elementDetails')?.get('elementType')?.value === this.elementTypes.DEVICE;
    }

    isDeviceGroup(element: AbstractControl): boolean {
        return element.get('elementDetails')?.get('elementType')?.value === this.elementTypes.DEVICE_GROUP;
    }

    isPipeline(element: AbstractControl): boolean {
        return element.get('elementDetails')?.get('elementType')?.value === this.elementTypes.PIPELINE;
    }

    isImport(element: AbstractControl): boolean {
        return element.get('elementDetails')?.get('elementType')?.value === this.elementTypes.IMPORT;
    }

    getFunctions(element: AbstractControl): DeviceTypeFunctionModel[] {
        if (!this.ready) {
            return [];
        }
        let functions: DeviceTypeFunctionModel[] = [];
        const aspectId = element.get('elementDetails')?.get('device')?.get('aspectId')?.value;
        if (aspectId !== undefined && aspectId !== null) {
            functions = this.dataTableHelperService.getMeasuringFunctionsOfAspect(aspectId);
        }
        let functionId = element.get('elementDetails')?.get('device')?.get('functionId')?.value;
        if (functionId !== null && functions.findIndex((f) => f.id === functionId) === -1) {
            functionId = null;
            element.get('elementDetails')?.get('device')?.patchValue({ functionId });
        }
        if (functionId === null && functions.length === 1) {
            element.get('elementDetails')?.get('device')?.patchValue({ functionId: functions[0].id });
        }
        return functions;
    }

    getSelectables(element: AbstractControl): DeviceSelectablesModel[] {
        if (!this.ready) {
            return [];
        }
        const aspectId = element.get('elementDetails')?.get('device')?.get('aspectId')?.value;
        const functionId = element.get('elementDetails')?.get('device')?.get('functionId')?.value;
        const selectables = this.dataTableHelperService.getDevicesOfFunctionAndAspect(aspectId, functionId);

        let deviceId = element.get('elementDetails')?.get('device')?.get('deviceId')?.value;
        if (deviceId !== null && selectables.findIndex((d) => d.device.id === deviceId) === -1) {
            deviceId = null;
            element.get('elementDetails')?.get('device')?.patchValue({ deviceId });
        }
        if (deviceId === null && selectables.length === 1) {
            element.get('elementDetails')?.get('device')?.patchValue({ deviceId: selectables[0].device.id });
        }

        return selectables;
    }

    compareSelectableDevices(a: DeviceSelectablesModel | string, b: DeviceSelectablesModel | string): boolean {
        if (typeof a === 'string' && typeof b === 'string') {
            return a === b;
        } else if (typeof a === 'object' && typeof b === 'object') {
            return a.device.id === b.device.id;
        } else if (typeof a === 'string' && typeof b === 'object') {
            return a === b.device.id;
        } else if (typeof a === 'object' && typeof b === 'string') {
            return a.device.id === b;
        }
        return false;
    }

    getServices(element: AbstractControl): DeviceTypeServiceModel[] {
        if (!this.ready) {
            return [];
        }
        const deviceId = element.get('elementDetails')?.get('device')?.get('deviceId')?.value;
        let selectedSelectable: DeviceSelectablesModel | undefined = { services: [] as DeviceTypeServiceModel[] } as DeviceSelectablesModel;
        if (deviceId !== null) {
            selectedSelectable = this.getSelectables(element).find((selectable) => selectable.device.id === deviceId);
            if (selectedSelectable === undefined) {
                selectedSelectable = { services: [] as DeviceTypeServiceModel[] } as DeviceSelectablesModel;
            }
        }
        let serviceId = element.get('elementDetails')?.get('device')?.get('serviceId')?.value;
        if (serviceId !== null && selectedSelectable.services.findIndex((s) => s.id === serviceId) === -1) {
            serviceId = null;
            element.get('elementDetails')?.get('device')?.patchValue({ serviceId });
        }
        if (serviceId === null && selectedSelectable.services.length === 1) {
            element.get('elementDetails')?.get('device')?.patchValue({ serviceId: selectedSelectable.services[0].id });
        }

        return selectedSelectable.services;
    }

    getServiceValues(element: AbstractControl): ExportValueCharacteristicModel[] {
        if (!this.ready) {
            return [];
        }
        const selectedService = this.getSelectedService(element);
        let values: ExportValueCharacteristicModel[] = [];
        if (selectedService !== undefined) {
            values = this.dataTableHelperService.getServiceValues(selectedService);
        }

        let exportValuePath = element.get('exportValuePath')?.value;
        if (exportValuePath !== null && values.findIndex((v) => v.Path === exportValuePath) === -1) {
            exportValuePath = null;
            element.patchValue({ exportValuePath });
        }
        if (exportValuePath === null && values.length === 1) {
            element.patchValue({ exportValuePath: values[0].Path });
        }

        return values;
    }

    compareExportValueCharacteristicModel(a: ExportValueCharacteristicModel | string, b: ExportValueCharacteristicModel | string): boolean {
        if (typeof a === 'string' && typeof b === 'string') {
            return a === b;
        } else if (typeof a === 'object' && typeof b === 'object') {
            return a.Path === b.Path;
        } else if (typeof a === 'string' && typeof b === 'object') {
            return a === b.Path;
        } else if (typeof a === 'object' && typeof b === 'string') {
            return a.Path === b;
        }
        return false;
    }

    getExports(element: AbstractControl): ExportModel[] {
        if (!this.ready) {
            return [];
        }
        let exports: ExportModel[] = [];

        const exportValuePath = element.get('exportValuePath')?.value;
        if (exportValuePath !== undefined && exportValuePath !== null && exportValuePath !== '') {
            if (this.isDevice(element)) {
                const deviceId = element.get('elementDetails')?.get('device')?.get('deviceId')?.value;
                const serviceId = element.get('elementDetails')?.get('device')?.get('serviceId')?.value;
                if (deviceId !== null && serviceId !== null) {
                    exports = this.dataTableHelperService.getExportsForDeviceAndValue(serviceId, deviceId, exportValuePath);
                }
            } else if (this.isPipeline(element)) {
                const pipelineId = element.get('elementDetails')?.get('pipeline')?.get('pipelineId')?.value;
                if (pipelineId !== null) {
                    const operatorId = element.get('elementDetails')?.get('pipeline')?.get('operatorId')?.value;
                    if (operatorId !== null) {
                        const operator = this.getOperators(element).find((op) => op.id === operatorId);
                        if (operator !== undefined) {
                            exports = this.dataTableHelperService.getExportsForPipelineOperatorValue(
                                pipelineId,
                                operator.name,
                                operatorId,
                                exportValuePath,
                            );
                        }
                    }
                }
            } else if (this.isImport(element)) {
                exports = this.dataTableHelperService.getExportsOfImportInstance(
                    element.get('elementDetails.import.instanceId')?.value,
                    exportValuePath,
                );
            }
        }

        if (exports.length === 0) {
            element.get('exportId')?.disable();
            element.patchValue({ exportCreatedByWidget: true });
        } else {
            element.get('exportId')?.enable();
            element.patchValue({ exportCreatedByWidget: false });
        }

        let exportId = element.get('exportId')?.value;
        if (exportId !== null) {
            if (exports.findIndex((e) => e.ID === exportId) === -1) {
                exportId = null;
                element.patchValue({ exportId });
            }
        }
        if (exportId === null && exports.length === 1) {
            element.patchValue({ exportId: exports[0].ID });
        }

        return exports;
    }

    getOperators(element: AbstractControl): PipelineOperatorModel[] {
        if (!this.ready) {
            return [];
        }
        const pipelineId = element.get('elementDetails')?.get('pipeline')?.get('pipelineId')?.value;
        let selectedPipeline: PipelineModel | undefined = { operators: [] as PipelineOperatorModel[] } as PipelineModel;
        if (pipelineId !== null) {
            selectedPipeline = this.dataTableHelperService.getPipelines().find((pipe) => pipe.id === pipelineId);
            if (selectedPipeline === undefined) {
                selectedPipeline = { operators: [] as PipelineOperatorModel[] } as PipelineModel;
            }
        }

        let operatorId = element.get('elementDetails')?.get('pipeline')?.get('operatorId')?.value;
        if (operatorId !== null && selectedPipeline.operators.findIndex((o) => o.id === operatorId) === -1) {
            operatorId = null;
            element.get('elementDetails')?.get('pipeline')?.patchValue({ operatorId });
        }
        if (operatorId === null && selectedPipeline.operators.length === 1) {
            element.get('elementDetails')?.get('pipeline')?.patchValue({ operatorId: selectedPipeline.operators[0].id });
        }

        return selectedPipeline.operators;
    }

    getOperatorValues(element: AbstractControl): ExportValueBaseModel[] {
        if (!this.ready) {
            return [];
        }
        const values: ExportValueBaseModel[] = [];
        const operatorId = this.getSelectedOperator(element)?.operatorId;
        if (operatorId !== undefined && operatorId !== null) {
            if (this.operatorExportValueCache.has(operatorId)) {
                return this.operatorExportValueCache.get(operatorId) || [];
            }
            const ioModels = this.dataTableHelperService.getOperator(operatorId)?.outputs || [];
            ioModels.forEach((ioModel) =>
                values.push({
                    Name: ioModel.name,
                    Path: 'analytics.' + ioModel.name,
                    Type: ioModel.type,
                }),
            );
            if (values.length > 0) {
                this.operatorExportValueCache.set(operatorId, values);
            }
        }

        let exportValuePath = element.get('exportValuePath')?.value;
        if (exportValuePath !== null && values.findIndex((v) => v.Path === exportValuePath) === -1) {
            exportValuePath = null;
            element.patchValue({ exportValuePath });
        }
        if (exportValuePath === null && values.length === 1) {
            element.patchValue({ exportValuePath: values[0].Path });
        }
        return values;
    }

    getElement(index: number): ElementGroup {
        return this.getElements().at(index);
    }

    copyTab(index: number) {
        this.addNewMeasurement();
        const newIndex = this.getElements().length - 1;
        this.getElement(newIndex).patchValue(this.getElement(index).value);
        this.getElement(newIndex).patchValue({
            id: uuid(),
            exportValuePath: this.getElement(index).get('exportValuePath')?.value,
            warning: this.getElement(index).get('warning')?.value,
        });
        this.step = newIndex;
    }

    runChangeDetection() {
        this.cdref.detectChanges();
    }

    getOperatorViewValue(operator: PipelineOperatorModel): string {
        return operator.name + ' (' + operator.id + ')';
    }

    private getSelectedService(element: AbstractControl): DeviceTypeServiceModel | undefined {
        const serviceId = element.get('elementDetails')?.get('device')?.get('serviceId')?.value;
        if (serviceId === null) {
            return undefined;
        }
        return this.getServices(element).find((service) => service.id === serviceId);
    }

    private getSelectedPipeline(element: AbstractControl): PipelineModel | undefined {
        const pipelineId = element.get('elementDetails')?.get('pipeline')?.get('pipelineId')?.value;
        if (pipelineId === null) {
            return undefined;
        }
        return this.dataTableHelperService.getPipelines().find((pipe) => pipe.id === pipelineId);
    }

    private getSelectedOperator(element: AbstractControl): PipelineOperatorModel | undefined {
        const operatorId = element.get('elementDetails')?.get('pipeline')?.get('operatorId')?.value;
        if (operatorId === null) {
            return undefined;
        }
        return this.getOperators(element).find((operator) => operator.id === operatorId);
    }

    private getSelectedExport(element: AbstractControl): ExportModel | undefined {
        const exportId = element.get('exportId')?.value;
        if (exportId == null) {
            return undefined;
        }
        return this.getExports(element).find((ex) => ex.ID === exportId);
    }

    private onOperatorSelected(element: AbstractControl) {
        const operatorId = this.getSelectedOperator(element)?.operatorId;
        if (operatorId !== undefined) {
            this.dataTableHelperService.preloadOperator(operatorId).subscribe();
        }
    }

    private onExportValueSelected(element: AbstractControl) {
        const path = element.get('exportValuePath')?.value;
        if (path === null || path === undefined) {
            return;
        }
        const type = element.get('elementDetails')?.get('elementType')?.value;
        if (type === null || type === undefined) {
            return;
        }
        let values: ExportValueBaseModel[] = [];
        switch (type) {
            case this.elementTypes.PIPELINE:
                values = this.getOperatorValues(element);
                break;
            case this.elementTypes.DEVICE:
                values = this.getServiceValues(element);
                break;
            case this.elementTypes.IMPORT:
                values = this.dataTableHelperService.getImportTypeValues(element.get('elementDetails.import.typeId')?.value);
                break;
            case this.elementTypes.DEVICE_GROUP:
                // NOP
                break;
            default:
                throw new Error('DataTableEditDialogComponent:onExportValueSelected:Unknown type');
        }

        const value = values.find((val) => val.Path === path);
        if (value === undefined) {
            return;
        }
        element.patchValue({ valueType: value.Type, exportValueName: value.Name });
    }

    private setConvertRule(convertRule: DeviceStatusConfigConvertRuleModel): ConvertRuleGroup {
        return this.fb.group({
            status: [convertRule.status],
            icon: [convertRule.icon],
            color: [convertRule.color],
        });
    }

    private enableDisableElementDetailsFields(element: AbstractControl, elementType: DataTableElementTypesEnum) {
        switch (elementType) {
            case this.elementTypes.PIPELINE:
                element.get('elementDetails')?.get('device')?.disable();
                element.get('elementDetails')?.get('pipeline')?.enable();
                element.get('elementDetails')?.get('import')?.disable();
                element.get('elementDetails')?.get('deviceGroup')?.disable();
                element.get('exportId')?.enable();
                element.get('exportValueName')?.enable();
                element.get('exportValuePath')?.enable();
                break;
            case this.elementTypes.DEVICE:
                element.get('elementDetails')?.get('pipeline')?.disable();
                element.get('elementDetails')?.get('device')?.enable();
                element.get('elementDetails')?.get('import')?.disable();
                element.get('exportId')?.disable();
                element.get('exportValueName')?.enable();
                element.get('exportValuePath')?.enable();
                element.get('elementDetails')?.get('deviceGroup')?.disable();
                break;
            case this.elementTypes.IMPORT:
                element.get('elementDetails')?.get('pipeline')?.disable();
                element.get('elementDetails')?.get('device')?.disable();
                element.get('elementDetails')?.get('import')?.enable();
                element.get('elementDetails')?.get('deviceGroup')?.disable();
                element.get('exportId')?.enable();
                element.get('exportValueName')?.enable();
                element.get('exportValuePath')?.enable();
                break;
            case this.elementTypes.DEVICE_GROUP:
                element.get('elementDetails')?.get('pipeline')?.disable();
                element.get('elementDetails')?.get('device')?.disable();
                element.get('elementDetails')?.get('import')?.disable();
                element.get('elementDetails')?.get('deviceGroup')?.enable();
                element.patchValue({ exportId: 'null', exportValueName: 'null', exportValuePath: 'null' });
                element.get('exportId')?.disable();
                element.get('exportValueName')?.disable();
                element.get('exportValuePath')?.disable();
                if ((this.formGroup.get('valuesPerElement')?.value || 0) > 1) {
                    element.get('elementDetails.deviceGroup.deviceGroupAggregation')?.disable();
                }
                break;
        }
    }

    private onServiceSelected(element: AbstractControl) {
        const service = this.getSelectedService(element);
        if (service === undefined) {
            return;
        }
        let requestDevice = false;
        if (
            service.interaction === null ||
            service.interaction === undefined ||
            service.interaction === DeviceTypeInteractionEnum.Request
        ) {
            requestDevice = true;
        }
        element.get('elementDetails')?.get('device')?.patchValue({ requestDevice });
    }

    private ensureCorrectExportCreatedByWidget() {
        const elements = this.formGroup.controls.elements.controls;
        elements.forEach((element) => {
            const id = element.get('id')?.value;
            if (id === undefined) {
                console.error('DataTableEditDialogComponent: id undefined', element.value);
                return;
            }
            const exportId = element.get('exportId')?.value;
            if (exportId === undefined) {
                console.error('DataTableEditDialogComponent: exportId undefined', element.value);
                return;
            }
            const existingElement = this.widget.properties.dataTable?.elements.find((e) => e.id === id);

            if (existingElement !== undefined && existingElement.exportCreatedByWidget && existingElement.exportId === exportId
                && (element.value.elementDetails?.device?.deviceId || '').length === 0) {
                element.patchValue({ exportCreatedByWidget: true });
            }
            element.patchValue({
                exportDbId: element.get('exportCreatedByWidget')?.value === true ? environment.exportDatabaseIdInternalInfluxDb : undefined
            });
        });
    }

    private elementLabel(element: AbstractControl): string {
        return element.get('name')?.value || 'a measurement without a name';
    }

    private createExports(): Observable<any>[] {
        const elements = this.formGroup.controls.elements.controls;
        const observables: Observable<any>[] = [of(null)];
        elements.forEach((element) => {
            if (element.get('exportCreatedByWidget')?.value !== true) {
                return;
            }
            element.get('exportId')?.enable(); // if field is disabled, value will be omitted
            let preparedExport: ExportModel = {} as ExportModel;
            switch (element.get('elementDetails')?.get('elementType')?.value) {
                case this.elementTypes.DEVICE:
                    const deviceId = element.get('elementDetails')?.get('device')?.get('deviceId')?.value;
                    const selectedDevice = this.getSelectables(element).find((d) => d.device.id === deviceId)?.device;
                    const selectedService = this.getSelectedService(element);
                    if (selectedDevice === undefined || selectedService === undefined) {
                        return;
                    }
                    const exports = this.exportService.prepareDeviceServiceExport(selectedDevice, selectedService);
                    if (exports.length !== 1) {
                        console.error('DataTableEditDialogComponent: No support for devices with multiple outputs!');
                        return;
                    }
                    preparedExport = exports[0];
                    break;
                case this.elementTypes.PIPELINE:
                    preparedExport = this.preparePipelineOperatorExport(element);
                    break;
                case this.elementTypes.IMPORT:
                    preparedExport = this.prepareImportExport(element);
                    break;
            }
            preparedExport.Name = 'Widget: ' + this.formGroup.get('name')?.value;
            preparedExport.Description = 'generated Export';
            preparedExport.ExportDatabaseID = environment.exportDatabaseIdInternalTimescaleDb;

            // the column is named by the export that is created now, which may differ from the name stored with the widget
            const value = preparedExport.Values?.find((v) => v.Path === element.get('exportValuePath')?.value);
            observables.push(
                this.exportService.startPipeline(preparedExport).pipe(
                    map((model) => {
                        if (model === null) {
                            return new SaveStepFailure('export', this.elementLabel(element));
                        }
                        this.unsaved.record({ kind: 'export', id: model.ID || '', label: this.elementLabel(element) });
                        element.patchValue(value === undefined ? { exportId: model.ID } : { exportId: model.ID, exportValueName: value.Name });
                        return null;
                    }),
                ),
            );
        });
        return observables;
    }

    private preparePipelineOperatorExport(element: AbstractControl): ExportModel {
        return buildPipelineOperatorExport(
            this.getSelectedPipeline(element),
            this.getSelectedOperator(element),
            element.get('exportValueName')?.value,
            element.get('exportValuePath')?.value,
            element.get('valueType')?.value,
        );
    }

    private getSelectedFunction(element: AbstractControl): DeviceTypeFunctionModel | undefined {
        const functionId = element.get('elementDetails')?.get('device')?.get('functionId')?.value;
        return this.getFunctions(element).find((f) => f.id === functionId);
    }

    private createDeploymentsAndSchedules(): Observable<any>[] {
        const elements = this.formGroup.controls.elements.controls;
        const observables: Observable<any>[] = [of(null)];
        elements.forEach((element, index) => {
            const device = element.get('elementDetails')?.get('device');
            const refreshTime = this.formGroup.get('refreshTime')?.value;
            const needsDeployment =
                device?.get('requestDevice')?.value === true &&
                this.getSelectedFunction(element) !== undefined &&
                refreshTime !== undefined &&
                refreshTime !== null &&
                refreshTime !== 0;
            if (!needsDeployment) {
                // no longer generated, so the saved widget must not keep pointing at the old ones
                const deviceGroup = element.controls.elementDetails.controls.device;
                if (deviceGroup.controls.deploymentId.value) {
                    deviceGroup.patchValue({ deploymentId: '' });
                }
                if (deviceGroup.controls.scheduleId.value) {
                    deviceGroup.patchValue({ scheduleId: '' });
                }
            }
            if (needsDeployment) {
                const selectedFunction = this.getSelectedFunction(element) as DeviceTypeFunctionModel;

                const aspectId = element.get('elementDetails')?.get('device')?.get('aspectId')?.value;
                const serviceId = element.get('elementDetails')?.get('device')?.get('serviceId')?.value as string;
                const deviceId = element.get('elementDetails')?.get('device')?.get('deviceId')?.value as string;

                const xml = generatedDeploymentXml(selectedFunction, aspectId);
                const svg = GENERATED_DEPLOYMENT_SVG;
                const label = this.elementLabel(element);
                const deploymentFailure = new SaveStepFailure('process deployment', label);
                observables.push(
                    // called when the save step runs, not when the steps are built, as the post after the prepare call was
                    defer(() =>
                        this.automationEngineService.createDeployment({
                            name: this.formGroup.get('name')?.value || 'generatedByProcessStatusWidget',
                            xml,
                            svg,
                            source: 'generated',
                            selections: { [GENERATED_TASK_ID]: { device_id: deviceId, service_id: serviceId } },
                        }),
                    )
                        .pipe(
                            flatMap((deployment): Observable<EngineSchedule | SaveStepFailure | null> => {
                                if (deployment === null || isFailedDeployment(deployment)) {
                                    return of(deploymentFailure);
                                }
                                this.unsaved.record({ kind: 'process deployment', id: deployment.id, label });
                                element.controls.elementDetails.controls.device.patchValue({ deploymentId: deployment.id });
                                // spread process starts
                                const cron = generatedScheduleCron(refreshTime, elements.length, index);
                                return this.automationEngineService.createSchedule({
                                    created_by: this.widgetId,
                                    deployment_id: deployment.id,
                                    cron,
                                });
                            }),
                        )
                        .pipe(
                            map((schedule) => {
                                if (schedule instanceof SaveStepFailure) {
                                    return schedule;
                                }
                                if (schedule === null || !schedule.id) {
                                    return new SaveStepFailure('schedule', label);
                                }
                                this.unsaved.record({ kind: 'schedule', id: schedule.id, label });
                                element.controls.elementDetails.controls.device.patchValue({ scheduleId: schedule.id });
                                return null;
                            }),
                        ),
                );
            }
        });
        return observables;
    }

    private setReady() {
        this.ready = this.numReady === this.numReadyNeeded;
    }

    getTags(tab: AbstractControl): { group: string; value: string; parent: string }[] {
        const expId = tab.get('exportId')?.value;
        if (expId === undefined) {
            return [];
        }
        const res: { group: string; value: string; parent: string }[] = [];
        this.dataTableHelperService.getExportTags(expId)?.forEach((v, k) => {
            v.forEach(v2 => {
                const v3 = v2 as { group: string; value: string; parent: string };
                v3.group = k;
                res.push(v3);
            });
        });

        return res;
    }

    getTagOptionDisabledFunction(tab: AbstractControl): (option: { value: string; parent: string }) => boolean {
        return (option: { value: string; parent: string }) => {
            const selection = tab.get('exportTagSelection')?.value as string[];
            if (selection === null || selection === undefined || Object.keys(selection).length === 0) {
                return false;
            }
            const existing = selection.find((s) => s.startsWith(option.parent) && this.getTagValue(option) !== s);
            return existing !== undefined;
        };
    }

    getTagValue(a: { value: string; parent: string }): string {
        return a.parent + '!' + a.value;
    }

    private prepareImportExport(element: AbstractControl): ExportModel {
        const type = this.dataTableHelperService.getFullImportType(element.get('elementDetails.import.typeId')?.value);
        const values = this.dataTableHelperService.getImportTypeValues(element.get('elementDetails.import.typeId')?.value);
        const instance = this.dataTableHelperService
            .getImportInstancesOfType(element.get('elementDetails.import.typeId')?.value)
            .find((i) => i.id === element.get('elementDetails.import.instanceId')?.value);
        return buildImportExport(type, values, instance);
    }

    compareCriteria(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.interaction === b.interaction && a.function_id === b.function_id && a.aspect_id === b.aspect_id && a.device_class_id === b.device_class_id;
    }

    getCriteria(element: AbstractControl): DeviceGroupCriteriaModel[] {
        const id = element.get('elementDetails')?.get('deviceGroup')?.get('deviceGroupId')?.value;
        return (id ? this.deviceGroupsById.get(id)?.criteria : undefined) || [];
    }

    getConcept(element: AbstractControl): ConceptsCharacteristicsModel | undefined {
        const functionId = element.get('elementDetails')?.get('deviceGroup')?.get('deviceGroupCriteria')?.value?.function_id;
        const f = this.functions.find(f2 => f2.id === functionId);
        if (f === undefined) {
            return undefined;
        }
        return this.concepts.get(f.concept_id) || undefined;
    }

    /** Keeps the single-aspect, de-duplicated criteria the picker offers, and remembers the groups by id. */
    private prepareDeviceGroups(groups: DeviceGroupModel[]): DeviceGroupModel[] {
        groups.forEach(dg => {
            const criteria: DeviceGroupCriteriaModel[] = [];
            dg.criteria?.forEach(c => {
                // this picker offers single-aspect choices only; the backend also generates one
                // criterion per single aspect (with ancestors), so no aspect is lost by dropping these
                if (criteriaAspectIds(c).length > 1) {
                    return;
                }
                if (criteria.findIndex(c2 => c.aspect_id === c2.aspect_id && c.function_id === c2.function_id && c.device_class_id === c2.device_class_id) === -1) {
                    // filters interaction, irrelevant for widget
                    c.interaction = '';
                    criteria.push(c);
                }
            });
            dg.criteria = criteria;
            this.deviceGroupsById.set(dg.id, dg);
        });
        return groups;
    }

    /**
     * Loads the aspects, functions and device classes of these groups' criteria and adds them to the
     * lists the table reads. The lists grow: several elements may each select a group.
     */
    private loadCriteriaMetadata(groups: DeviceGroupModel[]): Observable<unknown> {
        const ascpectIds: Map<string, null> = new Map();
        const functionIds: Map<string, null> = new Map();
        const deviceClassids: Map<string, null> = new Map();
        groups.forEach(dg => {
            dg.criteria?.forEach(c => {
                criteriaAspectIds(c).forEach(id => ascpectIds.set(id, null));
                functionIds.set(c.function_id, null);
                deviceClassids.set(c.device_class_id, null);
            });
        });
        return forkJoin([
            this.deviceGroupsService.getAspectListByIds(Array.from(ascpectIds.keys())).pipe(map(aspects => this.aspects = this.mergeById(this.aspects, aspects))),
            this.deviceGroupsService.getFunctionListByIds(Array.from(functionIds.keys())).pipe(map(functions => this.functions = this.mergeById(this.functions, functions))),
            this.deviceGroupsService.getDeviceClassListByIds(Array.from(deviceClassids.keys())).pipe(map(deviceClasses => this.deviceClasses = this.mergeById(this.deviceClasses, deviceClasses))),
        ]);
    }

    private mergeById<T extends { id: string }>(current: T[], loaded: T[]): T[] {
        const loadedIds = new Set(loaded.map(item => item.id));
        return [...current.filter(item => !loadedIds.has(item.id)), ...loaded];
    }

    describeCriteria(): (criteria: DeviceGroupCriteriaModel) => string {
        return criteria => (this.functions.find(f => f.id === criteria.function_id)?.display_name || criteria.function_id) + ' ' + (criteria.device_class_id !== '' ? this.deviceClasses.find(dc => dc.id === criteria.device_class_id)?.name || '' : '') + ' ' + (criteria.aspect_id !== '' ? this.aspects.find(a => a.id === criteria.aspect_id)?.name || '' : '');
    }


    getDisplayUnit(c: DeviceTypeCharacteristicsModel): string {
        return c.display_unit || c.name;
    }

    getRootAspect(): GroupValueFn {
        return (_, children): any => {
            children = children as DeviceTypeAspectNodeModelWithRootName[];
            const id = children[0].root_id;
            if (id !== undefined) {
                return { id };
            }
            return null;
        };
    }

    compareAspectsWith: CompareWithFn = (a: DeviceTypeAspectNodeModelWithRootName | string, b: DeviceTypeAspectNodeModelWithRootName | string) => {
        const aIsStr = typeof a === 'string' || a instanceof String;
        const bIsStr = typeof b === 'string' || b instanceof String;

        if (aIsStr && bIsStr) {
            return a === b;
        }
        if (!aIsStr && !bIsStr) {
            return a.id === b.id;
        }
        if (aIsStr) {
            return a === (b as DeviceTypeAspectNodeModelWithRootName).id;
        }
        return a.id === b;
    };
}
