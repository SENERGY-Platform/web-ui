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

import { Component, ChangeDetectionStrategy, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { FormBuilder, FormGroup, FormControl, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import {ConceptsService} from '../../concepts/shared/concepts.service';
import {v4 as uuid} from 'uuid';
import { map } from 'rxjs/operators';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../../core/directives/close-mtx-select-on-scroll.directive';
import { PagedSelectConfig, PagedSelectDirective } from '../../../../core/components/paged-select/paged-select.directive';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../../core/directives/matError.directive';
import { MtxSelect } from '@ng-matero/extensions/select';
import { MatButton } from '@angular/material/button';

@Component({
    templateUrl: './functions-create-dialog.component.html',
    styleUrls: ['./functions-create-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatDialogTitle, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, MatRadioGroup, FormsModule, ReactiveFormsModule, MatRadioButton, MatFormField, MatLabel, MatInput, MatError, MatErrorMessagesDirective, MtxSelect, MatDialogActions, MatButton, PagedSelectDirective]
})
export class FunctionsCreateDialogComponent {
    private conceptsService = inject(ConceptsService);
    private dialogRef = inject<MatDialogRef<FunctionsCreateDialogComponent>>(MatDialogRef);
    private _formBuilder = inject(FormBuilder);
    private destroyRef = inject(DestroyRef);

    optionsFormControl = new FormControl<string | null>('Controlling');
    functionFormGroup!: FormGroup<{
        id: FormControl<string | null>;
        name: FormControl<string | null>;
        display_name: FormControl<string | null>;
        description: FormControl<string | null>;
        concept_id: FormControl<string | null>;
    }>;

    conceptSource: PagedSelectConfig<{ id: string; name: string }> = {
        page: (search, limit, offset) => this.conceptsService.getConcepts(search, limit, offset, 'name', 'asc')
            .pipe(map(value => ({items: value.result, total: value.total}))),
        byIds: ids => this.conceptsService.getConceptsWithCharacteristics({ids, limit: ids.length})
            .pipe(map(value => value.result.map(concept => ({id: concept.id, name: concept.name})))),
    };

    constructor() {
        this.initFunctionFormGroup();
        this.optionListener();
    }

    close(): void {
        this.dialogRef.close();
    }

    save(): void {
        this.dialogRef.close(this.functionFormGroup.getRawValue());
    }

    compare(a: any, b: any): boolean {
        return a.id === b.id;
    }

    private optionListener(): void {
        this.generateUuid(this.optionsFormControl.value as string);
        this.optionsFormControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((option) => {
            this.generateUuid(option as string);
        });
    }

    private initFunctionFormGroup(): void {
        this.functionFormGroup = this._formBuilder.group({
            id: this._formBuilder.control<string | null>({ value: '', disabled: true }),
            name: ['', Validators.required],
            display_name: '',
            description: '',
            concept_id: '',
        });
    }

    private generateUuid(option: string): void {
        if (option === 'Controlling') {
            this.functionFormGroup.patchValue({ id: 'urn:infai:ses:controlling-function:' + uuid() });
        }
        if (option === 'Measuring') {
            this.functionFormGroup.patchValue({ id: 'urn:infai:ses:measuring-function:' + uuid() });
        }
    }
}
