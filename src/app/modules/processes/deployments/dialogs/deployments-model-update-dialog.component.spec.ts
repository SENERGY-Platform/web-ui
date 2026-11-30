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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { DeploymentsModelUpdateDialogComponent } from './deployments-model-update-dialog.component';
import { AutomationEngineService } from '../../../../core/services/automation-engine.service';

describe('DeploymentsModelUpdateDialogComponent', () => {
    let fixture: ComponentFixture<DeploymentsModelUpdateDialogComponent>;
    let component: DeploymentsModelUpdateDialogComponent;
    let update: jasmine.Spy;
    let close: jasmine.Spy;

    beforeEach(async () => {
        update = jasmine.createSpy('updateDeploymentModel').and.returnValue(of({}));
        close = jasmine.createSpy('close');
        await TestBed.configureTestingModule({
            imports: [NoopAnimationsModule, DeploymentsModelUpdateDialogComponent],
            providers: [
                { provide: AutomationEngineService, useValue: { updateDeploymentModel: update } },
                { provide: MatDialogRef, useValue: { close } },
                { provide: MAT_DIALOG_DATA, useValue: { id: 'd1', name: 'alarm', modelVersion: 1, modelLatestVersion: 3 } },
                { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(DeploymentsModelUpdateDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    const text = (): string => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
    const click = (label: string): void => {
        const button = Array.from(fixture.nativeElement.querySelectorAll('button')).find((b) => (b as HTMLElement).textContent?.trim() === label) as HTMLButtonElement;
        button.click();
        fixture.detectChanges();
    };

    it('names the deployment and its versions and offers the three strategies, restart first', () => {
        expect(text()).toContain('Update deployment');
        expect(text()).toContain('Update "alarm" from model version 1 to 3');
        const labels = Array.from(fixture.nativeElement.querySelectorAll('mat-radio-button')).map((b) => (b as HTMLElement).textContent?.trim());
        expect(labels).toEqual([
            'Restart running instances on the new version',
            'Keep running instances on their version',
            'Stop running instances',
        ]);
        expect(component.strategy).toBe('restart');
    });

    it('sends restart by default and closes with true', () => {
        click('Update');

        expect(update).toHaveBeenCalledOnceWith('d1', 'restart');
        expect(close).toHaveBeenCalledOnceWith(true);
    });

    it('sends the chosen strategy', () => {
        const radios = fixture.nativeElement.querySelectorAll('mat-radio-button input');
        (radios[1] as HTMLInputElement).click();
        fixture.detectChanges();
        click('Update');

        expect(update).toHaveBeenCalledOnceWith('d1', 'drain');
    });

    it('stays open on an error and shows the message and the issues per element', () => {
        update.and.returnValue(
            throwError(
                () =>
                    new HttpErrorResponse({
                        status: 422,
                        error: {
                            kind: 'validation',
                            message: 'the model is not valid',
                            issues: [{ element_id: 'Task_1', message: 'no device selected', hint: 'select a device' }],
                        },
                    }),
            ),
        );

        click('Update');

        expect(close).not.toHaveBeenCalled();
        expect(text()).toContain('the model is not valid');
        expect(text()).toContain('Task_1: no device selected (select a device)');
        expect(component.updating).toBeFalse();
    });

    it('shows a failed request without a message of the engine and clears the error on the next try', () => {
        update.and.returnValues(throwError(() => new HttpErrorResponse({ status: 0 })), of({}));

        click('Update');
        expect(text()).toContain('the automation-engine is not reachable');

        click('Update');
        expect(close).toHaveBeenCalledOnceWith(true);
    });

    it('closes with false on cancel without calling the engine', () => {
        click('Cancel');

        expect(update).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledOnceWith(false);
    });
});
