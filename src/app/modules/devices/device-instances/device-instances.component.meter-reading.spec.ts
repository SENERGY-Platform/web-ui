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

import { discardPeriodicTasks, fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';

import { DeviceInstancesComponent } from './device-instances.component';
import { DeviceInstancesDialogService } from './shared/device-instances-dialog.service';
import { DeviceInstancesService } from './shared/device-instances.service';
import { MeterReadingService } from './shared/meter-reading.service';
import { KeepPageInRangeDirective } from '../../../core/directives/keep-page-in-range.directive';
import { DialogsService } from '../../../core/services/dialogs.service';
import { ExportDataService } from '../../../widgets/shared/export-data.service';
import { DeviceTypeService } from '../../metadata/device-types-overview/shared/device-type.service';
import { PermissionsDialogService } from '../../permissions/shared/permissions-dialog.service';
import { PermissionsService } from '../../permissions/shared/permissions.service';

describe('DeviceInstancesComponent meter reading', () => {
    let getDeviceInstance: jasmine.Spy;
    let getDeviceInstances: jasmine.Spy;
    let openMeterReadingDialog: jasmine.Spy;
    const listed = { id: 'urn:device:1', device_type_id: 'dt1', permissions: { execute: true }, owner_id: 'o', shared: false };
    const other = { id: 'urn:device:2', device_type_id: 'dt2', permissions: { execute: true }, owner_id: 'o', shared: false };
    const noRight = { id: 'urn:device:3', device_type_id: 'dt1', permissions: { execute: false }, owner_id: 'o', shared: false };

    /** A service without rights and without answers, apart from the given methods. */
    const stub = (methods: { [name: string]: unknown } = {}) =>
        new Proxy({}, { get: (_target, name: string) => (name === 'then' ? undefined : (methods[name] ?? (() => false))) });

    beforeEach(() => {
        localStorage.removeItem('PreferencesService/pageSize');
        getDeviceInstances = jasmine.createSpy('getDeviceInstances').and.returnValue(of({ result: [listed, noRight], total: 2 }));
        getDeviceInstance = jasmine.createSpy('getDeviceInstance').and.callFake((id: string) => of([listed, other].find(d => d.id === id) ?? null));
        openMeterReadingDialog = jasmine.createSpy('openMeterReadingDialog').and.returnValue(of(true));
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            imports: [DeviceInstancesComponent, NoopAnimationsModule, MatDialogModule, MatSnackBarModule, MatMenuModule, MatTableModule, MatSortModule, MatPaginatorModule, KeepPageInRangeDirective],
            providers: [
                provideRouter([]),
                { provide: DeviceInstancesService, useValue: stub({ getDeviceInstances, getDeviceInstance }) },
                { provide: DeviceInstancesDialogService, useValue: stub({ openMeterReadingDialog }) },
                { provide: PermissionsDialogService, useValue: stub() },
                { provide: DialogsService, useValue: stub() },
                { provide: DeviceTypeService, useValue: stub({ userHasReadAuthorization: () => true }) },
                { provide: ExportDataService, useValue: stub() },
                { provide: PermissionsService, useValue: stub() },
                { provide: MeterReadingService, useValue: { settersOfTypes: () => of(new Map([['dt1', [{}]], ['dt2', []]])) } },
            ],
        });
    });

    function open(url: string) {
        const router = TestBed.inject(Router);
        router.navigateByUrl(url);
        tick();
        const fixture = TestBed.createComponent(DeviceInstancesComponent);
        fixture.detectChanges();
        tick(400);
        fixture.detectChanges();
        tick(400);
        discardPeriodicTasks();
        flush();
        return { fixture, router };
    }

    it('offers the item only for a device type with a setter and with the right to execute', fakeAsync(() => {
        const { fixture } = open('/');
        const component = fixture.componentInstance;

        expect(component.canSetMeterReading(listed as never)).toBeTrue();
        expect(component.canSetMeterReading(noRight as never)).toBeFalse();
        expect(component.canSetMeterReading(other as never)).toBeFalse();
    }));

    it('opens the dialog for set-reading when the page is opened and removes the parameter afterwards', fakeAsync(() => {
        const { router } = open('/?set-reading=urn:device:1&page=0');

        // the list has not answered when the page opens, so the device is fetched
        expect(getDeviceInstance).toHaveBeenCalledOnceWith('urn:device:1');
        expect(openMeterReadingDialog).toHaveBeenCalledOnceWith(listed);
        expect(router.url).toContain('page=0');
        // writing the parameter away is no filter change, so the list is not loaded again
        expect(getDeviceInstances).toHaveBeenCalledTimes(1);
        expect(router.url).not.toContain('set-reading');
    }));

    it('opens the dialog for another device than the listed ones', fakeAsync(() => {
        const { router } = open('/?set-reading=urn:device:2');

        expect(getDeviceInstance).toHaveBeenCalledOnceWith('urn:device:2');
        expect(openMeterReadingDialog).toHaveBeenCalledOnceWith(other);
        expect(router.url).not.toContain('set-reading');
    }));

    it('drops the parameter when the device does not exist', fakeAsync(() => {
        const { router } = open('/?set-reading=urn:device:9');

        expect(openMeterReadingDialog).not.toHaveBeenCalled();
        expect(router.url).not.toContain('set-reading');
    }));
});
