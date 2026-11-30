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
import {HttpClient, HttpResponse} from '@angular/common/http';
import { ErrorHandlerService } from '../../../../core/services/error-handler.service';
import { environment } from '../../../../../environments/environment';
import { catchError, map } from 'rxjs/operators';
import {Observable, throwError} from 'rxjs';
import {FlowCreateResponse, FlowModel, FlowOperatorUsage} from './flow.model';
import { LadonService } from 'src/app/modules/admin/permissions/shared/services/ladom.service';
import { PermissionTestResponse } from 'src/app/modules/admin/permissions/shared/permission.model';

@Injectable({
    providedIn: 'root',
})
export class FlowRepoService {
    private http = inject(HttpClient);
    private errorHandlerService = inject(ErrorHandlerService);
    private ladonService = inject(LadonService);

    authorizations: PermissionTestResponse;

    constructor() {
        this.authorizations = this.ladonService.getUserAuthorizationsForURI(environment.flowRepoUrl);
    }

    getFlows(search: string,
             limit: number,
             offset: number,
             feature: string,
             order: string |undefined = undefined,
             filter: string |undefined = undefined): Observable<{ flows: FlowModel[], total: number }> {
        return this.http
            .get<{ flows: FlowModel[], total: number }>(
                environment.flowRepoUrl +
                    '/flow?limit=' +
                    limit +
                    '&offset=' +
                    offset +
                    '&sort=' +
                    feature +
                    ':' +
                    order +
                    (search ? '&search=' + encodeURIComponent(search) : '')+
                    (filter ? '&filter=' + filter : ''),
            )
            .pipe(
                map((resp) => resp || {flows: [], total: 0}),
                catchError(this.errorHandlerService.handleError(FlowRepoService.name, 'getFlows: Error', { flows: [], total: 0 })),
            );
    }

    getFlow(id: string): Observable<FlowModel | null> {
        return this.http.get<FlowModel>(environment.flowRepoUrl + '/flow/' + id).pipe(
            map((resp) => resp),
            catchError(this.errorHandlerService.handleError(FlowRepoService.name, 'getFlow: Error', null)),
        );
    }

    /**
     * Creates the flow if it has no id yet, otherwise updates the existing one.
     * Only the create response carries a body: the id of the new flow.
     */
    saveFlow(flow: FlowModel): Observable<HttpResponse<FlowCreateResponse> | null> {
        if (flow._id === undefined) {
            return this.http
                .put<FlowCreateResponse>(environment.flowRepoUrl + '/flow/', flow, {observe: 'response'})
                .pipe(catchError(this.errorHandlerService.handleError(FlowRepoService.name, 'putFlow: Error', null)));
        } else {
            const id = flow._id;
            delete flow._id;
            return this.http
                .post<FlowCreateResponse>(environment.flowRepoUrl + '/flow/' + id + '/', flow, {observe: 'response'})
                .pipe(catchError(this.errorHandlerService.handleError(FlowRepoService.name, 'postFlow: Error', null)));
        }
    }

    deleteFlow(flow: FlowModel): Observable<HttpResponse<null>> {
        return this.http
            .delete<null>(
                `${environment.flowRepoUrl}/flow/${flow._id}/`,
                { observe: 'response' }
            )
            .pipe(
                catchError(err => {
                    this.errorHandlerService.handleError(
                        FlowRepoService.name,
                        'deleteFlow: Error',
                        err
                    )(err);
                    return throwError(() => err);
                })
            );
    }

    getOperatorUsage(): Observable<FlowOperatorUsage[]> {
        return this.http.get<FlowOperatorUsage[]>(environment.flowRepoUrl + '/admin/statistics/operator-usage').pipe(
            map((resp) => {
                if (!resp) {
                    return [];
                }
                return resp;
            }),
            catchError(this.errorHandlerService.handleError(FlowRepoService.name, 'getOperatorUsage: Error', [])),
        );
    }

    userHasDeleteAuthorization(): boolean {
        return this.authorizations['DELETE'];
    }

    userHasUpdateAuthorization(): boolean {
        return this.authorizations['POST'];
    }

    userHasCreateAuthorization(): boolean {
        return this.authorizations['PUT'];
    }

    userHasReadAuthorization(): boolean {
        return this.authorizations['GET'];
    }
}
