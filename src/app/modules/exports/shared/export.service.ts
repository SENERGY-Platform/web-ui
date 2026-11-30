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
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { environment } from '../../../../environments/environment';
import { catchError, map } from 'rxjs/operators';
import { forkJoin, Observable, of } from 'rxjs';
import {
    ExportDatabaseModel,
    ExportModel,
    ExportResponseModel,
    ExportValueBaseModel,
    ExportValueCharacteristicModel,
    ExportValueModel
} from './export.model';
import { PagedSelectConfig, PagedSelectPage } from '../../../core/components/paged-select/paged-select-source';
import { DeviceTypeContentVariableModel, DeviceTypeServiceModel } from '../../metadata/device-types-overview/shared/device-type.model';
import { DeviceInstanceModel } from '../../devices/device-instances/shared/device-instances.model';
import { DeviceInstancesService } from '../../devices/device-instances/shared/device-instances.service';
import { LadonService } from '../../admin/permissions/shared/services/ladom.service';
import { PermissionTestResponse } from '../../admin/permissions/shared/permission.model';

@Injectable({
    providedIn: 'root',
})
export class ExportService {
    private http = inject(HttpClient);
    private errorHandlerService = inject(ErrorHandlerService);
    private ladonService = inject(LadonService);
    private deviceService = inject(DeviceInstancesService);

    typeString = 'https://schema.org/Text';
    typeInteger = 'https://schema.org/Integer';
    typeFloat = 'https://schema.org/Float';
    typeBoolean = 'https://schema.org/Boolean';
    typeStructure = 'https://schema.org/StructuredValue';
    typeList = 'https://schema.org/ItemList';
    authorizations: PermissionTestResponse;

    constructor() {
        this.authorizations = this.ladonService.getUserAuthorizationsForURI(environment.exportService);
    }

    getExports(
        internalOnly: boolean,
        search?: string,
        limit?: number,
        offset?: number,
        sort?: string,
        order?: string,
        generated?: boolean,
        searchField?: string,
    ): Observable<ExportResponseModel | null> {
        if (searchField === undefined || searchField === null) {
            searchField = 'name';
        }
        return this.http
            .get<ExportResponseModel>(
                environment.exportService +
                '/instance?internal_only=' + internalOnly +
                (limit ? '&limit=' + limit : '') +
                (offset ? '&offset=' + offset : '') +
                (sort && order ? '&order=' + sort + ':' + order : '') +
                (search ? '&search=' + searchField + ':' + search : '') +
                (generated !== undefined ? '&generated=' + generated.valueOf() : '')
            )
            .pipe(
                map((resp: ExportResponseModel) => resp || []),
                catchError(this.errorHandlerService.handleError(ExportService.name, 'getExports: Error', null)),
            );
    }

    /** Every export the user can read, also outside the internal databases and unpaged; null on error, logged without the error notice. */
    getAllExportsQuietly(): Observable<ExportResponseModel | null> {
        return this.http
            .get<ExportResponseModel | null>(environment.exportService + '/instance?internal_only=false')
            .pipe(catchError(this.errorHandlerService.handleErrorQuietly(ExportService.name, 'getAllExportsQuietly: Error', null)));
    }

    getExportsAdmin(
        internalOnly: boolean,
        search?: string,
        limit?: number,
        offset?: number,
        sort?: string,
        order?: string,
        generated?: boolean,
        searchField?: string,
    ): Observable<ExportModel[] | null> {
        return this.http
            .get<ExportModel[]>(
                environment.exportService +
                    '/admin/instance?internal_only=' + internalOnly +
                    (limit ? '&limit=' + limit : '') +
                    (offset ? '&offset=' + offset : '') +
                    (sort && order ? '&order=' + sort + ':' + order : '') +
                    (search ? '&search=' + searchField + ':' + search : '') +
                    (generated !== undefined ? '&generated=' + generated.valueOf() : '')
            )
            .pipe(
                map((resp: ExportModel[]) => resp || []),
                catchError(this.errorHandlerService.handleError(ExportService.name, 'getExports: Error', null)),
            );
    }

    getExport(id: string): Observable<ExportModel | null> {
        return this.http.get<ExportModel>(environment.exportService + '/instance/' + id).pipe(
            map((resp) => resp || []),
            catchError(this.errorHandlerService.handleError(ExportService.name, 'getExport: Error', null)),
        );
    }

    startPipeline(exp: ExportModel): Observable<ExportModel | null> {
        return this.http
            .post<ExportModel>(environment.exportService + '/instance', exp)
            .pipe(catchError(this.errorHandlerService.handleError(ExportService.name, 'startPipeline: Error', null)));
    }

