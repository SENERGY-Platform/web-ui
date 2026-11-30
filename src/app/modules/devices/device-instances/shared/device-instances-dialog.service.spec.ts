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
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { of, Subject } from 'rxjs';
import { ConceptsService } from '../../../metadata/concepts/shared/concepts.service';
import { environment } from '../../../../../environments/environment';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { DeviceInstancesServiceDialogComponent } from '../dialogs/device-instances-service-dialog.component';
import { DeviceInstanceModel } from './device-instances.model';
import { DeviceInstancesDialogService } from './device-instances-dialog.service';
import { DeviceInstancesService } from './device-instances.service';

describe('DeviceInstancesDialogService data dialog', () => {
    let deviceTypeService: Spy<DeviceTypeService>;
    let conceptsService: Spy<ConceptsService>;
    let dialog: jasmine.SpyObj<MatDialog>;
    let afterClosed: Subject<unknown>;
    let service: DeviceInstancesDialogService;

    const device = { id: 'urn:device:1', device_type_id: 'dt1' } as unknown as DeviceInstanceModel;
    const deviceType = {
        id: 'dt1',
        services: [
            { id: 'urn:service:a', name: 'Energy', outputs: [{ content_variable: { name: 'a' } }] },
            { id: 'urn:service:b', name: 'Status', outputs: [] },
        ],
    };

    beforeEach(() => {
        deviceTypeService = createSpyFromClass(DeviceTypeService);
        deviceTypeService.getMeasuringFunctions.and.returnValue(of([{ id: 'f1', display_name: 'Get energy' }] as never));
        deviceTypeService.getAspectNodesWithMeasuringFunction.and.returnValue(of([{ id: 'a1', name: 'Air' }] as never));
        deviceTypeService.getLeafCharacteristics.and.returnValue(of([{ id: 'c1', name: 'kWh', display_unit: 'kWh' }] as never));
        deviceTypeService.getDeviceType.and.returnValue(of(deviceType as never));
        deviceTypeService.getProtocols.and.returnValue(of([] as never));
        conceptsService = createSpyFromClass(ConceptsService);
        conceptsService.getConceptsWithCharacteristics.and.returnValue(of({ result: [], total: 0 } as never));
        deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
            { path: 'value.total', contentVariable: { function_id: 'f1', characteristic_id: 'c1', aspect_ids: ['a1'] } },
            { path: 'value.power', contentVariable: { function_id: 'f1' } },
        ] as never);
        afterClosed = new Subject();
        dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
        dialog.open.and.returnValue({ afterClosed: () => afterClosed } as never);
        TestBed.configureTestingModule({
            providers: [
                { provide: MatDialog, useValue: dialog },
                { provide: DeviceTypeService, useValue: deviceTypeService },
                { provide: ConceptsService, useValue: conceptsService },
                { provide: MatSnackBar, useValue: {} },
                { provide: DeviceInstancesService, useValue: {} },
            ],
        });
        service = TestBed.inject(DeviceInstancesDialogService);
    });

    it('builds one last-value request element per output path of every service', () => {
        service.openDeviceServiceDialog(device);

        const config = dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> };
        expect(dialog.open.calls.mostRecent().args[0]).toBe(DeviceInstancesServiceDialogComponent);
        expect(config.data['lastValueElements']).toEqual([
            { deviceId: 'urn:device:1', serviceId: 'urn:service:a', columnName: 'value.total' },
            { deviceId: 'urn:device:1', serviceId: 'urn:service:a', columnName: 'value.power' },
        ]);
        expect(config.data['serviceOutputCounts']).toEqual([2, 0]);
        expect(config.data['descriptions']).toEqual([['Air, Get energy, kWh', 'Get energy'], []]);
        expect(config.data['units']).toEqual([['kWh', ''], []]);
    });

    it('marks the paths whose content variable has an aspect, from the data it loads anyway', () => {
        service.openDeviceServiceDialog(device);

        const config = dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> };
        expect(config.data['valueMeta']).toEqual([[
            { hasAspect: true, aspectName: 'Air', characteristicName: 'kWh', functionName: 'Get energy', isTimestamp: false },
            { hasAspect: false, aspectName: '', characteristicName: '', functionName: 'Get energy', isTimestamp: false },
        ], []]);
    });

    it('names a value by its function without the Get- prefix, and marks timestamp characteristics', () => {
        deviceTypeService.getMeasuringFunctions.and.returnValue(of([
            { id: 'f1', name: 'Get-Temperature', display_name: 'Get-Temperature' }, { id: 'f2', name: 'Get-Datetime', display_name: 'Timestamp' },
        ] as never));
        deviceTypeService.getLeafCharacteristics.and.returnValue(of([{ id: 'c1', name: 'Timestamp (Unix Milliseconds)', display_unit: '' }] as never));
        deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
            { path: 'm.temperature', contentVariable: { function_id: 'f1', aspect_ids: ['a1'] } },
            { path: 'm.timestamp', contentVariable: { function_id: 'f2', characteristic_id: 'c1', aspect_ids: ['a1'] } },
        ] as never);
        service.openDeviceServiceDialog(device);

        const meta = (dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data['valueMeta'] as { functionName: string; isTimestamp: boolean }[][];
        expect(meta[0].map(m => [m.functionName, m.isTimestamp])).toEqual([['Temperature', false], ['Timestamp', true]]);
    });

    it('treats the deprecated aspect_id alone as an aspect', () => {
        deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
            { path: 'v', contentVariable: { aspect_id: 'a1' } },
        ] as never);
        service.openDeviceServiceDialog(device);

        const config = dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> };
        expect((config.data['valueMeta'] as { hasAspect: boolean }[][])[0][0].hasAspect).toBeTrue();
    });

    it('loads the functions, aspects, characteristics and the device type once each, and nothing else', () => {
        service.openDeviceServiceDialog(device);

        expect(deviceTypeService.getMeasuringFunctions).toHaveBeenCalledTimes(1);
        expect(deviceTypeService.getAspectNodesWithMeasuringFunction).toHaveBeenCalledTimes(1);
        expect(deviceTypeService.getLeafCharacteristics).toHaveBeenCalledTimes(1);
        expect(deviceTypeService.getDeviceType).toHaveBeenCalledOnceWith('dt1');
    });

    it('offers Edit in the dialog only with a callback, and calls it when the dialog closes with edit', () => {
        const onEdit = jasmine.createSpy('onEdit');
        service.openDeviceServiceDialog(device, onEdit);
        expect((dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data['canEdit']).toBeTrue();

        afterClosed.next(undefined);
        expect(onEdit).not.toHaveBeenCalled();
        afterClosed.next('edit');
        expect(onEdit).toHaveBeenCalledTimes(1);

        service.openDeviceServiceDialog(device);
        expect((dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data['canEdit']).toBeFalse();
    });

    describe('conversion to the base characteristic', () => {
        const conversionData = () => (dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data['conversions'] as ({ from: string; to: string; unit: string; extensions: unknown[] } | undefined)[][];
        const concept = (extra: object = {}) => ({
            id: 'concept1',
            base_characteristic_id: 'c-base',
            conversions: [{ from: 'c-fahrenheit', to: 'c-base', distance: 1, formula: 'x', placeholder: 'x' }],
            characteristics: [{ id: 'c-base', display_unit: '°C' }, { id: 'c-fahrenheit', display_unit: '°F' }],
            ...extra,
        });

        beforeEach(() => {
            deviceTypeService.getMeasuringFunctions.and.returnValue(of([
                { id: 'f1', display_name: 'Get-Temperature', concept_id: 'concept1' },
                { id: 'f2', display_name: 'Get-Count' },
            ] as never));
        });

        it('asks for no concepts when no function has a concept id', () => {
            deviceTypeService.getMeasuringFunctions.and.returnValue(of([{ id: 'f1', display_name: 'Get energy' }] as never));
            deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
                { path: 'v', contentVariable: { function_id: 'f1', characteristic_id: 'c1' } },
            ] as never);
            service.openDeviceServiceDialog(device);

            expect(conceptsService.getConceptsWithCharacteristics).not.toHaveBeenCalled();
            expect(dialog.open).toHaveBeenCalledTimes(1);
            expect(conversionData()).toEqual([[undefined], []]);
        });

        it('asks once for the distinct concepts of the functions', () => {
            deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
                { path: 'a', contentVariable: { function_id: 'f1', characteristic_id: 'c-fahrenheit' } },
                { path: 'b', contentVariable: { function_id: 'f1', characteristic_id: 'c-base' } },
            ] as never);
            conceptsService.getConceptsWithCharacteristics.and.returnValue(of({ result: [concept()], total: 1 } as never));
            service.openDeviceServiceDialog(device);

            expect(conceptsService.getConceptsWithCharacteristics).toHaveBeenCalledOnceWith({ ids: ['concept1'], limit: 1 });
        });

        it('converts only where the characteristic differs from the base characteristic, and takes the unit from the base characteristic', () => {
            deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
                { path: 'a', contentVariable: { function_id: 'f1', characteristic_id: 'c-fahrenheit' } },
                { path: 'b', contentVariable: { function_id: 'f1', characteristic_id: 'c-base' } },
                { path: 'c', contentVariable: { function_id: 'f2', characteristic_id: 'c-fahrenheit' } },
                { path: 'd', contentVariable: { function_id: 'f1' } },
            ] as never);
            conceptsService.getConceptsWithCharacteristics.and.returnValue(of({ result: [concept()], total: 1 } as never));
            service.openDeviceServiceDialog(device);

            const [first] = conversionData();
            expect(first[0]).toEqual({ from: 'c-fahrenheit', to: 'c-base', unit: '°C', extensions: concept().conversions });
            expect(first[1]).toBeUndefined(); // already the base characteristic
            expect(first[2]).toBeUndefined(); // function without a concept
            expect(first[3]).toBeUndefined(); // no characteristic to convert from
        });

        it('shows the raw value when the concept is not found or has no base characteristic', () => {
            deviceTypeService.getValuePathsAndContentVariables.and.returnValue([
                { path: 'a', contentVariable: { function_id: 'f1', characteristic_id: 'c-fahrenheit' } },
            ] as never);
            conceptsService.getConceptsWithCharacteristics.and.returnValue(of({ result: [], total: 0 } as never));
            service.openDeviceServiceDialog(device);
            expect(conversionData()[0][0]).toBeUndefined();

            conceptsService.getConceptsWithCharacteristics.and.returnValue(of({ result: [concept({ base_characteristic_id: '' })], total: 1 } as never));
            service.openDeviceServiceDialog(device);
            expect(conversionData()[0][0]).toBeUndefined();
        });
    });

    describe('live values', () => {
        const originalUrl = environment.deviceEventsMqttUrl;
        afterEach(() => environment.deviceEventsMqttUrl = originalUrl);

        it('loads no protocols and passes none without a broker URL', () => {
            environment.deviceEventsMqttUrl = '';
            service.openDeviceServiceDialog(device);

            expect(deviceTypeService.getProtocols).not.toHaveBeenCalled();
            expect((dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data['protocols']).toEqual([]);
        });

        it('passes the protocols of the services and the value paths per output', () => {
            environment.deviceEventsMqttUrl = 'wss://broker.example/mqtt';
            deviceTypeService.getDeviceType.and.returnValue(of({ ...deviceType, services: [{ ...deviceType.services[0], protocol_id: 'p1' }, deviceType.services[1]] } as never));
            deviceTypeService.getProtocols.and.returnValue(of([{ id: 'p1', protocol_segments: [] }, { id: 'p2', protocol_segments: [] }] as never));
            service.openDeviceServiceDialog(device);

            const data = (dialog.open.calls.mostRecent().args[1] as { data: Record<string, unknown> }).data;
            expect(deviceTypeService.getProtocols).toHaveBeenCalledTimes(1);
            expect(data['protocols']).toEqual([{ id: 'p1', protocol_segments: [] }] as never);
            expect(data['outputPaths']).toEqual([[['value.total', 'value.power']], []]);
        });
    });
});
