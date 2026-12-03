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

import { TestBed } from '@angular/core/testing';

import { MatDialogModule } from '@angular/material/dialog';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DeviceInstancesService } from './device-instances.service';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { Attribute, DeviceInstanceModel, DeviceSelectablesFullModel } from './device-instances.model';

describe('DeviceInstancesService', () => {
    let service: DeviceInstancesService;
    beforeEach(() => {
        TestBed.configureTestingModule({schemas: [NO_ERRORS_SCHEMA],
    imports: [MatDialogModule, MatSnackBarModule],
    providers: [DeviceInstancesService, provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
});
        service = TestBed.inject(DeviceInstancesService);
    });

    it('should create', () => {
        expect(service).toBeTruthy();
    });

    it('test convertToShortId', () => {
        expect(service.convertToShortId('urn:infai:ses:device:6bd07b75-d7cc-4a1a-88db-ac93f61aa7b3')).toBe('a9B7ddfMShqI26yT9hqnsw');
        expect(function() {
            service.convertToShortId('6bd07b75-d7cc-4a1a-88db-ac93f61aa7b3');
        }).toThrowError('expected urn:infai:ses:device as prefix');
        expect(service.convertToShortId('')).toBe('');
        expect(service.convertToShortId(undefined)).toBe('');
    });

    describe('updateDeviceInstanceAttributesOfOrigin', () => {
        it('replaces only the attributes of the given origin', () => {
            const httpMock = TestBed.inject(HttpTestingController);
            const attributes: Attribute[] = [{ key: 'a', value: '1', origin: 'web-ui' }, { key: 'd', value: '2', origin: 'default' }];
            service.updateDeviceInstanceAttributesOfOrigin('urn:dev:1', attributes, 'web-ui').subscribe();
            const req = httpMock.expectOne(r => r.url.includes('/devices/'));
            expect(req.request.method).toBe('PUT');
            expect(req.request.url).toBe(environment.deviceRepoUrl + '/devices/urn%3Adev%3A1/attributes?update-only-same-origin-attributes=web-ui');
            expect(req.request.body).toEqual([{ key: 'a', value: '1', origin: 'web-ui' }]);
            req.flush({});
            httpMock.verify();
        });
    });

    describe('asks device-selection for selectables with the criteria in the body', () => {
        const criteria = [{ function_id: 'function-1', aspect_ids: ['aspect-1'] }];
        const url = environment.deviceSelectionUrl + '/v2/query/selectables';
        let httpMock: HttpTestingController;

        beforeEach(() => {
            httpMock = TestBed.inject(HttpTestingController);
        });

        afterEach(() => {
            httpMock.verify();
        });

        it('for devices only', () => {
            service.getDeviceSelections(criteria).subscribe();
            const req = httpMock.expectOne((r) => r.url === url);
            expect(req.request.method).toBe('POST');
            expect(req.request.body).toEqual(criteria);
            expect(req.request.params.keys()).toEqual(['include_devices']);
            expect(req.request.params.get('include_devices')).toBe('true');
            req.flush([]);
        });

        it('with groups and imports', () => {
            service.getDeviceSelectionsFull(criteria).subscribe();
            const req = httpMock.expectOne((r) => r.url === url);
            expect(req.request.method).toBe('POST');
            expect(req.request.body).toEqual(criteria);
            expect(req.request.params.get('include_devices')).toBe('true');
            expect(req.request.params.get('include_groups')).toBe('true');
            expect(req.request.params.get('include_imports')).toBe('true');
            req.flush([]);
        });

        it('turns the service path options into a map', () => {
            let result: DeviceSelectablesFullModel[] = [];
            service.getDeviceSelectionsFull(criteria, true, false).subscribe((r) => (result = r));
            const req = httpMock.expectOne((r) => r.url === url);
            expect(req.request.params.has('include_imports')).toBeFalse();
            req.flush([{ device: { id: 'device-1' }, servicePathOptions: { 'service-1': [{ path: 'a.b', characteristicId: 'c' }] } }]);
            const options = result[0].servicePathOptions;
            expect(options instanceof Map).toBeTrue();
            expect(options?.get('service-1') as unknown).toEqual([{ path: 'a.b', characteristicId: 'c' }]);
        });
    });

    describe('lists extended devices', () => {
        let httpMock: HttpTestingController;

        beforeEach(() => {
            httpMock = TestBed.inject(HttpTestingController);
        });

        afterEach(() => {
            httpMock.verify();
        });

        it('sorted by display_name when no order is given', () => {
            service.getDeviceInstances({limit: 100, offset: 0, searchText: 'x'}).subscribe();
            const req = httpMock.expectOne((r) => r.url === environment.deviceRepoUrl + '/extended-devices');
            expect(req.request.params.get('sort')).toBe('display_name');
            req.flush([]);
        });

        it('sorted by the given order', () => {
            service.getDeviceInstances({limit: 100, offset: 0, sortBy: 'name', sortDesc: true}).subscribe();
            const req = httpMock.expectOne((r) => r.url === environment.deviceRepoUrl + '/extended-devices');
            expect(req.request.params.get('sort')).toBe('name.desc');
            req.flush([]);
        });
    });

    describe('does not write account default attributes back onto the device', () => {
        const attributes: Attribute[] = [
            {key: 'last_message_max_age', value: '1h', origin: 'default'},
            {key: 'monitor_connection_state', value: '6h', origin: 'default'},
            {key: 'last_message_max_age', value: '2h', origin: 'web-ui'}, // overrides the default on this device
        ];
        const device = {id: 'device-1', attributes} as DeviceInstanceModel;
        const ownAttributes = [attributes[2]];
        let httpMock: HttpTestingController;

        beforeEach(() => {
            httpMock = TestBed.inject(HttpTestingController);
        });

        afterEach(() => {
            httpMock.verify();
        });

        it('on update', () => {
            service.updateDeviceInstance(device).subscribe();
            const req = httpMock.expectOne(environment.deviceRepoUrl + '/devices/device-1');
            expect(req.request.body.attributes).toEqual(ownAttributes);
            req.flush(device);
            expect(device.attributes).toEqual(attributes);
        });

        it('on attribute update', () => {
            service.updateDeviceInstanceAttributes('device-1', attributes).subscribe();
            const req = httpMock.expectOne(environment.deviceRepoUrl + '/devices/device-1/attributes');
            expect(req.request.body).toEqual(ownAttributes);
            req.flush(device);
        });

        it('on create', () => {
            service.saveDeviceInstance(device).subscribe();
            const req = httpMock.expectOne(environment.deviceRepoUrl + '/devices');
            expect(req.request.body.attributes).toEqual(ownAttributes);
            req.flush(device);
        });
    });
});
