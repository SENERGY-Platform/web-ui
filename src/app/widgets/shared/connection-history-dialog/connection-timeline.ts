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

import { detectAndMergeFlapping } from 'src/app/modules/devices/device-instances/shared/flapping.function';
import { ResourceHistoricalConnectionStatesModelV2 } from 'src/app/modules/devices/device-instances/shared/device-instances-history.model';
import { ChartsExportVAxesModel } from '../../charts/export/shared/charts-export-properties.model';

/** The timeline axis of one device: how its states read and which colour they have. */
export function connectionAxis(name: string): ChartsExportVAxesModel {
    return {
        exportName: ' ',
        valueAlias: name,
        conversions: [
            { from: true, to: true, alias: 'Online', color: '#097969' },
            { from: false, to: false, alias: 'Offline', color: '#C41E3A' },
            { from: 'flapping', to: 'flapping', alias: 'Flapping', color: '#FFA500' },
        ],
    } as unknown as ChartsExportVAxesModel;
}

/**
 * The states of one device as rows of the timeline chart, newest first: the state before the period leads in,
 * the last one holds until the end. With a start, the state before the period begins there.
 */
export function connectionRows(history: ResourceHistoricalConnectionStatesModelV2, end: Date, start?: Date): any[][] {
    const rows: any[][] = [];
    if (history.prev_state) {
        rows.push([start === undefined ? history.prev_state.time : start.toISOString(), history.prev_state.connected]);
    }
    rows.push(...(history.states || []).map(s => [s.time, s.connected]));
    if (rows.length > 0) {
        rows.push([end.toISOString(), rows[rows.length - 1][1]]);
    }
    return detectAndMergeFlapping(rows, 3, 300).reverse();
}
