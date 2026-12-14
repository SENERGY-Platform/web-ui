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
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { SingleValueService } from './single-value.service';
import { DashboardService } from '../../../modules/dashboard/shared/dashboard.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { ExportDataService } from '../../shared/export-data.service';
import { WidgetModel } from '../../../modules/dashboard/shared/dashboard-widget.model';

describe('SingleValueService edit dialog', () => {
    let open: jasmine.Spy;
    let service: SingleValueService;

    beforeEach(() => {
        open = jasmine.createSpy('open').and.returnValue({ afterClosed: () => new Subject() });
        TestBed.configureTestingModule({
            providers: [
                { provide: MatDialog, useValue: { open } },
                { provide: DashboardService, useValue: createSpyFromClass(DashboardService) },
                { provide: ErrorHandlerService, useValue: createSpyFromClass(ErrorHandlerService) },
                { provide: ExportDataService, useValue: createSpyFromClass(ExportDataService) },
            ],
        });
        service = TestBed.inject(SingleValueService);
    });

    const config = () => open.calls.mostRecent().args[1] as MatDialogConfig;

    it('opens the two columns at the large size', () => {
        service.openEditDialog('d', 'w', true, true);

        expect(config().width).toBe('800px');
        expect(config().maxWidth).toBe('95vw');
    });

    it('keeps the medium size when only the name can be edited', () => {
        service.openEditDialog('d', 'w', true, false);

        expect(config().width).toBe('600px');
    });
});

/** The query the widget sends to the timescale-wrapper, which rejects mixed sources with 400. */
describe('SingleValueService query', () => {
    let exportData: Spy<ExportDataService>;
    let service: SingleValueService;

    const criteria = { interaction: '', function_id: 'function-1', aspect_id: 'aspect-1', device_class_id: 'class-1' };
    /** The fields of all three source types, as a widget saved before SNRGY-3331 could carry them. */
    const stale = {
        measurement: { id: 'export-1', name: 'Power meter', values: [], exportDatabaseId: 'db-1' },
        vAxis: { Name: 'value.power' },
        device: { id: 'device-1' },
        service: { id: 'service-1' },
        deviceGroupId: 'group-1',
        deviceGroupCriteria: criteria,
        targetCharacteristic: 'char-kw',
    };

    beforeEach(() => {
        exportData = createSpyFromClass(ExportDataService);
        exportData.queryTimescaleV2.and.returnValue(of([]));
        TestBed.configureTestingModule({
            providers: [
                { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
                { provide: DashboardService, useValue: createSpyFromClass(DashboardService) },
                { provide: ErrorHandlerService, useValue: createSpyFromClass(ErrorHandlerService) },
                { provide: ExportDataService, useValue: exportData },
            ],
        });
        service = TestBed.inject(SingleValueService);
    });

    function query(properties: object): unknown {
        service.getValues({ id: 'w', properties } as unknown as WidgetModel).subscribe();
        expect(exportData.queryTimescaleV2.calls.count()).toBe(1);
        return JSON.parse(JSON.stringify(exportData.queryTimescaleV2.calls.mostRecent().args[0]));
    }

    it('sends only the device group and its criteria for a device group widget', () => {
        expect(query({ ...stale, sourceType: 'deviceGroup' })).toEqual([{
            columns: [{ criteria, targetCharacteristicId: 'char-kw' }],
            orderColumnIndex: 0,
            limit: 1,
            deviceGroupId: 'group-1',
        }]);
    });

    it('sends only the device, service and value path for a device widget', () => {
        expect(query({ ...stale, sourceType: 'device' })).toEqual([{
            columns: [{ name: 'value.power' }],
            orderColumnIndex: 0,
            limit: 1,
            deviceId: 'device-1',
            serviceId: 'service-1',
        }]);
    });
});
