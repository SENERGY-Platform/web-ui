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

import { CdkScrollable } from '@angular/cdk/scrolling';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MtxSelect } from '@ng-matero/extensions/select';
import { concatMap, map, Observable, of } from 'rxjs';
import { DialogHeaderComponent } from 'src/app/core/components/dialog-header/dialog-header.component';
import { CloseMtxSelectOnScrollDirective } from 'src/app/core/directives/close-mtx-select-on-scroll.directive';
import { MatErrorMessagesDirective } from 'src/app/core/directives/matError.directive';
import { DashboardResponseMessageModel } from 'src/app/modules/dashboard/shared/dashboard-response-message.model';
import { WidgetModel } from 'src/app/modules/dashboard/shared/dashboard-widget.model';
import { DashboardService } from 'src/app/modules/dashboard/shared/dashboard.service';
import { saveWidgetEdits } from 'src/app/modules/dashboard/shared/save-widget-edits';
import { SmartServiceInstanceModel } from 'src/app/modules/smart-services/instances/shared/instances.model';
import { SmartServiceInstanceService } from 'src/app/modules/smart-services/instances/shared/instances.service';
import {
    AUTOMATION_SUGGESTIONS_RELEASE_NAME,
    setSuggestionInstanceId,
    suggestionInstanceId
} from '../../shared/automation-suggestion.model';
import { WidgetSpinnerComponent } from '../../../components/widget-spinner/widget-spinner.component';
import { PagedSelectDirective } from '../../../../core/components/paged-select/paged-select.directive';
import { PagedSelectConfig } from '../../../../core/components/paged-select/paged-select-source';

@Component({
    selector: 'senergy-automation-suggestions-edit',
    templateUrl: './edit.component.html',
    styleUrls: ['./edit.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, PagedSelectDirective, WidgetSpinnerComponent, ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MtxSelect, MatDialogActions, MatButton]
})
export class AutomationSuggestionsEditComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<AutomationSuggestionsEditComponent>>(MatDialogRef);
    private dashboardService = inject(DashboardService);
    private instanceService = inject(SmartServiceInstanceService);
    private formBuilder = inject(FormBuilder);

    userHasUpdateNameAuthorization = false;
    userHasUpdatePropertiesAuthorization = false;
    form = this.formBuilder.group({
        name: ['', Validators.required],
        instance: [null as SmartServiceInstanceModel | null, Validators.required],
    });
    dashboardId: string;
    widgetId: string;
    widget: WidgetModel = {} as WidgetModel;
    /** Whether the user has an instance of the release at all; the select and its empty-state text depend on it. */
    hasInstances = false;
    instanceSource: PagedSelectConfig<SmartServiceInstanceModel> = {
        page: (search, limit, offset) =>
            this.instanceService.getInstances({ limit, offset, search, releaseName: AUTOMATION_SUGGESTIONS_RELEASE_NAME }).pipe(
                map((resp) => ({ items: resp.instances, total: resp.total })),
            ),
        idOf: (instance) => instance.id,
    };
    ready = false;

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

    ngOnInit(): void {
        this.instanceService.getInstances({ limit: 1, offset: 0, releaseName: AUTOMATION_SUGGESTIONS_RELEASE_NAME }).pipe(
            map((resp) => (this.hasInstances = resp.instances.length > 0)),
            concatMap(() => this.dashboardService.getWidget(this.dashboardId, this.widgetId)),
            concatMap((widget) => {
                this.widget = widget;
                const currentId = suggestionInstanceId(widget.properties);
                return (currentId ? this.instanceService.getInstance(currentId).pipe(concatMap((instance) => this.ownInstance(instance))) : of(null)).pipe(
                    map((instance) => this.form.patchValue({ name: widget.name, instance })),
                );
            }),
        ).subscribe({
            next: () => {
                this.ready = true;
            },
            error: () => {
                this.ready = true;
            },
        });
    }

    /** The stored instance when it belongs to the release, else null: the select only offers instances of the release. */
    private ownInstance(instance: SmartServiceInstanceModel | null): Observable<SmartServiceInstanceModel | null> {
        if (instance === null) {
            return of(null);
        }
        return this.instanceService.getInstances({ limit: 100, offset: 0, search: instance.name, releaseName: AUTOMATION_SUGGESTIONS_RELEASE_NAME }).pipe(
            map((resp) => (resp.instances.some((i) => i.id === instance.id) ? instance : null)),
        );
    }

    close(): void {
        this.dialogRef.close(this.widget);
    }

    private updateName(): Observable<DashboardResponseMessageModel> {
        const newName = this.form.controls.name.value ?? '';
        this.widget.name = newName;
        return this.dashboardService.updateWidgetName(this.dashboardId, this.widget.id, newName);
    }

    private updateProperties(): Observable<DashboardResponseMessageModel> {
        const instance = this.form.controls.instance.value;
        if (instance !== null) {
            setSuggestionInstanceId(this.widget.properties, instance.id);
        }
        return this.dashboardService.updateWidgetProperty(this.dashboardId, this.widget.id, [], this.widget.properties);
    }

    save(): void {
        const obs: Observable<DashboardResponseMessageModel>[] = [];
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

    compare(a: SmartServiceInstanceModel | null, b: SmartServiceInstanceModel | null): boolean {
        return !!a && !!b && a.id === b.id;
    }
}
