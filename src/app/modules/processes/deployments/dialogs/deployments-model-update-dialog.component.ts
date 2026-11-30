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
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { DialogHeaderComponent } from '../../../../core/components/dialog-header/dialog-header.component';
import { AutomationEngineService, engineErrorIssues, engineErrorMessage } from '../../../../core/services/automation-engine.service';
import { EngineErrorIssue, EngineUpdateStrategy } from '../../../../core/model/automation-engine.model';

export interface DeploymentsModelUpdateDialogData {
    id: string;
    name: string;
    modelVersion: number;
    modelLatestVersion: number;
}

/** what the dialog offers for the running instances, the default first */
export const MODEL_UPDATE_STRATEGIES: { value: EngineUpdateStrategy; label: string }[] = [
    { value: 'restart', label: 'Restart running instances on the new version' },
    { value: 'drain', label: 'Keep running instances on their version' },
    { value: 'stop', label: 'Stop running instances' },
];

/**
 * Updates a deployment to the latest version of its process model. A failure stays in the dialog with the message of the
 * engine and the issues per element, so the user can read them and try again; the dialog closes with true after a success.
 */
@Component({
    templateUrl: './deployments-model-update-dialog.component.html',
    styleUrls: ['./deployments-model-update-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, DialogHeaderComponent, MatDialogContent, MatDialogActions, MatButton, MatRadioGroup, MatRadioButton],
})
export class DeploymentsModelUpdateDialogComponent {
    private dialogRef = inject<MatDialogRef<DeploymentsModelUpdateDialogComponent, boolean>>(MatDialogRef);
    private automationEngineService = inject(AutomationEngineService);
    readonly data = inject<DeploymentsModelUpdateDialogData>(MAT_DIALOG_DATA);

    readonly strategies = MODEL_UPDATE_STRATEGIES;
    strategy: EngineUpdateStrategy = 'restart';
    updating = false;
    errorMessage = '';
    issues: EngineErrorIssue[] = [];

    update(): void {
        this.updating = true;
        this.errorMessage = '';
        this.issues = [];
        this.automationEngineService.updateDeploymentModel(this.data.id, this.strategy).subscribe({
            next: () => this.dialogRef.close(true),
            error: (err) => {
                this.updating = false;
                this.errorMessage = engineErrorMessage(err);
                this.issues = engineErrorIssues(err);
            },
        });
    }

    close(): void {
        this.dialogRef.close(false);
    }
}