    editExport(id: string, exp: ExportModel): Observable<{ status: number }> {
        return this.http.put(environment.exportService + '/instance/' + id, exp, { responseType: 'text', observe: 'response' }).pipe(
            map((resp) => ({ status: resp.status })),
            catchError(this.errorHandlerService.handleError(ExportService.name, 'editExport: Error', { status: 400 })),
        );
    }

    stopPipeline(exp: ExportModel): Observable<{ status: number }> {
        return this.stopPipelineById(exp.ID || '');
    }

    stopPipelineById(id: string): Observable<{ status: number }> {
        return this.http.delete(environment.exportService + '/instance/' + id, { responseType: 'text', observe: 'response' }).pipe(
            map((resp) => ({ status: resp.status })),
            catchError(this.errorHandlerService.handleError(ExportService.name, 'stopPipelineById: Error', { status: 404 })),
        );
    }

    /**
     * For clean-ups: a 404 means the export is already gone and is answered quietly with status 404; any other
     * failure answers its real status (500 without one), unlike stopPipelineById whose fallback 404 hides errors.
     * `quiet` logs that failure without the error notice.
     */
    stopPipelineByIdIfExists(id: string, quiet = false): Observable<{ status: number }> {
        return this.http.delete(environment.exportService + '/instance/' + id, { responseType: 'text', observe: 'response' }).pipe(
            map((resp) => ({ status: resp.status })),
            catchError((error: HttpErrorResponse) => {
                const handlers = this.errorHandlerService;
                if (error?.status === 404) {
                    return handlers.handleErrorQuietly(ExportService.name, 'stopPipelineByIdIfExists: already gone', { status: 404 })(error);
                }
                // bound, because the handlers use the service's own members
                const handle = quiet ? handlers.handleErrorQuietly.bind(handlers) : handlers.handleError.bind(handlers);
                return handle(ExportService.name, 'stopPipelineByIdIfExists: Error', { status: error?.status >= 400 ? error.status : 500 })(error);
            }),
        );
    }

    stopPipelines(exp: string[]): Observable<{ status: number }> {
        return this.http
            .request('DELETE', environment.exportService + '/instances', { body: exp, responseType: 'text', observe: 'response' })
            .pipe(
                map((resp) => ({ status: resp.status })),
                // the real status, so a gateway timeout (504, or 0 without CORS headers) can be told apart
                catchError((error: HttpErrorResponse) => {
                    this.errorHandlerService.logError(ExportService.name, 'stopPipelines: Error', error);
                    return of({ status: error.status });
                }),
            );
    }

