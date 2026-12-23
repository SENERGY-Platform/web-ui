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

import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { DialogHeaderComponent } from '../../../core/components/dialog-header/dialog-header.component';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { CapabilityCommandModel, CapabilityControlComponent } from '../shared/capability-control/capability-control.component';
import { DeviceGroupCriteriaModel } from '../../../modules/devices/device-groups/shared/device-groups.model';
import { FloorplanControlModel, fpCriteriaConnectionStatus } from '../shared/floorplan.model';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../core/directives/close-mtx-select-on-scroll.directive';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

/** A value of the placement that is only shown, because no control sets it */
export interface FloorplanControlDialogValue {
    label: string;
    value: string;
    criteria: DeviceGroupCriteriaModel;
}

export interface FloorplanControlDialogData {
    alias: string;
    controls: FloorplanControlModel[];
    /** read on every render, so the values follow the refresh after a command */
    values: () => FloorplanControlDialogValue[];
    openHistory: (criteria: DeviceGroupCriteriaModel) => void;
    run: (command: CapabilityCommandModel) => Observable<unknown>;
}

/** Operates every controlling function configured for one placement */
@Component({
    selector: 'senergy-floorplan-control-dialog',
    templateUrl: './floorplan-control-dialog.component.html',
    styleUrl: './floorplan-control-dialog.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, MatIcon, CapabilityControlComponent, MatDialogActions, MatButton, MatIconButton, MatTooltip]
})
export class FloorplanControlDialogComponent {
    private dialogRef = inject<MatDialogRef<FloorplanControlDialogComponent>>(MatDialogRef);

    alias = '';
    controls: FloorplanControlModel[] = [];
    /** opens a history and sets nothing, so it is not listed among the controls */
    connection: FloorplanControlModel | undefined;
    values: () => FloorplanControlDialogValue[];
    openHistory: (criteria: DeviceGroupCriteriaModel) => void;

    private run: (command: CapabilityCommandModel) => Observable<unknown>;

    constructor() {
        const data = inject<FloorplanControlDialogData>(MAT_DIALOG_DATA);

        this.alias = data.alias;
        this.controls = data.controls.filter(c => c.criteria.function_id !== fpCriteriaConnectionStatus);
        this.connection = data.controls.find(c => c.criteria.function_id === fpCriteriaConnectionStatus);
        this.values = data.values;
        this.openHistory = data.openHistory;
        this.run = data.run;
    }

    /**
     * The controls keep the value the user set them to, instead of being rebuilt from the reading that
     * follows the command: a curtain still travelling reports the position it is leaving, which would
     * pull the slider back under the user's hand. The widget itself refreshes behind the dialog.
     */
    perform(command: CapabilityCommandModel): void {
        // a failing command must not leave the dialog unable to send the next one
        this.run(command).subscribe({ error: err => console.error('Floorplan: Could not run the command', err) });
    }

    close(): void {
        this.dialogRef.close();
    }
}
