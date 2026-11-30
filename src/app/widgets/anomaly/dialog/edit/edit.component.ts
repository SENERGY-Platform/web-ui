/*
 * Copyright 2025 InfAI (CC SES)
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

import { Component, OnInit, ChangeDetectionStrategy, inject } from '@angular/core';
import { FormBuilder, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatDialogRef, MAT_DIALOG_DATA, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { Observable, map, concatMap } from 'rxjs';
import { DashboardResponseMessageModel } from 'src/app/modules/dashboard/shared/dashboard-response-message.model';
import { saveWidgetEdits } from 'src/app/modules/dashboard/shared/save-widget-edits';
import { WidgetModel } from 'src/app/modules/dashboard/shared/dashboard-widget.model';
import { DashboardService } from 'src/app/modules/dashboard/shared/dashboard.service';
import { ExportModel } from 'src/app/modules/exports/shared/export.model';
import { ExportService } from 'src/app/modules/exports/shared/export.service';
import { ChartsExportMeasurementModel, ChartsExportVAxesModel } from 'src/app/widgets/charts/export/shared/charts-export-properties.model';
import { AnomalyWidgetProperties } from '../../shared/anomaly.model';
import { DataSourceConfig } from 'src/app/widgets/charts/shared/data-source-selector/data-source-selector.component';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../../core/directives/close-mtx-select-on-scroll.directive';
import { WidgetSpinnerComponent } from '../../../components/widget-spinner/widget-spinner.component';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../../core/directives/matError.directive';
import { MtxSelect, MtxOption } from '@ng-matero/extensions/select';
import { DataSourceSelectorComponent } from '../../../charts/shared/data-source-selector/data-source-selector.component';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButton } from '@angular/material/button';
import { DialogHeaderComponent } from '../../../../core/components/dialog-header/dialog-header.component';
import { PagedSelectDirective } from '../../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../../core/components/paged-select/paged-select-source';

const visualizationTypeLine =  {
    id: 'device',
    name: 'Line'
};

const visualizationTypeTimeline = {
    id: 'timeline',
    name: 'Timeline'
};

/** The export as the anomaly form holds it. */
function toExportMeasurement(exportModel: ExportModel): ChartsExportMeasurementModel {
    return { id: exportModel.ID as string, name: exportModel.Name as string, values: exportModel.Values, exportDatabaseId: exportModel.ExportDatabaseID };
}

