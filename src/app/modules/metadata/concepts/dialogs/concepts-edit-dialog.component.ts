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

import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { FormControl, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
    DeviceTypeCharacteristicsModel,
    DeviceTypeConceptModel
} from '../../device-types-overview/shared/device-type.model';
import { ConceptsService } from '../shared/concepts.service';
import {CharacteristicsService} from '../../characteristics/shared/characteristics.service';
import {of} from 'rxjs';
import {map, switchMap} from 'rxjs/operators';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../../core/directives/close-mtx-select-on-scroll.directive';
import { PagedSelectConfig, PagedSelectDirective } from '../../../../core/components/paged-select/paged-select.directive';
import { MatFormField, MatLabel, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatErrorMessagesDirective } from '../../../../core/directives/matError.directive';
import { MtxSelect, MtxOption } from '@ng-matero/extensions/select';
import { MatDivider } from '@angular/material/divider';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';
import { IsJsonValidatorDirective } from '../../../../core/validators/is-json-validator.directive';

@Component({
    templateUrl: './concepts-edit-dialog.component.html',
    styleUrls: ['./concepts-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatDialogTitle, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, FormsModule, MatFormField, MatLabel, MatInput, ReactiveFormsModule, MatError, MatErrorMessagesDirective, MtxSelect, MtxOption, MatDivider, MatIconButton, MatIcon, MatButton, MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, IsJsonValidatorDirective, MatSuffix, MatDialogActions, PagedSelectDirective]
})
export class ConceptsEditDialogComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<ConceptsEditDialogComponent>>(MatDialogRef);
    private conceptsService = inject(ConceptsService);
    private characteristicsService = inject(CharacteristicsService);
    private cd = inject(ChangeDetectorRef);

    conceptId: string;
    nameFormControl = new FormControl<string | null | undefined>('', [Validators.required]);
    idFormControl = new FormControl<string | null | undefined>({ value: '', disabled: true });
    // Starts as '', which the template iterates as an empty list until the concept is loaded.
    characteristicsControl = new FormControl<DeviceTypeCharacteristicsModel[] | null>('' as unknown as null, [Validators.required]);
    baseCharacteristicControl = new FormControl<string | null | undefined>('', [Validators.required]);
    characteristicSource: PagedSelectConfig<DeviceTypeCharacteristicsModel> = {
        page: (search, limit, offset) => this.characteristicsService.getCharacteristics(search, limit, offset, 'name', 'asc')
            .pipe(map(value => ({items: value.result, total: value.total}))),
    };
    concept: DeviceTypeConceptModel|undefined;
    ready = false;

    testinput = '0';
    testformula = 'x';
    testerr: string | null | undefined;
    testoutput = '';

    disabled: boolean;

    constructor() {
        const data = inject<{
            conceptId: string;
            disabled?: boolean;
        }>(MAT_DIALOG_DATA);

        this.conceptId = data.conceptId;
        this.disabled = !!data.disabled;
    }

    ngOnInit(): void {
        this.conceptsService.getConceptWithoutCharacteristics(this.conceptId).pipe(
            switchMap((concept: DeviceTypeConceptModel | null) => {
                if (concept !== null) {
                    this.concept = concept;
                }
                const ids = this.concept?.characteristic_ids ?? [];
                if (ids.length === 0) {
                    return of([] as DeviceTypeCharacteristicsModel[]);
                }
                return this.characteristicsService.getCharacteristics('', ids.length, 0, 'name', 'asc', ids).pipe(map(value => value.result));
            }),
        ).subscribe(characteristics => {
            this.baseCharacteristicControl.setValue(this.concept?.base_characteristic_id);
            this.nameFormControl.setValue(this.concept?.name);
            this.idFormControl.setValue(this.concept?.id);
            this.characteristicsControl.setValue(characteristics);
            this.baseCharacteristicControl.setValue(this.concept?.base_characteristic_id);
            this.ready = true;
            this.cd.detectChanges();
            if(this.disabled) {
                this.baseCharacteristicControl.disable();
                this.nameFormControl.disable();
                this.characteristicsControl.disable();
            }
        });
    }

    close(): void {
        this.dialogRef.close();
    }

    removeConversion(i: number) {
        if (this.concept) {
            if (!this.concept?.conversions) {
                this.concept.conversions = [];
            }
            this.concept.conversions.splice(i, 1);
        }
    }

    addConversion() {
        if (this.concept) {
            if (!this.concept?.conversions) {
                this.concept.conversions = [];
            }
            this.concept.conversions.push({from: '', to: '', distance: 1, formula: '', placeholder_name: 'x'});
        }
    }

    tryFormula() {
        try{
            const input = JSON.parse(this.testinput);
            this.conceptsService.tryConverterExtension({
                input,
                extension: {
                    from: '',
                    to: '',
                    formula: this.testformula,
                    distance: 0,
                    placeholder_name: 'x'
                }
            }).subscribe(value => {
                if(!value) {
                    this.testerr = 'error on try call';
                } else {
                    this.testerr = value?.error;
                    this.testoutput = JSON.stringify(value?.output);
                }
            });
        } catch (e: any) {
            this.testerr = e.toString();
        }
    }

    save(): void {
        const returnConcept: DeviceTypeConceptModel = {
            id: this.idFormControl.value as string,
            name: this.nameFormControl.value as string,
            base_characteristic_id: this.baseCharacteristicControl.value as string,
            characteristic_ids: (this.characteristicsControl.value as DeviceTypeCharacteristicsModel[]).map(c => c.id as string),
            conversions: this.concept?.conversions
        };
        this.dialogRef.close(returnConcept);
    }

    compareIds(a: any, b: any) {
        if (a === null || b === null || a === undefined || b === undefined) {
            return a === b;
        }
        return a.id === b.id;
    }
}