    prepareDeviceServiceExport(
        device: DeviceInstanceModel,
        service: DeviceTypeServiceModel,
    ): ExportModel[] {
        device.name = device.display_name || device.name;
        const exports: ExportModel[] = [];
        service.outputs.forEach((output, index) => {
            const traverse = this.addCharacteristicToDeviceTypeContentVariable(output.content_variable);
            const timePath = this.getTimePath(traverse);
            const hasAmbiguousNames = this.hasAmbiguousNames(traverse);

            const exportValues: ExportValueModel[] = [];

            traverse.forEach((trav) => {
                if (trav.Path !== timePath.path) {
                    let type = '';
                    switch (trav.Type) {
                    case this.typeString:
                        type = 'string';
                        break;
                    case this.typeFloat:
                        type = 'float';
                        break;
                    case this.typeInteger:
                        type = 'int';
                        break;
                    case this.typeBoolean:
                        type = 'bool';
                        break;
                    case this.typeList:
                        type = 'string_json';
                        break;
                    }
                    exportValues.push({
                        Name: hasAmbiguousNames ? trav.Path : trav.Name,
                        Type: type,
                        Path: trav.Path,
                    } as ExportValueModel);
                }
            });

            exports.push({
                Name: device.name + '_' + service.name + (service.outputs.length > 1 ? '_' + index : ''),
                TimePath: timePath.path,
                TimePrecision: timePath.precision,
                Values: exportValues,
                EntityName: device.name,
                Filter: device.id,
                FilterType: 'deviceId',
                ServiceName: service.name,
                Topic: service.id.replace(/#/g, '_').replace(/:/g, '_'),
                Offset: 'largest',
                Generated: true,
                ExportDatabaseID: environment.exportDatabaseIdInternalInfluxDb, // data already in timescale
            } as ExportModel);
        });
        return exports;
    }

    addCharacteristicToDeviceTypeContentVariable(field: DeviceTypeContentVariableModel): ExportValueCharacteristicModel[] {
        return this.addCharacteristicToDeviceTypeContentVariableRecursion('value', field, []);
    }

    private addCharacteristicToDeviceTypeContentVariableRecursion(
        pathString: string,
        field: DeviceTypeContentVariableModel,
        array: ExportValueCharacteristicModel[],
    ): ExportValueCharacteristicModel[] {
        if (field.type === this.typeStructure && field.type !== undefined && field.type !== null) {
            pathString += '.' + field.name;
            if (field.sub_content_variables !== undefined) {
                field.sub_content_variables.forEach((innerField: DeviceTypeContentVariableModel) => {
                    this.addCharacteristicToDeviceTypeContentVariableRecursion(pathString, innerField, array);
                });
            }
        } else {
            array.push({
                Name: field.name || '',
                Path: pathString + '.' + field.name,
                Type: field.type || '',
                characteristicId: field.characteristic_id || '',
            });
        }
        return array;
    }

    hasAmbiguousNames(values: ExportValueBaseModel[]): boolean {
        const nameMap = new Map<string, null>();
        for (const value of values) {
            if (nameMap.has(value.Name)) {
                return true;
            }
            nameMap.set(value.Name, null);
        }
        return false;
    }

    getTimePath(traverse: ExportValueCharacteristicModel[]): { path: string; precision: string | undefined } {
        let path = '';
        let precision: string | undefined;
        traverse.forEach((t: ExportValueCharacteristicModel) => {
            if (
                t.characteristicId === environment.timeStampCharacteristicId ||
                t.characteristicId === environment.timeStampCharacteristicUnixNanoSecondsId
            ) {
                path = t.Path;
                precision = undefined; // No precision for iso string or nanos
            } else if (t.characteristicId === environment.timeStampCharacteristicUnixSecondsId) {
                path = t.Path;
                precision = 's';
            } else if (t.characteristicId === environment.timeStampCharacteristicUnixMilliSecondsId) {
                path = t.Path;
                precision = 'ms';
            }
        });
        return { path, precision };
    }

    getExportTags(exportId: string): Observable<Map<string, string[]>> {
        return this.http.get<any>(environment.influxAPIURL + '/v2/tags/' + exportId).pipe(
            map((res) => {
                const m = new Map<string, string[]>();
                for (const key of Object.keys(res)) {
                    m.set(key, res[key]);
                }
                return m;
            }),
        );
    }


    getExportDatabases(): Observable<ExportDatabaseModel[]> {
        return this.http.get<ExportDatabaseModel[]>(environment.exportService + '/databases').pipe(
            map((resp) => resp || []),
            catchError(this.errorHandlerService.handleError(ExportService.name, 'getExportDatabases: Error', [])),
        );
    }

    userHasDeleteAuthorization(): boolean {
        return this.authorizations['DELETE'];
    }

    userHasUpdateAuthorization(): boolean {
        return this.authorizations['PUT'];
    }

    userHasCreateAuthorization(): boolean {
        return this.authorizations['POST'];
    }

    userHasReadAuthorization(): boolean {
        return this.authorizations['GET'];
    }


    /**
     * One page of the exports a select can offer, by name search, sorted by name. The API reports no total, so a short page marks the end.
     * `received` counts the exports before the ID/Name filter, so the end and the next offset follow the server's page.
     */
    getAvailableExportsPage(search: string, limit: number, offset: number): Observable<PagedSelectPage<ExportModel>> {
        return this.getExports(true, search, limit, offset, 'name', 'asc', undefined, undefined).pipe(
            map((exports: ExportResponseModel | null) => {
                const instances = exports?.instances ?? [];
                return {
                    items: instances.filter((exportModel: ExportModel) => exportModel.ID !== undefined && exportModel.Name !== undefined),
                    received: instances.length,
                };
            }),
        );
    }

    /** Paged source for a select of exports whose value is the export object (no bindValue). */
    exportSelectSource(): PagedSelectConfig<ExportModel> {
        return {
            page: (search, limit, offset) => this.getAvailableExportsPage(search, limit, offset),
            byIds: (ids) => this.getAvailableExportsByIds(ids),
            idOf: (exportModel) => String(exportModel.ID),
        };
    }

    /** The exports with the given ids, one getExport call each; ids that do not resolve are left out. */
    getAvailableExportsByIds(ids: string[]): Observable<ExportModel[]> {
        if (ids.length === 0) {
            return of([]);
        }
        return forkJoin(ids.map((id) => this.getExport(id))).pipe(
            map((exports) => exports.filter((exportModel): exportModel is ExportModel => !!exportModel)),
        );
    }

    getTimestampFormats(): string[]{
        return ['%Y-%m-%dT%H:%M:%S.%fZ', '%Y-%m-%dT%H:%M:%SZ'];
    }
}
