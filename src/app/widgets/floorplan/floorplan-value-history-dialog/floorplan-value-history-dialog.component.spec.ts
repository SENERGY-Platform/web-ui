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
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { provideAppCharts } from 'src/app/core/charts/provide-app-charts';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { QueriesRequestV2ElementTimescaleModel } from '../../shared/export-data.model';
import { ExportDataService } from '../../shared/export-data.service';
import { FloorplanValueHistoryDialogComponent } from './floorplan-value-history-dialog.component';

const HOUR = 60 * 60 * 1000;

describe('FloorplanValueHistoryDialogComponent', () => {
    let fixture: ComponentFixture<FloorplanValueHistoryDialogComponent>;
    let component: FloorplanValueHistoryDialogComponent;
    let queries: QueriesRequestV2ElementTimescaleModel[];
    let answer: (element: QueriesRequestV2ElementTimescaleModel) => any;
    let historyCalls: any[];
    let connection: () => any;

    const text = () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') || '';
    const button = (label: string) => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button')).find(b => b.textContent?.includes(label));
    /** the asked periods in hours, without the lookups before them */
    const asked = () => queries.filter(q => q.limit === undefined).map(q => (Date.parse(q.time!.end!) - Date.parse(q.time!.start!)) / HOUR);

    beforeEach(() => {
        queries = [];
        historyCalls = [];
        answer = element => of(element.limit === 1 ? [] : [{ requestIndex: 0, deviceId: 'urn:a', data: [[[new Date(Date.parse(element.time!.end!) - 1000).toISOString(), 21.5]]] }]);
        connection = () => of(new Map([['group', [{ id: 'urn:a', prev_state: { time: '2020-01-01T00:00:00Z', connected: true }, next_state: null, states: null }]]]));
        TestBed.configureTestingModule({
            imports: [FloorplanValueHistoryDialogComponent],
            providers: [
                provideAppCharts(),
                { provide: MatDialogRef, useValue: { close: () => undefined } },
                {
                    provide: MAT_DIALOG_DATA, useValue: {
                        alias: 'Kitchen', description: 'Temperature', unit: '°C', deviceIds: ['urn:a'],
                        target: { deviceGroupId: 'group', criteria: { function_id: 'f', aspect_id: '', device_class_id: '', interaction: '' }, numeric: true },
                    },
                },
                { provide: ExportDataService, useValue: { queryTimescaleV2: (q: QueriesRequestV2ElementTimescaleModel[]) => {
 queries.push(...q); return answer(q[0]); 
} } },
                {
                    provide: DeviceInstancesService, useValue: {
                        getHistory: (query: any) => {
 historyCalls.push(query); return connection(); 
},
                        getDeviceListByIds: () => of([{ id: 'urn:a', display_name: 'Sensor 1', name: 'sensor' }]),
                    },
                },
            ],
        });
    });

    const open = () => {
        fixture = TestBed.createComponent(FloorplanValueHistoryDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    };

    it('opens with the last 24 hours of the value and the connection over the same period', () => {
        open();

        expect(asked()).toEqual([24]);
        expect((historyCalls[0].until - historyCalls[0].since) / HOUR).toBeCloseTo(24, 2);
        expect(fixture.nativeElement.querySelector('.chart-box canvas')).not.toBeNull();
        expect(component.timeline()?.axes[0].valueAlias).toBe('Sensor 1');
    });

    it('reads another period when a preset is picked', () => {
        open();
        button('7d')?.click();
        fixture.detectChanges();

        expect(asked()).toEqual([24, 168]);
    });

    it('reads the period typed in, and refuses one that ends before it starts', () => {
        open();
        component.selectPeriod('2026-12-01T10:00', '2026-12-01T12:00');
        expect(asked()).toEqual([24, 2]);

        component.selectPeriod('2026-12-01T10:00', '2026-12-01T09:00');
        fixture.detectChanges();

        expect(asked()).toEqual([24, 2]);
        expect(text()).toContain('The end of the period has to be after its start.');
    });

    it('reads the period marked on the chart anew and finds the way back', () => {
        open();
        const whole = component.range();
        component.zoomTo({ from: whole.from + HOUR, to: whole.from + 4 * HOUR });
        fixture.detectChanges();
        expect(asked()).toEqual([24, 3]);
        expect(component.preset()).toBeUndefined();

        button('Zoom out')?.click();
        fixture.detectChanges();

        expect(component.range()).toEqual(whole);
        expect(component.preset()?.label).toBe('24h');
        expect(button('Zoom out')).toBeUndefined();
    });

    it('ignores the answer for a period that is no longer shown', () => {
        const first = new Subject<any>();
        const later = answer;
        answer = element => element.limit === 1 ? of([]) : first;
        open();
        answer = later;
        component.selectPreset(component.presets[0]);
        const shown = component.history();

        first.next([]);
        first.complete();

        expect(shown?.lines.length).toBe(1);
        expect(component.history()).toBe(shown);
    });

    it('says when the last value came if the period has none', () => {
        answer = element => of(element.limit === 1 ? [{ requestIndex: 0, deviceId: 'urn:a', data: [[['2026-01-02T03:04:00Z', 19]]] }] : []);
        open();

        expect(text()).toContain('No values in this period.');
        expect(text()).toContain('The last one before it was 19 °C on 02.01.2026');
    });

    it('keeps the values when the connection fails, and goes on after a failed request', () => {
        connection = () => throwError(() => new Error('500'));
        const works = answer;
        answer = () => throwError(() => new Error('500'));
        open();
        expect(text()).toContain('The history could not be read.');
        expect(text()).toContain('The connection history could not be read.');

        answer = works;
        component.selectPreset(component.presets[0]);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.chart-box canvas')).not.toBeNull();
    });
});