@Component({
    selector: 'app-edit',
    templateUrl: './edit.component.html',
    styleUrls: ['./edit.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, PagedSelectDirective, WidgetSpinnerComponent, FormsModule, ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MtxSelect, DataSourceSelectorComponent, MtxOption, MatCheckbox, MatDialogActions, MatButton]
})
export class EditComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<EditComponent>>(MatDialogRef);
    private exportService = inject(ExportService);
    private dashboardService = inject(DashboardService);
    private formBuilder = inject(FormBuilder);

    userHasUpdateNameAuthorization = false;
    userHasUpdatePropertiesAuthorization = false;
    form = this.formBuilder.group({
        name: ['', Validators.required],
        export: this.formBuilder.control<ChartsExportMeasurementModel | string | null | undefined>(''),
        showDebug: [false],
        deviceValueConfig: this.formBuilder.group({
            exports: this.formBuilder.control<AnomalyWidgetProperties['deviceValueConfig']['exports'] | string | null>(''),
            fields: this.formBuilder.control<ChartsExportVAxesModel[] | string | null>('')
        }),
        visualizationType: this.formBuilder.control<typeof visualizationTypeLine | null>(visualizationTypeLine),
        timeRangeConfig: this.formBuilder.group({
            timeRange: this.formBuilder.group({
                type: [''],
                time: this.formBuilder.control<number | string | null>(''),
                level: [''],
                start: [''],
                end: ['']
            })
        }),
        showFrequencyAnomalies: [false]
    });
    dashboardId: string;
    widgetId: string;
    widget: WidgetModel = {} as WidgetModel;
    /** Whether the user has any export; the export select and its empty-state hint depend on it. */
    hasExports = false;
    exportSource: PagedSelectConfig<ChartsExportMeasurementModel> = {
        page: (search, limit, offset) =>
            this.exportService.getAvailableExportsPage(search, limit, offset).pipe(
                map((page) => ({ items: page.items.map(toExportMeasurement), received: page.received }))),
        byIds: (ids) => this.exportService.getAvailableExportsByIds(ids).pipe(map((exports) => exports.map(toExportMeasurement))),
        idOf: (exportMeasurement) => exportMeasurement.id,
    };
    ready = false;
    errorOccured = false;
    visualizationTypes = [visualizationTypeTimeline, visualizationTypeLine];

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

    /** The form values hold null and '' where DataSourceConfig has optional fields, so the template binds these. */
    get timeRangeSourceConfig(): DataSourceConfig {
        return this.form.controls.timeRangeConfig.value as DataSourceConfig;
    }

    get deviceValueSourceConfig(): DataSourceConfig {
        return this.form.controls.deviceValueConfig.value as DataSourceConfig;
    }

    close(): void {
        this.dialogRef.close(this.widget);
    }

    ngOnInit() {
        this.exportService.getAvailableExportsPage('', 1, 0).pipe(
            map((page) => (this.hasExports = page.items.length > 0)),
            concatMap((_) => this.getWidgetData())
        ).subscribe({
            next: (_) => {
                this.ready = true;
            },
            error: (_) => {
                this.ready = true;
            }
        });
    }

    getWidgetData(): Observable<WidgetModel> {
        return this.dashboardService.getWidget(this.dashboardId, this.widgetId).pipe(
            concatMap((widget: WidgetModel) => {
                this.widget = widget;
                const exportId = widget.properties.anomalyDetection?.export;
                return this.exportService.getAvailableExportsByIds(exportId ? [exportId] : []).pipe(
                    map((exports) => this.patchForm(widget, exports[0])),
                );
            }),
        );
    }

    private patchForm(widget: WidgetModel, exportModel: ExportModel | undefined): WidgetModel {
        let showDebug = widget.properties.anomalyDetection?.showDebug;
        if(showDebug == null) {
            showDebug = false;
        }

        let visualizationType = this.visualizationTypes.find((visType => widget.properties.anomalyDetection?.visualizationType === visType.id));
        if(visualizationType == null) {
            visualizationType = visualizationTypeLine;
        }

        const showFrequencyAnomalies = widget.properties.anomalyDetection?.showFrequencyAnomalies;

        this.form.patchValue({
            name: widget.name,
            export: exportModel ? toExportMeasurement(exportModel) : undefined,
            showDebug,
            deviceValueConfig: widget.properties.anomalyDetection?.deviceValueConfig,
            timeRangeConfig: widget.properties.anomalyDetection?.timeRangeConfig,
            visualizationType,
            showFrequencyAnomalies
        });

        return widget;
    }

    updateName(): Observable<DashboardResponseMessageModel> {
        const newName =  this.form.get('name')?.value as string;
        this.widget.name = newName;
        return this.dashboardService.updateWidgetName(this.dashboardId, this.widget.id, newName);
    }

    updateProperties(): Observable<DashboardResponseMessageModel> {
        this.widget.properties.anomalyDetection = {
            export: (this.form.controls.export?.value as ChartsExportMeasurementModel | null)?.id as string,
            showDebug: this.form.controls.showDebug?.value as boolean,
            timelineConfig: {
                vAxisLabel: '',
                hAxisLabel: '',
            },
            timeRangeConfig: this.form.controls.timeRangeConfig?.value as AnomalyWidgetProperties['timeRangeConfig'],
            deviceValueConfig: this.form.controls.deviceValueConfig?.value as AnomalyWidgetProperties['deviceValueConfig'],
            visualizationType: (this.form.controls.visualizationType.value as typeof visualizationTypeLine).id,
            showFrequencyAnomalies: this.form.controls.showFrequencyAnomalies.value as boolean
        };

        return this.dashboardService.updateWidgetProperty(this.dashboardId, this.widget.id, [], this.widget.properties);
    }

    save(): void {
        const obs = [];
        if(this.userHasUpdateNameAuthorization) {
            obs.push(this.updateName());
        }
        if(this.userHasUpdatePropertiesAuthorization) {
            obs.push(this.updateProperties());
        }
        saveWidgetEdits(obs).subscribe(() => {
            this.dialogRef.close(this.widget);
        });
    }

    displayFn(input?: ChartsExportMeasurementModel): string {
        return input ? input.name : '';
    }

    compare(a: any, b: any): boolean {
        return a && b && a.id === b.id;
    }

    updateFormControl(controlName: string, value: any, formKey: string) {
        const control = this.form.get(formKey + controlName);
        if(control != null) {
            control.patchValue(value);
        }
    }

    timeRangeConfigUpdated(updatedDataSourceConfig: DataSourceConfig) {
        const timelineKey = 'timeRangeConfig.timeRange.';
        this.updateFormControl('type', updatedDataSourceConfig.timeRange?.type, timelineKey);
        this.updateFormControl('level', updatedDataSourceConfig.timeRange?.level, timelineKey);
        this.updateFormControl('time', updatedDataSourceConfig.timeRange?.time, timelineKey);
        this.updateFormControl('end', updatedDataSourceConfig.timeRange?.end, timelineKey);
        this.updateFormControl('start', updatedDataSourceConfig.timeRange?.start, timelineKey);
    }

    deviceValuesConfigUpdated(updatedDataSourceConfig: DataSourceConfig) {
        const formKey = 'deviceValueConfig.';
        if(updatedDataSourceConfig.fields !== undefined && updatedDataSourceConfig.fields?.length > 0) {
            this.updateFormControl('fields', updatedDataSourceConfig.fields, formKey);
            this.updateFormControl('exports', updatedDataSourceConfig.exports, formKey);
        }
    }
}
