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
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../directives/close-mtx-select-on-scroll.directive';
import { MatButton } from '@angular/material/button';
import { DialogHeaderComponent } from '../components/dialog-header/dialog-header.component';

@Component({
    templateUrl: './confirm-dialog.component.html',
    styleUrls: ['./confirm-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, MatDialogActions, MatButton]
})
export class ConfirmDialogComponent {
    private dialogRef = inject<MatDialogRef<ConfirmDialogComponent>>(MatDialogRef);

    text: string;
    title: string;
    cancelLabel: string;
    confirmLabel: string;

    constructor() {
        const data = inject<{
            text: string;
            title: string;
            labels?: { cancel?: string; confirm?: string };
        }>(MAT_DIALOG_DATA);

        this.text = data.text;
        this.title = data.title;
        this.cancelLabel = data.labels?.cancel ?? 'Cancel';
        this.confirmLabel = data.labels?.confirm ?? 'OK';
    }

    cancel(): void {
        this.dialogRef.close(false);
    }

    delete(): void {
        this.dialogRef.close(true);
    }
}
