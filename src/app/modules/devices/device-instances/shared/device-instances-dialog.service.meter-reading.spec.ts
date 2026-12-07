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

import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { ConceptsService } from '../../../metadata/concepts/shared/concepts.service';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { ResponsiveService } from '../../../../core/services/responsive.service';
import { DeviceInstancesMeterReadingDialogComponent } from '../dialogs/device-instances-meter-reading-dialog.component';
import { DeviceInstanceModel } from './device-instances.model';
import { DeviceInstancesDialogService } from './device-instances-dialog.service';
import { DeviceInstancesService } from './device-instances.service';
import { MeterReadingService } from './meter-reading.service';

describe('DeviceInstancesDialogService meter reading dialog', () => {
    let dialog: jasmine.SpyObj<MatDialog>;
    let snackBar: jasmine.SpyObj<MatSnackBar>;
    let settersOfType: jasmine.Spy;
    let alias: string;
    let service: DeviceInstancesDialogService;

    const device = { id: 'urn:device:1', device_type_id: 'dt1', permissions: { execute: true } } as unknown as DeviceInstanceModel;
    const setters = [{ setService: { id: 'set' } }];

    beforeEach(() => {
        alias = 'lg';
        dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
        dialog.open.and.returnValue({ afterClosed: () => of(undefined) } as never);
        snackBar = jasmine.createSpyObj<MatSnackBar>('MatSnackBar', ['open']);
        settersOfType = jasmine.createSpy('settersOfType').and.returnValue(of(setters));
        TestBed.configureTestingModule({
            providers: [
                { provide: MatDialog, useValue: dialog },
                { provide: MatSnackBar, useValue: snackBar },
                { provide: DeviceTypeService, useValue: {} },
                { provide: ConceptsService, useValue: {} },
                { provide: DeviceInstancesService, useValue: {} },
                { provide: MeterReadingService, useValue: { settersOfType } },
                { provide: ResponsiveService, useValue: { getActiveMqAlias: () => alias } },
            ],
        });
        service = TestBed.inject(DeviceInstancesDialogService);
    });

    function open(target: DeviceInstanceModel): boolean | undefined {
        let result: boolean | undefined;
        service.openMeterReadingDialog(target).subscribe(r => result = r);
        return result;
    }

    it('tells the user and opens nothing without the right to execute', () => {
        expect(open({ ...device, permissions: { execute: false } } as DeviceInstanceModel)).toBeFalse();

        expect(snackBar.open.calls.mostRecent().args[0]).toBe('You may not send commands to this device.');
        expect(settersOfType).not.toHaveBeenCalled();
        expect(dialog.open).not.toHaveBeenCalled();
    });

    it('tells the user and opens nothing for a device type without a setter', () => {
        settersOfType.and.returnValue(of([]));

        expect(open(device)).toBeFalse();
        expect(snackBar.open.calls.mostRecent().args[0]).toBe('This device has no meter reading that can be set.');
        expect(dialog.open).not.toHaveBeenCalled();
    });

    it('opens the dialog with the device and its setters, of dialog size on a large screen', () => {
        expect(open(device)).toBeTrue();

        const [component, config] = dialog.open.calls.mostRecent().args as [unknown, { data: unknown; width: string; maxWidth: string }];
        expect(component).toBe(DeviceInstancesMeterReadingDialogComponent);
        expect(config.data).toEqual({ device, setters });
        expect(config.width).toBe('400px');
    });

    it('opens it full screen on a handset', () => {
        alias = 'xs';
        open(device);

        const config = dialog.open.calls.mostRecent().args[1] as { width: string; maxWidth: string; height: string };
        expect([config.width, config.maxWidth, config.height]).toEqual(['100vw', '100vw', '100%']);
    });
});
