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

import { Injectable, inject } from '@angular/core';
import { dialogSize } from '../../../core/dialog-size';
import {
    Observable,
    of,
    map,
    throwError
} from 'rxjs';
import {
    SingleValueAggregations,
    SingleValueModel
} from './single-value.model';
import {
    DashboardService
} from '../../../modules/dashboard/shared/dashboard.service';
import {
    openWidgetEditDialog
} from '../../../modules/dashboard/shared/open-widget-edit-dialog';
import {
    SingleValueEditDialogComponent
} from '../dialog/single-value-edit-dialog.component';
import {
    WidgetModel
} from '../../../modules/dashboard/shared/dashboard-widget.model';
import {
    ErrorHandlerService
} from '../../../core/services/error-handler.service';
import {
    MatDialog
} from '@angular/material/dialog';
import {
    ExportDataService
} from '../../shared/export-data.service';
import {
    QueriesRequestElementInfluxModel,
    QueriesRequestElementTimescaleModel,
    QueriesRequestV2ElementTimescaleModel
} from '../../shared/export-data.model';
import {
    environment
} from '../../../../environments/environment';

/**
 * True once the widget carries the source its values are queried from. Each source type is
 * configured through its own fields; only an export is held in `measurement`.
 */
export function singleValueConfigured(properties: WidgetModel['properties']): boolean {
    switch (properties.sourceType) {
    case 'device':
        return properties.device !== undefined && properties.service !== undefined;
    case 'deviceGroup':
        return properties.deviceGroupId !== undefined;
    default: // an export, and a legacy widget without a source type
        return properties.measurement !== undefined;
    }
}

@Injectable({
    providedIn: 'root',
})
export class SingleValueService {
    private dialog = inject(MatDialog);
    private dashboardService = inject(DashboardService);
    private errorHandlerService = inject(ErrorHandlerService);
    private exportDataService = inject(ExportDataService);


    openEditDialog(dashboardId: string, widgetId: string, userHasUpdateNameAuthorization: boolean, userHasUpdatePropertiesAuthorization: boolean): void {
        openWidgetEditDialog(this.dialog, this.dashboardService, SingleValueEditDialogComponent, {
            widgetId,
            dashboardId,
            userHasUpdateNameAuthorization,
            userHasUpdatePropertiesAuthorization
        }, dialogSize(userHasUpdatePropertiesAuthorization ? 'l' : 'm'));
    }

