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
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { of } from 'rxjs';
import { DialogsService } from 'src/app/core/services/dialogs.service';
import { ErrorHandlerService } from 'src/app/core/services/error-handler.service';
import { DeviceInstanceModel } from '../../devices/device-instances/shared/device-instances.model';
import { DeviceInstancesService } from '../../devices/device-instances/shared/device-instances.service';
import { LocationModel } from '../../devices/locations/shared/locations.model';
import { LocationsService } from '../../devices/locations/shared/locations.service';
import { ReportMapDialogComponent } from './report-map-dialog.component';

const device = (id: string, attributes: DeviceInstanceModel['attributes']): DeviceInstanceModel =>
    ({ id, name: id, display_name: id, attributes } as DeviceInstanceModel);

describe('ReportMapDialogComponent', () => {
    let fixture: ComponentFixture<ReportMapDialogComponent>;
    let component: ReportMapDialogComponent;
    let locations: Spy<LocationsService>;
    let devices: Spy<DeviceInstancesService>;
    let dialogRef: Spy<MatDialogRef<ReportMapDialogComponent>>;
    let dialogs: Spy<DialogsService>;
    const location: LocationModel = { id: 'loc', name: 'Plant', description: '', image: '', device_ids: ['a', 'b', 'c'], device_group_ids: [] };

    beforeEach(() => {
        locations = createSpyFromClass<LocationsService>(LocationsService);
        devices = createSpyFromClass<DeviceInstancesService>(DeviceInstancesService);
        dialogRef = createSpyFromClass<MatDialogRef<ReportMapDialogComponent>>(MatDialogRef);
        dialogs = createSpyFromClass<DialogsService>(DialogsService);
        dialogs.openConfirmDialog.and.returnValue({ afterClosed: () => of(false) } as MatDialogRef<unknown, boolean>);
        locations.userHasUpdateAuthorization.and.returnValue(true);
        devices.userHasUpdateAttributesAuthorization.and.returnValue(true);
        locations.getLocations.and.returnValue(of({ result: [], total: 0 }));
        locations.getLocation.and.returnValue(of(location));
        locations.updateLocation.and.returnValue(of(location));
        devices.getDeviceInstances.and.callFake((options: { locationId?: string }) => of({
            total: 0,
            result: options.locationId !== undefined
                ? [
                    device('a', [{ key: 'maintenance/map-position', value: '0.25,0.5', origin: 'web-ui' }]),
                    device('b', [{ key: 'maintenance/map-position', value: 'not json', origin: 'web-ui' }]),
                    device('c', undefined),
                ]
                : [
                    device('a', [{ key: 'maintenance/map-position', value: '0.25,0.5', origin: 'web-ui' }]),
                    device('gone', [{ key: 'maintenance/map-position', value: '0.1,0.1', origin: 'web-ui' }]),
                ],
        }));
        devices.getDeviceInstance.and.callFake((id: string) => of(device(id, [
            { key: 'maintenance/map-position', value: '0.9,0.9', origin: 'web-ui' },
            { key: 'other', value: 'kept', origin: 'web-ui' },
            { key: 'offline', value: 'x', origin: 'shared' },
        ])));
        devices.updateDeviceInstanceAttributesOfOrigin.and.returnValue(of({} as DeviceInstanceModel));

        TestBed.configureTestingModule({
            imports: [ReportMapDialogComponent],
            providers: [
                { provide: LocationsService, useValue: locations },
                { provide: DeviceInstancesService, useValue: devices },
                { provide: MatDialogRef, useValue: dialogRef },
                { provide: MatDialog, useValue: createSpyFromClass<MatDialog>(MatDialog) },
                { provide: DialogsService, useValue: dialogs },
                { provide: ErrorHandlerService, useValue: createSpyFromClass<ErrorHandlerService>(ErrorHandlerService) },
            ],
        });
        fixture = TestBed.createComponent(ReportMapDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        component.locationControl.setValue('loc');
    });

    const atLocation = (result: DeviceInstanceModel[], elsewhere: DeviceInstanceModel[] = []) =>
        devices.getDeviceInstances.and.callFake((options: { locationId?: string }) =>
            of({ total: 0, result: options.locationId !== undefined ? result : elsewhere }));

    it('sorts the devices of the location and finds the left-over placement', () => {
        expect(component.placed.map(d => d.id)).toEqual(['a']);
        expect(component.unplaced.map(d => d.id)).toEqual(['b', 'c']);
        expect(component.orphans.map(d => d.id)).toEqual(['gone']);
    });

    it('shows a device with an unreadable position as not placed and says so', () => {
        expect(component.unreadableCount).toBe(1);
        expect(component.unplaced.find(d => d.id === 'b')?.unreadable).toBeTrue();
        expect(component.dirty).toBeFalse();
    });

    it('writes only the changed devices, to the own origin, keeping its other attributes', () => {
        component.removePosition(component.orphans[0]);
        component.save();

        expect(devices.updateDeviceInstanceAttributesOfOrigin).toHaveBeenCalledTimes(1);
        expect(devices.updateDeviceInstanceAttributesOfOrigin).toHaveBeenCalledWith('gone', [{ key: 'other', value: 'kept', origin: 'web-ui' }], 'web-ui');
        expect(locations.updateLocation).not.toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledWith(true);
    });

    it('stays open when a write fails', () => {
        devices.updateDeviceInstanceAttributesOfOrigin.and.returnValue(of(null));
        component.removePosition(component.orphans[0]);
        component.save();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('does not offer the devices of the location for removal when their query answers empty', () => {
        atLocation([], [
            device('a', [{ key: 'maintenance/map-position', value: '0.25,0.5', origin: 'web-ui' }]),
            device('gone', [{ key: 'maintenance/map-position', value: '0.1,0.1', origin: 'web-ui' }]),
        ]);
        component.locationControl.setValue('loc-empty');

        // 'a' is one of the device_ids of the location, so it is placed and not a left-over
        expect(component.placed.map(d => d.id)).toEqual(['a']);
        expect(component.orphans.map(d => d.id)).toEqual(['gone']);
    });

    it('writes the image with the device list the location has now, not the one from when it was opened', () => {
        const withImage: LocationModel = { ...location, image: 'data:image/png;base64,AA' };
        locations.getLocation.and.returnValue(of(withImage));
        atLocation([]);
        component.locationControl.setValue('loc-with-image');

        locations.getLocation.and.returnValue(of({ ...withImage, device_ids: ['a', 'b', 'c', 'd'] }));
        component.removeImage();
        component.save();

        expect(locations.updateLocation).toHaveBeenCalledWith(jasmine.objectContaining({ image: '', device_ids: ['a', 'b', 'c', 'd'] }));
    });

    it('marks a position another app set and leaves it unwritten', () => {
        atLocation([device('f', [{ key: 'maintenance/map-position', value: '0.3,0.3', origin: 'other-app' }])]);
        component.locationControl.setValue('loc-foreign');

        expect(component.placed[0].foreign).toBeTrue();
        component.removePosition(component.placed[0]);
        expect(component.dirty).toBeFalse();
    });

    it('asks before a switch discards what is not saved', () => {
        component.removePosition(component.placed[0]);

        component.locationControl.setValue('other');

        expect(dialogs.openConfirmDialog).toHaveBeenCalled();
        expect(component.locationControl.value).toBe('loc');
    });
});
