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
import { forkJoin, Observable, of } from 'rxjs';
import { map, shareReplay, tap } from 'rxjs/operators';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { findMeterReadingSetters, MeterReadingDetectionInput, MeterReadingSetter } from './meter-reading-setters';

type Metadata = Omit<MeterReadingDetectionInput, 'deviceType' | 'valuePaths'>;

function isComplete(metadata: Metadata): boolean {
    return metadata.measuringFunctions.length > 0 && metadata.controllingFunctions.length > 0;
}

/** How long a device type whose load failed is left alone, so a failing endpoint does not raise a snack bar on every page. */
export const LOAD_BACKOFF_MS = 5 * 60 * 1000;

/** Finds the meter reading setters of device types, once per device type and with one metadata load for all. */
@Injectable({
    providedIn: 'root',
})
export class MeterReadingService {
    private deviceTypeService = inject(DeviceTypeService);
    private cache = new Map<string, MeterReadingSetter[]>();
    /** Device type id to the time until which no new load is tried. */
    private failedUntil = new Map<string, number>();
    private metadata$: Observable<Metadata> | undefined;

    /**
     * The setters of the cached device types come from the cache, the others from one batch request. Without the right
     * to read device types nothing is requested.
     */
    settersOfTypes(deviceTypeIds: string[]): Observable<Map<string, MeterReadingSetter[]>> {
        const ids = [...new Set(deviceTypeIds)];
        if (!this.deviceTypeService.userHasReadAuthorization()) {
            return of(this.fromCache([]));
        }
        const now = Date.now();
        const missing = ids.filter(id => !this.cache.has(id) && (this.failedUntil.get(id) ?? 0) <= now);
        if (missing.length === 0) {
            return of(this.fromCache(ids));
        }
        return forkJoin([this.deviceTypeService.getDeviceTypeListByIds(missing), this.metadata()]).pipe(
            map(([deviceTypes, metadata]) => {
                const result = this.fromCache(ids);
                // a failed request answers with an empty list, which must not stay cached as "no setter"
                const complete = isComplete(metadata);
                const answered = new Set<string>();
                for (const deviceType of deviceTypes) {
                    answered.add(deviceType.id);
                    const found = findMeterReadingSetters({
                        ...metadata,
                        deviceType,
                        valuePaths: root => this.deviceTypeService.getValuePathsAndContentVariables(root),
                    });
                    result.set(deviceType.id, found);
                    if (complete) {
                        this.cache.set(deviceType.id, found);
                    }
                }
                for (const id of missing) {
                    if (!complete || !answered.has(id)) {
                        this.failedUntil.set(id, Date.now() + LOAD_BACKOFF_MS);
                    }
                }
                return result;
            }),
        );
    }

    settersOfType(deviceTypeId: string): Observable<MeterReadingSetter[]> {
        return this.settersOfTypes([deviceTypeId]).pipe(map(result => result.get(deviceTypeId) ?? []));
    }

    private fromCache(ids: string[]): Map<string, MeterReadingSetter[]> {
        return new Map(ids.map(id => [id, this.cache.get(id) ?? []]));
    }

    private metadata(): Observable<Metadata> {
        if (this.metadata$ === undefined) {
            this.metadata$ = forkJoin({
                measuringFunctions: this.deviceTypeService.getMeasuringFunctions(),
                controllingFunctions: this.deviceTypeService.getControllingFunctions(),
                characteristics: this.deviceTypeService.getLeafCharacteristics(),
            }).pipe(
                tap(metadata => {
                    if (!isComplete(metadata)) {
                        this.metadata$ = undefined;
                    }
                }),
                shareReplay(1),
            );
        }
        return this.metadata$;
    }
}