    getValues(widget: WidgetModel, date?: Date): Observable<SingleValueModel[]> {
        const m = widget.properties.measurement;
        const name = widget.properties.vAxis ? widget.properties.vAxis.Name : '';
        // A widget saved before SNRGY-3331 can still carry the fields of a previous source type. Only those of its
        // own source type go into the query: the timescale-wrapper rejects a column name next to criteria with 400.
        const isDeviceGroup = widget.properties.sourceType === 'deviceGroup';
        if (singleValueConfigured(widget.properties)) {
            const requestPayload: QueriesRequestElementInfluxModel[] | QueriesRequestV2ElementTimescaleModel[] = [{
                columns: [{
                    name: !isDeviceGroup && name.length > 0 ? name : undefined,
                    math: widget.properties.math !== '' ? widget.properties.math : undefined,
                    criteria: isDeviceGroup ? widget.properties.deviceGroupCriteria : undefined,
                    targetCharacteristicId: isDeviceGroup ? widget.properties.targetCharacteristic : undefined,
                },],
                orderColumnIndex: 0,
            }];
            if (date !== undefined) {
                requestPayload[0].time = {
                    start: new Date(0).toISOString(),
                    end: date.toISOString(),
                };
            }
            if (
                widget.properties.group !== undefined &&
                widget.properties.group.time !== '' &&
                widget.properties.group.type !== undefined &&
                widget.properties.group.type !== ''
            ) {
                if (date === undefined) {
                    requestPayload[0].time = {
                        last: widget.properties.group.time
                    };
                    requestPayload[0].limit = 1;
                }
                requestPayload[0].columns[0].groupType = widget.properties.group.type;
                requestPayload[0].groupTime = widget.properties.group.time;
            } else {
                requestPayload[0].limit = 1;
            }

            const queryMultiple = function() {
                if (date === undefined || requestPayload[0].time === undefined) {
                    return;
                }
                requestPayload[0].time.last = undefined;
                requestPayload[0].time.start = new Date(0).toISOString();
                requestPayload[0].time.end = date.toISOString();
                requestPayload[0].limit = 10;
                requestPayload[0].orderDirection = 'desc';

                requestPayload.push(JSON.parse(JSON.stringify(requestPayload[0])));
                 
                requestPayload[1].time!.start = date.toISOString();
                 
                requestPayload[1].time!.end = '2099-01-01T00:00:00Z';
                requestPayload[1].orderDirection = 'asc';
                requestPayload[1].orderColumnIndex = 0;
            };


            let o: Observable<any[][]> | undefined;
            if (widget.properties.sourceType === 'export' || widget.properties.sourceType === undefined) { // undefined for legacy widgets
                (requestPayload[0] as QueriesRequestElementInfluxModel).measurement = m!.id;
                (requestPayload[0] as QueriesRequestElementTimescaleModel).exportId = m!.id;
                switch (m!.exportDatabaseId) {
                case environment.exportDatabaseIdInternalTimescaleDb:
                    queryMultiple();
                    o = this.exportDataService.queryTimescale(requestPayload);
                    break;
                case undefined:
                case environment.influxAPIURL:
                    queryMultiple();
                    o = this.exportDataService.queryInflux(requestPayload as QueriesRequestElementInfluxModel[]);
                    break;
                default:
                    return throwError(() => 'cant load data of this export: not internal');
                }
            }
            if (widget.properties.sourceType === 'device' || widget.properties.sourceType === 'deviceGroup') {
                // the timescale-wrapper rejects a device and a device group in one query with 400
                if (isDeviceGroup) {
                    (requestPayload[0] as QueriesRequestV2ElementTimescaleModel).deviceGroupId = widget.properties.deviceGroupId;
                } else {
                    (requestPayload[0] as QueriesRequestV2ElementTimescaleModel).deviceId = widget.properties.device?.id;
                    (requestPayload[0] as QueriesRequestV2ElementTimescaleModel).serviceId = widget.properties.service?.id;
                }
                queryMultiple();
                o = this.exportDataService.queryTimescaleV2(requestPayload).pipe(map(o2 => {
                    const data: any[][][] = [];
                    o2.forEach(o3 => o3.data.forEach(o4 => data.push(o4)));
                    return data;
                }));
            }

            if (o == undefined) {
                return throwError(() => 'cant load data of this export: not internal');
            }
            return o.pipe(
                map((pairList: any) => {
                    let res: SingleValueModel[] = [];
                    for (const pairs of pairList) {
                        for (const pair of pairs) {
                            let value: any = '';
                            let type = widget.properties.type || '';
                            let respDate = new Date(0);
                            if (pair.length === 0) {
                                type = 'String';
                                value = 'N/A';
                            } else {
                                value = pair[1];
                                respDate = new Date(pair[0]);
                            }
                            res.push({
                                type,
                                value,
                                date: respDate,
                            });
                        }
                    }
                    res.sort((a, b) => a.date.valueOf() - b.date.valueOf());
                    switch (widget.properties.deviceGroupAggregation) {
                    case SingleValueAggregations.Sum:
                        if (requestPayload[0].limit === 1) {
                            let sum = 0;
                            res.forEach(r => sum += r.value as number);
                            res = [{
                                value: sum,
                                type: res[res.length - 1].type,
                                date: res[res.length - 1].date
                            }];
                        } else {
                            const res2: SingleValueModel[] = [];
                            res.forEach(r => {
                                const elem = res2.find(r2 => r2.date.valueOf() === r.date.valueOf());
                                if (elem === undefined) {
                                    res2.push(JSON.parse(JSON.stringify(r)));
                                } else {
                                    const v = (elem.value as number) + (r.value as number);
                                    elem.value = v;
                                }
                            });
                            res = res2;
                        }
                        break;
                    case SingleValueAggregations.Latest:
                    default:
                        if (requestPayload[0].limit === 1) {
                            res = [res[res.length - 1]];
                        }
                    }
                    return res;
                })
            );
        }

        return of([]);
    }
}
