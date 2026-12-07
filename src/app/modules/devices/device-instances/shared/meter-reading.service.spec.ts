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
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { of } from 'rxjs';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { DeviceTypeInteractionEnum } from '../../../metadata/device-types-overview/shared/device-type.model';
import { LOAD_BACKOFF_MS, MeterReadingService } from './meter-reading.service';

describe('MeterReadingService', () => {
    let deviceTypeService: Spy<DeviceTypeService>;
    let service: MeterReadingService;
    let now: number;

    const variable = (name: string, functionId: string, type = 'https://schema.org/Float') =>
        ({ name, type, function_id: functionId, aspect_ids: ['aspect:consumption'], characteristic_id: 'char:m3', is_void: false, serialization_options: [] });
    const content = (cv: unknown) => ({ id: 'c', content_variable: cv, content_variable_raw: '', serialization: 'json', protocol_segment_id: 's' });
    const meter = {
        id: 'dt1',
        services: [
            { id: 'read', name: 'read', interaction: DeviceTypeInteractionEnum.Event, inputs: [], outputs: [content(variable('Value', 'get-volume'))] },
            { id: 'set', name: 'set', attributes: [{ key: 'senergy/meter-reading', value: 'true', origin: 'x' }], interaction: DeviceTypeInteractionEnum.Request, inputs: [content(variable('value', 'set-volume'))], outputs: [] },
        ],
    };
    const functions = (prefix: string) => [{ id: prefix + '-volume', name: prefix, display_name: prefix, description: '', rdf_type: '', concept_id: 'concept:volume' }];

    beforeEach(() => {
        now = 1000000;
        spyOn(Date, 'now').and.callFake(() => now);
        deviceTypeService = createSpyFromClass(DeviceTypeService);
        deviceTypeService.userHasReadAuthorization.and.returnValue(true);
        deviceTypeService.getDeviceTypeListByIds.and.returnValue(of([meter] as never));
        deviceTypeService.getMeasuringFunctions.and.returnValue(of(functions('get') as never));
        deviceTypeService.getControllingFunctions.and.returnValue(of(functions('set') as never));
        deviceTypeService.getLeafCharacteristics.and.returnValue(of([{ id: 'char:m3', name: 'm3', display_unit: 'm³' }] as never));
        deviceTypeService.getValuePathsAndContentVariables.and.callFake(root => [{ path: root.name ?? '', contentVariable: root }] as never);
        TestBed.configureTestingModule({ providers: [{ provide: DeviceTypeService, useValue: deviceTypeService }] });
        service = TestBed.inject(MeterReadingService);
    });

    const load = (ids: string[]) => {
        let result: Map<string, unknown[]> | undefined;
        service.settersOfTypes(ids).subscribe(r => result = r);
        return result;
    };

    it('finds the setter of a device type and loads each device type once, with one batch request', () => {
        expect(load(['dt1', 'dt1'])?.get('dt1')?.length).toBe(1);
        expect(load(['dt1'])?.get('dt1')?.length).toBe(1);

        expect(deviceTypeService.getDeviceTypeListByIds).toHaveBeenCalledOnceWith(['dt1']);
        expect(deviceTypeService.getMeasuringFunctions).toHaveBeenCalledTimes(1);
    });

    it('does not cache a result computed from incomplete metadata, but waits out the back-off before asking again', () => {
        deviceTypeService.getControllingFunctions.and.returnValue(of([] as never));
        expect(load(['dt1'])?.get('dt1')).toEqual([]);
        expect(load(['dt1'])?.get('dt1')).toEqual([]);
        expect(deviceTypeService.getDeviceTypeListByIds).toHaveBeenCalledTimes(1);

        now += LOAD_BACKOFF_MS + 1;
        deviceTypeService.getControllingFunctions.and.returnValue(of(functions('set') as never));
        expect(load(['dt1'])?.get('dt1')?.length).toBe(1);
        expect(deviceTypeService.getDeviceTypeListByIds).toHaveBeenCalledTimes(2);
        expect(deviceTypeService.getMeasuringFunctions).toHaveBeenCalledTimes(2);
    });

    it('does not ask again within the back-off after the device type request failed, and does afterwards', () => {
        deviceTypeService.getDeviceTypeListByIds.and.returnValue(of([] as never));
        load(['dt1']);
        load(['dt1']);
        expect(deviceTypeService.getDeviceTypeListByIds).toHaveBeenCalledTimes(1);

        now += LOAD_BACKOFF_MS + 1;
        load(['dt1']);
        expect(deviceTypeService.getDeviceTypeListByIds).toHaveBeenCalledTimes(2);
    });

    it('requests nothing without the right to read device types', () => {
        deviceTypeService.userHasReadAuthorization.and.returnValue(false);

        expect(load(['dt1'])?.get('dt1') ?? []).toEqual([]);
        expect(deviceTypeService.getDeviceTypeListByIds).not.toHaveBeenCalled();
        expect(deviceTypeService.getMeasuringFunctions).not.toHaveBeenCalled();
    });
});
