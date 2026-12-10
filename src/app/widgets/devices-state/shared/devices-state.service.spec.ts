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
import { of } from 'rxjs';
import { DeviceInstancesService } from '../../../modules/devices/device-instances/shared/device-instances.service';
import { DashboardService } from '../../../modules/dashboard/shared/dashboard.service';
import { DevicesStateService } from './devices-state.service';
import { DevicesStateModel } from './devices-state.model';

describe('DevicesStateService', () => {
    let service: DevicesStateService;

    beforeEach(() => {
        // two connected, one disconnected, one the connection log has no state for
        const states = new Map<string, boolean[]>([['a', [true]], ['b', [true]], ['c', [false]], ['d', []]]);
        TestBed.configureTestingModule({
            providers: [
                { provide: DeviceInstancesService, useValue: { getCurrentDeviceConnectionStatusMap: () => of(states) } },
                { provide: DashboardService, useValue: {} },
                { provide: MatDialog, useValue: {} },
            ],
        });
        service = TestBed.inject(DevicesStateService);
    });

    const status = (filterUnmonitored: boolean): DevicesStateModel => {
        let result: DevicesStateModel | undefined;
        service.getDevicesStatus({ deviceState: { filter_inactive: false, filter_unmonitored: filterUnmonitored } }).subscribe(r => result = r);
        return result as DevicesStateModel;
    };

    it('counts a device without connection state as unknown', () => {
        expect(status(false)).toEqual({ connected: 2, disconnected: 1, unknown: 1, count: 4 });
    });

    it('leaves a device without connection state out entirely when unmonitored devices are filtered', () => {
        expect(status(true)).toEqual({ connected: 2, disconnected: 1, unknown: 0, count: 3 });
    });
});
