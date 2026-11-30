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
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { DashboardService } from 'src/app/modules/dashboard/shared/dashboard.service';
import { SmartServiceInstanceModel } from 'src/app/modules/smart-services/instances/shared/instances.model';
import { SmartServiceInstanceService } from 'src/app/modules/smart-services/instances/shared/instances.service';
import { HeatingScheduleEditComponent } from './edit.component';
import { HEATING_RELEASE_NAME } from '../../shared/heating-schedule.model';

describe('HeatingScheduleEditComponent', () => {
    let component: HeatingScheduleEditComponent;
    let fixture: ComponentFixture<HeatingScheduleEditComponent>;

    const instance = (id: string, releaseId: string) => ({ id, name: 'Instance ' + id, release_id: releaseId } as SmartServiceInstanceModel);
    const all = [instance('i-1', 'rel-heating'), instance('i-2', 'rel-heating'), instance('i-3', 'rel-other')];
    let storedId: string;

    beforeEach(async () => {
        storedId = 'i-2';
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleEditComponent],
            providers: [
                { provide: MAT_DIALOG_DATA, useValue: { dashboardId: 'd1', widgetId: 'w1', userHasUpdateNameAuthorization: false, userHasUpdatePropertiesAuthorization: true } },
                { provide: MatDialogRef, useValue: { close: () => {} } },
                { provide: DashboardService, useValue: {
                    getWidget: () => of({ id: 'w1', name: 'Heating', type: 'heating_schedule', properties: { heatingSchedule: { instanceId: storedId } } }),
                } },
                { provide: SmartServiceInstanceService, useValue: {
                    getInstances: jasmine.createSpy('getInstances').and.callFake((options: { releaseName?: string }) => of({
                        instances: all.filter((i) => !options.releaseName || i.release_id === 'rel-heating'),
                        total: 3,
                    })),
                    getInstance: (id: string) => of(all.find((i) => i.id === id) ?? null),
                } },
            ],
        })
            .overrideComponent(HeatingScheduleEditComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();

        fixture = TestBed.createComponent(HeatingScheduleEditComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('offers only the instances of the release Heizungssteuerung, one page at a time', () => {
        const instances = TestBed.inject(SmartServiceInstanceService);
        component.instanceSource.page('', 100, 0).subscribe((page) => {
            expect(page.items.map((i) => i.id)).toEqual(['i-1', 'i-2']);
        });
        expect(instances.getInstances).toHaveBeenCalledWith(jasmine.objectContaining({ releaseName: HEATING_RELEASE_NAME, limit: 100, offset: 0 }));
        expect(component.hasInstances).toBeTrue();
    });

    it('preselects the instance stored in the widget properties', () => {
        expect(component.ready).toBeTrue();
        expect(component.form.controls.instance.value?.id).toBe('i-2');
    });

    it('leaves the select empty when the stored instance belongs to another release', () => {
        const instances = TestBed.inject(SmartServiceInstanceService);
        storedId = 'i-3';
        component.ngOnInit();
        expect(instances.getInstances).toHaveBeenCalledWith(jasmine.objectContaining({ releaseName: HEATING_RELEASE_NAME, search: 'Instance i-3' }));
        expect(component.ready).toBeTrue();
        expect(component.form.controls.instance.value).toBeNull();
    });
});
