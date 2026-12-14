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

import { Component, OnInit, ChangeDetectionStrategy, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, FormBuilder, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { WidgetModel } from '../../../modules/dashboard/shared/dashboard-widget.model';
import { ChartsExportMeasurementModel } from '../../charts/export/shared/charts-export-properties.model';
import { DeploymentsService } from '../../../modules/processes/deployments/shared/deployments.service';
import { ExportModel, ExportValueModel } from '../../../modules/exports/shared/export.model';
import { DashboardService } from '../../../modules/dashboard/shared/dashboard.service';
import { saveWidgetEdits } from '../../../modules/dashboard/shared/save-widget-edits';
import { ExportService } from '../../../modules/exports/shared/export.service';
import { DashboardResponseMessageModel } from '../../../modules/dashboard/shared/dashboard-response-message.model';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { DeviceInstanceModel } from '../../../modules/devices/device-instances/shared/device-instances.model';
import { criteriaAspectIds, DeviceTypeAspectModel, DeviceTypeCharacteristicsModel, DeviceTypeDeviceClassModel, DeviceTypeFunctionModel, DeviceTypeServiceModel } from '../../../modules/metadata/device-types-overview/shared/device-type.model';
import { DeviceTypeService } from '../../../modules/metadata/device-types-overview/shared/device-type.service';
import { DeviceInstancesService } from '../../../modules/devices/device-instances/shared/device-instances.service';
import { ChartsExportRequestPayloadGroupModel } from '../../charts/export/shared/charts-export-request-payload.model';
import { concatMap, forkJoin, map, mergeMap, Observable, of } from 'rxjs';
import { DeviceGroupsService } from 'src/app/modules/devices/device-groups/shared/device-groups.service';
import { DeviceGroupCriteriaModel, DeviceGroupModel } from 'src/app/modules/devices/device-groups/shared/device-groups.model';
import { ConceptsCharacteristicsModel } from 'src/app/modules/metadata/concepts/shared/concepts-characteristics.model';
import { ConceptsService } from 'src/app/modules/metadata/concepts/shared/concepts.service';
import { SingleValueAggregations, SingleValuePropertiesModel, ValueHighlightConfig } from '../shared/single-value.model';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../core/directives/close-mtx-select-on-scroll.directive';
import { PagedSelectDirective } from '../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../core/components/paged-select/paged-select-source';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../core/directives/matError.directive';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MtxSelect, MtxOption } from '@ng-matero/extensions/select';
import { MatCheckbox } from '@angular/material/checkbox';
import { ThresholdComponent } from './threshold/threshold.component';
import { MatButton } from '@angular/material/button';
import { FormSectionComponent } from '../../../core/components/form-section/form-section.component';

/** The form uses '' or {} for "nothing selected" next to the model. */
type Picked<T> = T | string | Record<string, never> | null | undefined;

type SingleValueForm = FormGroup<{
    vAxis: FormControl<Picked<ExportValueModel>>;
    vAxisLabel: FormControl<string | null | undefined>;
    name: FormControl<string | null>;
    type: FormControl<string | null | undefined>;
    format: FormControl<string | null | undefined>;
    threshold: FormControl<number | null | undefined>;
    math: FormControl<string | null | undefined>;
    measurement: FormControl<Picked<ChartsExportMeasurementModel>>;
    group: FormGroup<{
        time: FormControl<string | null | undefined>;
        type: FormControl<string | null | undefined>;
    }>;
    sourceType: FormControl<string | null | undefined>;
    device: FormControl<Picked<DeviceInstanceModel>>;
    service: FormControl<Picked<DeviceTypeServiceModel>>;
    deviceGroupId: FormControl<string | null | undefined>;
    deviceGroupCriteria: FormControl<Picked<DeviceGroupCriteriaModel>>;
    deviceGroupAggregation: FormControl<SingleValueAggregations | null | undefined>;
    targetCharacteristic: FormControl<string | null | undefined>;
    timestampConfig: FormGroup<{
        showTimestamp: FormControl<boolean | null>;
        highlightTimestamp: FormControl<boolean | null>;
        warningTimeLevel: FormControl<string | null>;
        warningAge: FormControl<number | null>;
        problemTimeLevel: FormControl<string | null>;
        problemAge: FormControl<number | null>;
    }>;
    valueHighlightConfig: FormGroup<{
        highlight: FormControl<boolean | null>;
        thresholds: FormControl<ValueHighlightConfig[] | null>;
    }>;
}>;

/** The form defaults a widget without these properties keeps. */
const DEFAULT_FONT_SIZE = 128;
const DEFAULT_AGGREGATION = SingleValueAggregations.Latest;

/** The export as the single value form holds it. */
function toExportMeasurement(exportModel: ExportModel): ChartsExportMeasurementModel {
    return { id: exportModel.ID as string, name: exportModel.Name as string, values: exportModel.Values, exportDatabaseId: exportModel.ExportDatabaseID };
}

@Component({
    templateUrl: './single-value-edit-dialog.component.html',
    styleUrls: ['./single-value-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatDialogTitle, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, PagedSelectDirective, FormsModule, ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MatRadioGroup, MatRadioButton, MatProgressSpinner, MtxSelect, MtxOption, MatCheckbox, ThresholdComponent, MatDialogActions, MatButton, FormSectionComponent]
})
export class SingleValueEditDialogComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<SingleValueEditDialogComponent>>(MatDialogRef);
    private deploymentsService = inject(DeploymentsService);
    private dashboardService = inject(DashboardService);
    private exportService = inject(ExportService);
    private fb = inject(FormBuilder);
    private deviceTypeService = inject(DeviceTypeService);
    private deviceInstancesService = inject(DeviceInstancesService);
    private deviceGroupsService = inject(DeviceGroupsService);
    private conceptsService = inject(ConceptsService);
    private destroyRef = inject(DestroyRef);

    formIsReady = false;
    dataSourceFieldsReady = true;
    /** Whether the user has any export, device or device group: the select of each source type and its empty-state text depend on it. */
    hasExports = false;
    hasDevices = false;
    hasDeviceGroups = false;
    exportSource: PagedSelectConfig<ChartsExportMeasurementModel> = {
        page: (search, limit, offset) =>
            this.exportService.getAvailableExportsPage(search, limit, offset).pipe(
                map((page) => ({ items: page.items.map(toExportMeasurement), received: page.received }))),
        idOf: (exportMeasurement) => exportMeasurement.id,
    };
    deviceSource: PagedSelectConfig<DeviceInstanceModel> = {
        page: (search, limit, offset) =>
            this.deviceInstancesService.getDeviceInstances({ limit, offset, searchText: search }).pipe(
                map((resp) => ({ items: resp.result, total: resp.total })),
            ),
        idOf: (device) => device.id,
    };
    /** Device groups the select has shown or resolved, by id. getCriteria reads the selected one. */
    private deviceGroupsById = new Map<string, DeviceGroupModel>();
    deviceGroupSource: PagedSelectConfig<DeviceGroupModel> = {
        page: (search, limit, offset) =>
            this.deviceGroupsService.getDeviceGroups(search, limit, offset, 'name', 'asc', true).pipe(
                map((resp) => ({ items: this.rememberDeviceGroups(resp.result), total: resp.total })),
            ),
        byIds: (ids) =>
            this.deviceGroupsService.getDeviceGroupListByIds(ids, true).pipe(
                mergeMap((groups) => this.loadCriteriaMetadata(this.rememberDeviceGroups(groups)).pipe(map(() => groups))),
            ),
        idOf: (group) => group.id,
    };
    dashboardId: string;
    widgetId: string;
    widget: WidgetModel = {} as WidgetModel;
    vAxisValues: ExportValueModel[] = [];
    disableSave = false;
    dataSourceSelectionReady = false;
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
    aggregations = Object.values(SingleValueAggregations);

    services: DeviceTypeServiceModel[] = [];
    paths: { Name: string }[] = [];
    aspects: DeviceTypeAspectModel[] = [];
    functions: DeviceTypeFunctionModel[] = [];
    deviceClasses: DeviceTypeDeviceClassModel[] = [];
    concept?: ConceptsCharacteristicsModel | null;

    // Replaced by initForm() in ngOnInit before anything reads it.
    form = new FormGroup({}) as unknown as SingleValueForm;

    userHasUpdateNameAuthorization = false;
    userHasUpdatePropertiesAuthorization = false;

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
    }

    ngOnInit() {
        this.initForm();
        this.getWidgetData().pipe(
            concatMap((_: any) => this.loadDataSourceOptions(this.widget.properties.sourceType || 'export')),
            concatMap(() => this.setAllOptions()),
            map(() => {
                this.listenForFormChanges();
            })
        ).subscribe({
            next: (_) => {},
            error: (err) => {
                console.log(err);
            }
        });
    }

    initForm() {
        this.form = this.fb.group({
            vAxis: this.fb.control<Picked<ExportValueModel>>({}),
            vAxisLabel: this.fb.control<string | null | undefined>(''),
            name: ['', Validators.required],
            type: this.fb.control<string | null | undefined>(''),
            format: this.fb.control<string | null | undefined>(''),
            threshold: this.fb.control<number | null | undefined>(DEFAULT_FONT_SIZE),
            math: this.fb.control<string | null | undefined>(''),
            measurement: this.fb.control<Picked<ChartsExportMeasurementModel>>(''),
            group: this.fb.group({
                time: this.fb.control<string | null | undefined>(''),
                type: this.fb.control<string | null | undefined>(''),
            }),
            sourceType: this.fb.control<string | null | undefined>(''),
            device: this.fb.control<Picked<DeviceInstanceModel>>({}),
            service: this.fb.control<Picked<DeviceTypeServiceModel>>({}),
            deviceGroupId: this.fb.control<string | null | undefined>(''),
            deviceGroupCriteria: this.fb.control<Picked<DeviceGroupCriteriaModel>>({}),
            deviceGroupAggregation: this.fb.control<SingleValueAggregations | null | undefined>(DEFAULT_AGGREGATION),
            targetCharacteristic: this.fb.control<string | null | undefined>(''),
            timestampConfig: this.fb.group({
                showTimestamp: new FormControl<boolean>(false),
                highlightTimestamp: new FormControl<boolean>(false),
                warningTimeLevel: new FormControl<string>('d'),
                warningAge: new FormControl<number>(1),
                problemTimeLevel: new FormControl<string>('d'),
                problemAge: new FormControl<number>(7),
            }),
            valueHighlightConfig: this.fb.group({
                highlight: new FormControl<boolean>(false),
                thresholds: new FormControl<ValueHighlightConfig[] | null>([])
            })
        });
    }

    loadDataSourceOptions(sourceType: string) {
        this.dataSourceSelectionReady = false;
        let obs: Observable<any> = of();
        if(sourceType === 'export') {
            obs = this.initExports();
        } else if(sourceType === 'device') {
            obs = this.initDevices();
        } else if(sourceType === 'deviceGroup') {
            obs = this.initDeviceGroups();
        }

        return obs.pipe(
            map(() => this.dataSourceSelectionReady = true)
        );
    }

    listenForDeviceSelectionChange() {
        this.form.get('device')?.valueChanges.pipe(
            concatMap((deviceValue) => {
                const device = deviceValue as DeviceInstanceModel;
                this.dataSourceFieldsReady = false;
                this.paths = [];
                this.services = [];
                this.form.get('service')?.patchValue('');
                this.form.get('vAxis')?.patchValue('');

                if (device === undefined || device == null) {
                    return of(null);
                }
                return this.loadDeviceServices(device);
            }),
            map((_) => {
                this.dataSourceFieldsReady = true;
            }),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe();
    }

    loadDeviceServices(device: DeviceInstanceModel) {
        return this.deviceTypeService.getDeviceType(device.device_type_id).pipe(
            map((dt) => {
                this.services = dt?.services.filter(service => service.outputs.length === 1) || [];
            })
        );
    }

    listenForServiceSelectionChange() {
        this.form.get('service')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((serviceValue) => {
            const service = serviceValue as DeviceTypeServiceModel;
            this.paths = [];
            this.form.get('vAxis')?.patchValue('');
            // a device change clears this field with '', which is neither null nor a service
            if (!service) {
                return;
            }
            this.loadDeviceServiceValues(service);
        });
    }

    loadDeviceServiceValues(service: DeviceTypeServiceModel) {
        this.paths = this.deviceTypeService.getValuePaths(service.outputs[0].content_variable).map(x => ({ Name: x }));
    }

    listenForDeviceGroupCriteriaSelectionChange() {
        this.form.get('deviceGroupCriteria')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(criteriaValue => {
            const criteria = criteriaValue as DeviceGroupCriteriaModel;
            this.dataSourceFieldsReady = false;
            const conceptId = this.functions.find(f => f.id === criteria.function_id)?.concept_id;
            if (conceptId !== undefined) {
                this.loadAndSetConcept(conceptId).subscribe(() => {
                    this.dataSourceFieldsReady = true;
                });
            }
        });
    }

    loadAndSetConcept(conceptID: string) {
        return this.conceptsService.getConceptWithCharacteristics(conceptID).pipe(
            map((c) => {
                this.concept = c;
            })
        );
    }

    listenForExportSelection() {
        this.form.get('measurement')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(exp => {
            this.vAxisValues = (exp as ChartsExportMeasurementModel | null | undefined)?.values as ExportValueModel[];
        });
    }

    listenForDeviceGroupSelectionChange() {
        this.form.get('deviceGroupId')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(id => {
            this.form.get('vAxisLabel')?.patchValue('');
            // a group picked from the page is already known; a stored one loads its metadata when byIds resolves it
            const group = id ? this.deviceGroupsById.get(id) : undefined;
            if (group) {
                this.loadCriteriaMetadata([group]).subscribe();
            }
        });
    }

    listenForDataSourceTypeChange() {
        this.form.get('sourceType')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sourceType => {
            this.clearDataSource(sourceType as string);
            this.loadDataSourceOptions(sourceType as string).subscribe();
        });
    }

    /**
     * Starts the data source over when the source type changes. Fields of the previous source would otherwise be
     * saved with the widget and end up in its query: the timescale-wrapper rejects a device next to a device group,
     * and a column name next to group criteria, with 400 (SNRGY-3331).
     * Without events, so the listeners of the single fields neither reload options nor read the emptied values.
     */
    private clearDataSource(sourceType: string) {
        this.form.patchValue({
            measurement: null,
            vAxis: null,
            vAxisLabel: null,
            device: null,
            service: null,
            deviceGroupId: null,
            deviceGroupCriteria: null,
            targetCharacteristic: null,
            // as on load: only a device group carries an aggregation, and it starts at the default
            deviceGroupAggregation: sourceType === 'deviceGroup' ? DEFAULT_AGGREGATION : null,
        }, { emitEvent: false });
        this.vAxisValues = [];
        this.services = [];
        this.paths = [];
        this.concept = null;
    }

    listenForFormChanges() {
        this.listenForDataSourceTypeChange();

        this.form.get('type')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(v => {
            if (v === 'String') {
                this.form.patchValue({ format: '' });
                this.form.get('format')?.disable();
            } else {
                this.form.get('format')?.enable();
            }
        });

        this.listenForExportSelection();
        this.listenForDeviceSelectionChange();
        this.listenForServiceSelectionChange();
        this.listenForDeviceGroupCriteriaSelectionChange();
        this.listenForDeviceGroupSelectionChange();

        this.form.get('vAxisLabel')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(unit => {
            this.form.patchValue({targetCharacteristic: this.concept?.characteristics.find(c => this.getDisplay(c) === unit)?.id});
        });
    }

    getWidgetData() {
        return this.dashboardService.getWidget(this.dashboardId, this.widgetId).pipe(
            map((widget: WidgetModel) => {
                this.widget = widget;
                const sourceType = this.widget.properties.sourceType || 'export';
                this.form.patchValue({
                    vAxis: widget.properties.vAxis,
                    vAxisLabel: widget.properties.vAxisLabel,
                    name: widget.name,
                    type: widget.properties.type,
                    format: widget.properties.format,
                    // a widget without these keeps the form default instead of being patched with undefined
                    threshold: widget.properties.threshold ?? DEFAULT_FONT_SIZE,
                    math: widget.properties.math,
                    sourceType,
                    measurement: this.widget.properties.measurement,
                    device: this.widget.properties.device,
                    service: this.widget.properties.service,
                    deviceGroupId: this.widget.properties.deviceGroupId,
                    deviceGroupCriteria: this.widget.properties.deviceGroupCriteria,
                    deviceGroupAggregation: sourceType === 'deviceGroup'
                        ? this.widget.properties.deviceGroupAggregation ?? DEFAULT_AGGREGATION
                        : this.widget.properties.deviceGroupAggregation,
                    targetCharacteristic: this.widget.properties.targetCharacteristic,
                });

                if (this.widget.properties.timestampConfig !== undefined) {
                    this.form.controls.timestampConfig.patchValue({
                        showTimestamp: this.widget.properties.timestampConfig.showTimestamp,
                        highlightTimestamp: this.widget.properties.timestampConfig.highlightTimestamp,
                        warningTimeLevel: this.widget.properties.timestampConfig.warningTimeLevel,
                        warningAge: this.widget.properties.timestampConfig.warningAge,
                        problemTimeLevel: this.widget.properties.timestampConfig.problemTimeLevel,
                        problemAge: this.widget.properties.timestampConfig.problemAge,
                    });
                }

                this.form.get('group')?.patchValue({
                    time: widget.properties.group?.time,
                    type: widget.properties.group?.type,
                });

                if (widget.properties.valueHighlightConfig !== undefined) {
                    this.form.controls.valueHighlightConfig.patchValue(widget.properties.valueHighlightConfig);
                }

                return true;
            }),
            map((_) => {
                this.formIsReady = true;
            }));
    }

    setAllOptions() {
        // when selections were made, the matching options must be loaded so that the select works
        this.setExportValueOptions(this.widget.properties.measurement);

        const selectedService = this.widget.properties.service;
        if(selectedService != null) {
            this.loadDeviceServiceValues(selectedService);
        }

        const obs: Observable<any>[] = [
            this.setDeviceServiceOptions(this.widget.properties.device),
            this.setDeviceGroupUnitOptions(this.widget.properties.deviceGroupCriteria),
        ];
        return forkJoin(obs);
    }

    setExportValueOptions(dataExport?: ChartsExportMeasurementModel) {
        // set export field options
        this.vAxisValues = dataExport?.values || [];
    }

    setDeviceServiceOptions(device?: DeviceInstanceModel) {
        // load and set device service options
        if(device == null) {
            return of(null);
        }

        return this.loadDeviceServices(device);
    }

    setDeviceGroupUnitOptions(criteria?: DeviceGroupCriteriaModel) {
        // load and set device group unit options
        if(criteria == null) {
            return of(null);
        }
        const conceptId = this.functions.find(f => f.id === criteria.function_id)?.concept_id;
        if(conceptId == null) {
            return of(null);
        }
        return this.loadAndSetConcept(conceptId);
    }

    /** Probe for the empty-state text: the select itself pages through the exports. */
    initExports() {
        return this.exportService.getAvailableExportsPage('', 1, 0).pipe(
            map((page) => (this.hasExports = page.items.length > 0)));
    }

    initDevices() {
        return this.deviceInstancesService.getDeviceInstances({limit: 1, offset: 0}).pipe(
            map((devices) => (this.hasDevices = devices.result.length > 0)));
    }

    initDeviceGroups() {
        return this.deviceGroupsService.getDeviceGroups('', 1, 0, 'name', 'asc', true).pipe(
            map((deviceGroups) => (this.hasDeviceGroups = deviceGroups.result.length > 0)));
    }

    private rememberDeviceGroups(groups: DeviceGroupModel[]): DeviceGroupModel[] {
        groups.forEach((group) => this.deviceGroupsById.set(group.id, group));
        return groups;
    }

    /** Loads the aspects, functions and device classes that the criteria of these groups refer to. */
    private loadCriteriaMetadata(groups: DeviceGroupModel[]): Observable<unknown> {
        const ascpectIds: Map<string, null> = new Map();
        const functionIds: Map<string, null> = new Map();
        const deviceClassids: Map<string, null> = new Map();
        const obs: Observable<any>[] = [];
        groups.forEach(dg => {
            dg.criteria?.forEach(c => {
                criteriaAspectIds(c).forEach(id => ascpectIds.set(id, null));
                functionIds.set(c.function_id, null);
                deviceClassids.set(c.device_class_id, null);
                c.interaction = '';
            });
        });
        obs.push(this.deviceGroupsService.getAspectListByIds(Array.from(ascpectIds.keys())).pipe(map(aspects => this.aspects = this.mergeById(this.aspects, aspects))));
        obs.push(this.deviceGroupsService.getFunctionListByIds(Array.from(functionIds.keys())).pipe(map(functions => this.functions = this.mergeById(this.functions, functions))));
        obs.push(this.deviceGroupsService.getDeviceClassListByIds(Array.from(deviceClassids.keys())).pipe(map(deviceClasses => this.deviceClasses = this.mergeById(this.deviceClasses, deviceClasses))));
        return forkJoin(obs);
    }

    /** Keeps the items loaded so far, so a concurrent load does not drop the items of another one. */
    private mergeById<T extends { id: string }>(current: T[], loaded: T[]): T[] {
        const loadedIds = new Set(loaded.map(item => item.id));
        return [...current.filter(item => !loadedIds.has(item.id)), ...loaded];
    }

    close(): void {
        this.dialogRef.close();
    }

    updateName(): Observable<DashboardResponseMessageModel> {
        const newName = this.form.get('name')?.value || '';
        return this.dashboardService.updateWidgetName(this.dashboardId, this.widget.id, newName);
    }

    updateProperties(): Observable<DashboardResponseMessageModel> {
        const measurement = this.form.get('measurement')?.value as ChartsExportMeasurementModel | null | undefined;
        // an empty field used to be stored as an empty object, which looked like a configured export
        this.widget.properties.measurement = measurement?.id === undefined ? undefined : {
            id: measurement.id,
            name: measurement.name,
            values: measurement.values,
            exportDatabaseId: measurement.exportDatabaseId,
        };
        this.widget.properties.vAxis = this.form.get('vAxis')?.value as ExportValueModel || undefined;
        this.widget.properties.vAxisLabel = this.form.get('vAxisLabel')?.value || undefined;
        this.widget.properties.type = this.form.get('type')?.value || undefined;
        this.widget.properties.format = this.form.get('format')?.value || undefined;
        this.widget.properties.threshold = this.form.get('threshold')?.value || undefined;
        this.widget.properties.math = this.form.get('math')?.value || undefined;
        this.widget.properties.group = this.form.get('group')?.value as ChartsExportRequestPayloadGroupModel || undefined;
        this.widget.properties.device = this.form.get('device')?.value as DeviceInstanceModel || undefined;
        this.widget.properties.service = this.form.get('service')?.value as DeviceTypeServiceModel || undefined;
        this.widget.properties.sourceType = this.form.get('sourceType')?.value || undefined;
        this.widget.properties.deviceGroupId = this.form.get('deviceGroupId')?.value || undefined;
        this.widget.properties.deviceGroupCriteria = this.form.get('deviceGroupCriteria')?.value as DeviceGroupCriteriaModel || undefined;
        this.widget.properties.targetCharacteristic = this.form.get('targetCharacteristic')?.value || undefined;
        this.widget.properties.deviceGroupAggregation = this.form.get('deviceGroupAggregation')?.value || undefined;
        this.widget.properties.timestampConfig = this.form.get('timestampConfig')?.value as SingleValuePropertiesModel['timestampConfig'] || undefined;
        this.widget.properties.valueHighlightConfig = this.form.get('valueHighlightConfig')?.value as SingleValuePropertiesModel['valueHighlightConfig'] || undefined;
        return this.dashboardService.updateWidgetProperty(this.dashboardId, this.widget.id, [], this.widget.properties);
    }

    save(): void {
        const obs = [];
        if (this.userHasUpdateNameAuthorization) {
            obs.push(this.updateName());
        }
        if (this.userHasUpdatePropertiesAuthorization) {
            obs.push(this.updateProperties());
        }

        saveWidgetEdits(obs).subscribe(() => {
            this.dialogRef.close(this.widget);
        });
    }

    displayFn(input?: ChartsExportMeasurementModel): string {
        return input ? input.name : '';
    }

    compareValues(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.InstanceID === b.InstanceID && a.Name === b.Name && a.Path === b.Path;
    }

    compareStrings(a: any, b: any) {
        return a === b;
    }

    compareIds(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.id === b.id;
    }

    compareNames(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.Name === b.Name;
    }

    compareCriteria(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.interaction === b.interaction && a.function_id === b.function_id && a.aspect_id === b.aspect_id && a.device_class_id === b.device_class_id;

    }

    getCriteria(): DeviceGroupCriteriaModel[] {
        const id = this.form.get('deviceGroupId')?.value;
        const criteria = (id ? this.deviceGroupsById.get(id)?.criteria : undefined) || [];
        // this picker offers single-aspect choices only; the backend also generates one criterion per
        // single aspect (with ancestors), so no aspect is lost by dropping the combined ones here
        return criteria.filter(c => criteriaAspectIds(c).length <= 1);
    }

    describeCriteria(): (criteria: DeviceGroupCriteriaModel) => string {
        return criteria => (this.functions.find(f => f.id === criteria.function_id)?.display_name || criteria.function_id) + ' ' + (criteria.device_class_id !== '' ? this.deviceClasses.find(dc => dc.id === criteria.device_class_id)?.name || '' : '') + ' ' + (criteria.aspect_id !== '' ? this.aspects.find(a => a.id === criteria.aspect_id)?.name || '' : '');
    }

    getDisplay(c: DeviceTypeCharacteristicsModel): string {
        return c.display_unit || c.name;
    }

    valueHighlightConfigUpdated(thresholdConfigs: ValueHighlightConfig[]) {
        this.form.get('valueHighlightConfig')?.patchValue({
            highlight: true,
            thresholds: thresholdConfigs
        });
    }
}
