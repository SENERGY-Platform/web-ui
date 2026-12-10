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
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { environment } from '../../../../environments/environment';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { LadonService } from '../../admin/permissions/shared/services/ladom.service';
import {
    AUDIT_WS_AUTH,
    AUDIT_WS_AUTH_OK,
    AUDIT_WS_AUTH_REQUEST,
    AUDIT_WS_ENTRY,
    AUDIT_WS_ERROR,
    AUDIT_WS_FILTER,
    AuditActorInfo,
    AuditEntry,
    AuditEntryList,
    AuditFilter,
    AuditQuery,
    AuditWsMessage,
} from './audit.model';

@Injectable({
    providedIn: 'root',
})
export class AuditService {
    private http = inject(HttpClient);
    private errorHandlerService = inject(ErrorHandlerService);
    private authorizationService = inject(AuthorizationService);
    private ladonService = inject(LadonService);

    userHasReadAuthorization(): boolean {
        return this.ladonService.getUserAuthorizationsForURI(environment.auditLogUrl)?.GET === true;
    }

    /** Answers null when the request failed, so a caller can tell a failure from an empty result. */
    entries(query: AuditQuery): Observable<AuditEntryList | null> {
        let params = new HttpParams();
        query.resource_type?.forEach((t) => (params = params.append('resource_type', t)));
        if (query.resource_id) {
            params = params.set('resource_id', query.resource_id);
        }
        query.actor?.forEach((a) => (params = params.append('actor', a)));
        query.action?.forEach((a) => (params = params.append('action', a)));
        if (query.limit !== undefined) {
            params = params.set('limit', String(query.limit));
        }
        if (query.offset !== undefined) {
            params = params.set('offset', String(query.offset));
        }
        return this.http
            .get<AuditEntryList>(environment.auditLogUrl + '/entries', { params })
            .pipe(catchError(this.errorHandlerService.handleErrorQuietly<AuditEntryList | null>(AuditService.name, 'entries', null)));
    }

    actors(): Observable<AuditActorInfo[]> {
        return this.http
            .get<AuditActorInfo[]>(environment.auditLogUrl + '/actors')
            .pipe(catchError(this.errorHandlerService.handleErrorQuietly<AuditActorInfo[]>(AuditService.name, 'actors', [])));
    }

    /**
     * New entries that match the filter. The socket authenticates with the token of the user and sends the filter again after
     * each new authentication, because the server drops it when the token expires. An error from the server ends the stream.
     */
    watch(filter: AuditFilter): Observable<AuditEntry> {
        return new Observable<AuditEntry>((subscriber) => {
            const socket = this.openSocket(this.socketUrl());
            const subscription = socket.subscribe({
                next: (msg: AuditWsMessage) => {
                    switch (msg.type) {
                        case AUDIT_WS_AUTH_OK:
                            socket.next({ type: AUDIT_WS_FILTER, payload: filter });
                            break;
                        case AUDIT_WS_AUTH_REQUEST:
                            this.authenticate(socket);
                            break;
                        case AUDIT_WS_ENTRY:
                            subscriber.next(msg.payload as AuditEntry);
                            break;
                        case AUDIT_WS_ERROR:
                            subscriber.error(new Error(String(msg.payload)));
                            break;
                    }
                },
                error: (err) => subscriber.error(err),
                complete: () => subscriber.complete(),
            });
            this.authenticate(socket);
            return () => {
                subscription.unsubscribe();
                socket.complete();
            };
        });
    }

    protected openSocket(url: string): WebSocketSubject<AuditWsMessage> {
        return webSocket<AuditWsMessage>(url);
    }

    private authenticate(socket: WebSocketSubject<AuditWsMessage>): void {
        this.authorizationService.getToken().then((token) => socket.next({ type: AUDIT_WS_AUTH, payload: token }));
    }

    private socketUrl(): string {
        return environment.auditLogWsUrl;
    }
}
