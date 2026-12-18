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


import { Injectable, inject } from '@angular/core';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { AutomationEngineService } from 'src/app/core/services/automation-engine.service';
import { QueriesRequestElementTimescaleModel } from '../../shared/export-data.model';
import { ExportDataService } from '../../shared/export-data.service';
import { HeatingValueSource, ManualStage, SetPointReport, setPointReports } from './heating-schedule.details';
import { WIDGET_MODULE_TYPE, manualStage } from './heating-schedule.warmup';

/** How long a set point chosen at the thermostat holds, and what the thermostats reported lately. Every failure is logged and answered as "unknown". */
@Injectable({
    providedIn: 'root',
})
export class HeatingHistoryService {
    private automationEngineService = inject(AutomationEngineService);
    private exportDataService = inject(ExportDataService);

    /** The manual-change stage the instance's `widget` module names; `next` when it cannot be read. */
    stage(instanceId: string): Observable<ManualStage> {
        return this.automationEngineService.listModules({ instanceId, moduleType: WIDGET_MODULE_TYPE }).pipe(
            map((list) => manualStage(list.items)),
            catchError((error) => {
                console.error('The heating widget module could not be read', error);
                return of<ManualStage>({ kind: 'next' });
            }),
        );
    }

    /** The set point reports of the last `minutes` minutes of each source, oldest first and in the order of `sources`; null when the request failed. */
    setPoints(sources: HeatingValueSource[], minutes: number): Observable<SetPointReport[][] | null> {
        const query: QueriesRequestElementTimescaleModel[] = sources.map((source) => ({
            deviceId: source.deviceId,
            serviceId: source.serviceId,
            columns: [{ name: source.columnName }],
            time: { last: minutes + 'm' },
        }));
        return this.exportDataService.queryTimescale(query).pipe(
            map((answer) => answer.length === sources.length ? answer.map((rows) => setPointReports(rows)) : null),
            catchError((error) => {
                console.error('The set point history could not be read', error);
                return of(null);
            }),
        );
    }
}
