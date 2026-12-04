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

import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { Map as OlMap, View } from 'ol';
import TileLayer from 'ol/layer/Tile';
import { useGeographic } from 'ol/proj';
import { of } from 'rxjs';
import { DialogsService } from 'src/app/core/services/dialogs.service';
import { ErrorHandlerService } from 'src/app/core/services/error-handler.service';
import { PhotonService } from 'src/app/core/services/photon.service';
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
    let photon: Spy<PhotonService>;
    const location: LocationModel = { id: 'loc', name: 'Plant', description: '', image: '', device_ids: ['a', 'b', 'c'], device_group_ids: [] };

    beforeEach(() => {
        locations = createSpyFromClass<LocationsService>(LocationsService);
        devices = createSpyFromClass<DeviceInstancesService>(DeviceInstancesService);
        dialogRef = createSpyFromClass<MatDialogRef<ReportMapDialogComponent>>(MatDialogRef);
        dialogs = createSpyFromClass<DialogsService>(DialogsService);
        photon = createSpyFromClass<PhotonService>(PhotonService);
        photon.search.and.returnValue(of([]));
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
                { provide: PhotonService, useValue: photon },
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

    describe('address search', () => {
        // a map without layers, the basemap would be fetched from basemap.de
        const sectionMap = () => {
            useGeographic();
            return new OlMap({ view: new View({ center: [12.38, 51.34], zoom: 5 }), controls: [] });
        };
        const openSelection = () => {
            component.sectionMap = sectionMap();
            component.selectingSection = true;
            fixture.detectChanges();
        };
        const searchInput = () => (fixture.nativeElement as HTMLElement).querySelector('input[placeholder], mat-form-field input');

        it('shows no search field without the right to search', () => {
            component.maySearchSection = false;
            openSelection();

            expect(searchInput()).toBeNull();
        });

        it('shows the search field with the right to search, while a section is selected', () => {
            component.maySearchSection = true;
            component.sectionMap = sectionMap();
            expect(searchInput()).toBeNull();

            component.selectingSection = true;
            fixture.detectChanges();

            expect(searchInput()).not.toBeNull();
        });

        it('does not search for fewer than three characters', fakeAsync(() => {
            component.sectionSearch.setValue('Le');
            tick(300);

            expect(photon.search).not.toHaveBeenCalled();
        }));

        it('searches from three characters on', fakeAsync(() => {
            const hit = { label: 'Leipzig', lon: 12.37, lat: 51.34 };
            photon.search.and.returnValue(of([hit]));

            component.sectionSearch.setValue('Lei');
            tick(300);

            expect(photon.search).toHaveBeenCalledWith('Lei');
            expect(component.sectionHits).toEqual([hit]);
        }));

        it('centers a found address and zooms to where buildings show', () => {
            component.sectionMap = sectionMap();

            component.showHit({ label: 'Augustusplatz 10, 04109 Leipzig', lon: 12.381, lat: 51.339 });

            const view = component.sectionMap.getView();
            expect(view.getCenter()![0]).toBeCloseTo(12.381, 6);
            expect(view.getCenter()![1]).toBeCloseTo(51.339, 6);
            expect(view.getZoom()).toBe(18);
        });

        it('shows a found area as a whole', () => {
            component.sectionMap = sectionMap();

            component.showHit({ label: 'Leipzig', lon: 12.37, lat: 51.34, extent: [12.23, 51.23, 12.54, 51.45] });

            // fit() lands exactly on the extent, up to rounding
            const [west, south, east, north] = component.sectionMap.getView().calculateExtent([100, 100]);
            expect(west).toBeLessThanOrEqual(12.23 + 1e-9);
            expect(south).toBeLessThanOrEqual(51.23 + 1e-9);
            expect(east).toBeGreaterThanOrEqual(12.54 - 1e-9);
            expect(north).toBeGreaterThanOrEqual(51.45 - 1e-9);
            expect(component.sectionMap.getView().getZoom()).toBeLessThan(18);
        });

        it('only moves the map, the image stays as it was', () => {
            component.sectionMap = sectionMap();
            component.selectingSection = true;
            const before = component.dirty;

            component.showHit({ label: 'Leipzig', lon: 12.37, lat: 51.34 });

            expect(component.selectingSection).toBeTrue();
            expect(component.dirty).toBe(before);
            expect(locations.updateLocation).not.toHaveBeenCalled();
        });
    });
    describe('background', () => {
        // a map without the basemap, which would be fetched from basemap.de, looking at Leipzig
        const openAt = (zoom: number) => {
            useGeographic();
            const map = new OlMap({ view: new View({ center: [12.37, 51.34], zoom }), controls: [] });
            map.setSize([800, 400]);
            component.sectionMap = map;
            component.selectingSection = true;
            fixture.detectChanges();
            return map;
        };
        const hint = () => (fixture.nativeElement as HTMLElement).querySelector('p.attribution')?.textContent;

        it('swaps the layers of the map and keeps its view', () => {
            const map = openAt(14);
            const stub = new TileLayer();
            map.addLayer(stub);
            (component as unknown as { backgroundLayers: unknown[] }).backgroundLayers = [stub];
            const center = map.getView().getCenter();

            component.setBackground('aerial');

            expect(map.getLayers().getLength()).toBe(17);
            expect(map.getLayers().getArray()).not.toContain(stub);
            expect(map.getView().getCenter()).toEqual(center);
            expect(map.getView().getZoom()).toBe(14);
        });

        it('shows the credit of the chosen background', () => {
            openAt(14);
            fixture.detectChanges();
            expect(hint()).toContain('basemap.de');

            component.setBackground('aerial');
            fixture.detectChanges();

            expect(hint()).toBe('© GeoSN, dl-de/by-2-0');
        });

        it('adds the credit of the overview when the section is zoomed out', () => {
            openAt(8);

            component.setBackground('aerial');

            expect(component.attribution).toContain('Copernicus');
        });

        it('offers the two backgrounds while a section is selected', () => {
            openAt(14);
            fixture.detectChanges();

            const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('mat-button-toggle')).map(b => b.textContent?.trim());
            expect(buttons).toEqual(['Map', 'Aerial']);
        });

        it('turns the view in steps and keeps where it looks', () => {
            const map = openAt(14);
            const center = map.getView().getCenter();

            component.rotateSection(15);
            component.rotateSection(15);

            expect(map.getView().getRotation()).toBeCloseTo(30 * Math.PI / 180, 6);
            expect(map.getView().getCenter()).toEqual(center);
            expect(map.getView().getZoom()).toBe(14);
        });

        it('turns back to north in one step', () => {
            const map = openAt(14);
            component.rotateSection(-15);

            component.rotateSection(0);

            expect(map.getView().getRotation()).toBe(0);
        });

        it('offers the way back to north only while the view is turned', () => {
            openAt(14);
            fixture.detectChanges();
            const north = () => (fixture.nativeElement as HTMLElement).querySelector('button[mattooltip="Back to north"]');
            expect(component.sectionRotated).toBeFalse();
            expect(north()).toBeNull();

            component.rotateSection(15);
            fixture.detectChanges();

            expect(component.sectionRotated).toBeTrue();
            expect(north()).not.toBeNull();
        });
    });
});
