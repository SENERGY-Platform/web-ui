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
import { DialogHeaderComponent } from '../../../core/components/dialog-header/dialog-header.component';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { WidgetModel } from '../../../modules/dashboard/shared/dashboard-widget.model';
import { FormArray, FormControl, FormGroup, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ProcessSchedulerModel } from '../shared/process-scheduler.model';
import { DeploymentsModel } from '../../../modules/processes/deployments/shared/deployments.model';
import { DeploymentsService } from '../../../modules/processes/deployments/shared/deployments.service';
import { ProcessSchedulerWidgetModel } from '../shared/process-scheduler-widget.model';
import { CronConverterService } from '../shared/cron-converter.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../core/directives/close-mtx-select-on-scroll.directive';
import { PagedSelectDirective } from '../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../core/components/paged-select/paged-select-source';
import { forkJoin, map } from 'rxjs';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../core/directives/matError.directive';
import { MatCheckbox } from '@angular/material/checkbox';
import { MtxSelect } from '@ng-matero/extensions/select';
import { MatButton } from '@angular/material/button';

@Component({
    templateUrl: './process-scheduler-schedule-dialog.component.html',
    styleUrls: ['./process-scheduler-schedule-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, PagedSelectDirective, FormsModule, ReactiveFormsModule, MatSlideToggle, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MatCheckbox, MtxSelect, MatDialogActions, MatButton]
})
export class ProcessSchedulerScheduleDialogComponent {
    private dialogRef = inject<MatDialogRef<ProcessSchedulerScheduleDialogComponent>>(MatDialogRef);
    private deploymentsService = inject(DeploymentsService);
    private cronConverterService = inject(CronConverterService);

    form = new FormGroup({
        id: new FormControl(''),
        days: new FormArray([
            new FormControl(false),
            new FormControl(false),
            new FormControl(false),
            new FormControl(false),
            new FormControl(false),
            new FormControl(false),
            new FormControl(false),
        ]),
        processId: new FormControl('', [Validators.required]),
        time: new FormControl('', [Validators.required]),
        process_alias: new FormControl(''),
        enable: new FormControl(true),
    });

    widget: WidgetModel = {} as WidgetModel;
    deploymentSource: PagedSelectConfig<DeploymentsModel> = {
        page: (search, limit, offset) =>
            this.deploymentsService.getAll(search, limit, offset, 'deploymentTime', 'desc', '').pipe(map((items) => ({ items }))),
        byIds: (ids) =>
            forkJoin(ids.map((id) => this.deploymentsService.getDeploymentOfNetworks(id))).pipe(
                map((deployments) => deployments.filter((deployment): deployment is DeploymentsModel => !!deployment)),
            ),
        idOf: (deployment) => deployment.id,
    };

    constructor() {
        const data = inject<ProcessSchedulerWidgetModel | null>(MAT_DIALOG_DATA);

        if (data) {
            this.form.patchValue({
                id: data.scheduleId,
                time: this.cronConverterService.getLocalTime(data.cron),
                processId: data.processId,
                days: this.cronConverterService.getDaysAsBoolArray(data.cron),
                process_alias: data.processAlias,
                enable: !data.disabled,
            });
        }
    }

    daySelected(): boolean {
        return this.getDays().indexOf(true) > -1;
    }

    close(): void {
        this.dialogRef.close();
    }

    compare(a: string, b: string): boolean {
        return a === b;
    }

    save(): void {
        this.dialogRef.close({
            id: (this.form.get('id') as FormControl).value,
            cron: this.cronConverterService.getCronAsString((this.form.get('time') as FormControl).value, this.getDays()),
            process_deployment_id: (this.form.get('processId') as FormControl).value,
            process_alias: (this.form.get('process_alias') as FormControl).value,
            disabled: (this.form.get('enable') as FormControl).value === false,
        } as ProcessSchedulerModel);
    }

    private getDays(): boolean[] {
        return (this.form.get('days') as FormArray).value as boolean[];
    }
}
