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

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { DialogHeaderComponent } from 'src/app/core/components/dialog-header/dialog-header.component';

export type KeepPlacementsChoice = 'keep' | 'clear' | 'cancel';

/** Asked when the image changes while devices are placed: their positions are fractions of the old image */
@Component({
    selector: 'senergy-keep-placements-dialog',
    template: `
        <senergy-dialog-header title="Replace image" (closed)="choose('cancel')"></senergy-dialog-header>
        <mat-dialog-content>
            {{count}} placed {{count === 1 ? 'device keeps' : 'devices keep'}} a position as a fraction of the image.
            Keep the positions only if the new image shows the same section. Otherwise the markers end up in the wrong place.
        </mat-dialog-content>
        <mat-dialog-actions>
            <button matButton="outlined" (click)="choose('cancel')">Cancel</button>
            <button matButton="outlined" (click)="choose('clear')">Clear positions</button>
            <button matButton="filled" (click)="choose('keep')">Keep positions</button>
        </mat-dialog-actions>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, MatDialogContent, MatDialogActions, MatButton],
})
export class KeepPlacementsDialogComponent {
    private dialogRef = inject<MatDialogRef<KeepPlacementsDialogComponent, KeepPlacementsChoice>>(MatDialogRef);
    count = inject<{ count: number }>(MAT_DIALOG_DATA).count;

    choose(choice: KeepPlacementsChoice) {
        this.dialogRef.close(choice);
    }
}
