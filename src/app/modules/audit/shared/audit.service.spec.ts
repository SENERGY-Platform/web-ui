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

import { fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { Subject, of } from 'rxjs';
import { WebSocketSubject } from 'rxjs/webSocket';
import { environment } from '../../../../environments/environment';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { LadonService } from '../../admin/permissions/shared/services/ladom.service';
import { AuditService } from './audit.service';
import { AuditEntry, AuditFilter, AuditWsMessage } from './audit.model';

/** Replaces the socket: the test pushes server messages in and reads what the client sent. */
class FakeSocket {
    readonly incoming = new Subject<AuditWsMessage>();
    readonly sent: AuditWsMessage[] = [];

    subscribe(observer: { next: (msg: AuditWsMessage) => void; error: (err: unknown) => void; complete: () => void }) {
        return this.incoming.subscribe(observer);
    }

    next(msg: AuditWsMessage) {
        this.sent.push(msg);
    }

    complete() {
        this.incoming.complete();
    }
}

class TestableAuditService extends AuditService {
    sockets: FakeSocket[] = [];
    openedUrls: string[] = [];

    protected override openSocket(url: string): WebSocketSubject<AuditWsMessage> {
        this.openedUrls.push(url);
        const socket = new FakeSocket();
        this.sockets.push(socket);
        return socket as unknown as WebSocketSubject<AuditWsMessage>;
    }
}

describe('AuditService', () => {
    let service: TestableAuditService;
    let http: HttpTestingController;
    let errorHandler: { handleErrorQuietly: jasmine.Spy };
    let ladon: { getUserAuthorizationsForURI: jasmine.Spy };
    const originalUrl = environment.auditLogUrl;
    const originalWsUrl = environment.auditLogWsUrl;

    beforeEach(() => {
        environment.auditLogUrl = 'https://api.example.org/audit-log';
        environment.auditLogWsUrl = 'wss://audit-log-ws.example.org/entries/ws';
        errorHandler = {
            handleErrorQuietly: jasmine.createSpy('handleErrorQuietly').and.callFake((_service: string, _method: string, result: unknown) => () => of(result)),
        };
        ladon = { getUserAuthorizationsForURI: jasmine.createSpy('getUserAuthorizationsForURI').and.returnValue({ GET: true }) };
        TestBed.configureTestingModule({
            providers: [
                TestableAuditService,
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: ErrorHandlerService, useValue: errorHandler },
                { provide: AuthorizationService, useValue: { getToken: () => Promise.resolve('Bearer token') } },
                { provide: LadonService, useValue: ladon },
            ],
        });
        service = TestBed.inject(TestableAuditService);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        environment.auditLogUrl = originalUrl;
        environment.auditLogWsUrl = originalWsUrl;
        http.verify();
    });

    describe('entries', () => {
        it('sends every set filter and the paging as query parameters', () => {
            service.entries({ resource_type: ['device', 'thing'], resource_id: 'urn:device:1', actor: ['me'], action: ['command'], limit: 5, offset: 10 }).subscribe();

            const req = http.expectOne((r) => r.url === 'https://api.example.org/audit-log/entries');
            expect(req.request.method).toBe('GET');
            expect(req.request.params.getAll('resource_type')).toEqual(['device', 'thing']);
            expect(req.request.params.get('resource_id')).toBe('urn:device:1');
            expect(req.request.params.getAll('actor')).toEqual(['me']);
            expect(req.request.params.getAll('action')).toEqual(['command']);
            expect(req.request.params.get('limit')).toBe('5');
            expect(req.request.params.get('offset')).toBe('10');
            req.flush({ entries: [], total: 0 });
        });

        it('passes the truncated flag through, so the total can be read as a lower bound', () => {
            let answer: unknown;
            service.entries({ limit: 25, offset: 0 }).subscribe((list) => (answer = list));

            http.expectOne((r) => r.url === 'https://api.example.org/audit-log/entries').flush({ entries: [], total: 1000, truncated: true });
            expect(answer).toEqual({ entries: [], total: 1000, truncated: true });
        });

        it('answers null when the request fails, so the caller can tell a failure from an empty result', () => {
            let answer: unknown = 'not called';
            service.entries({}).subscribe((list) => (answer = list));

            http.expectOne((r) => r.url === 'https://api.example.org/audit-log/entries').flush('boom', { status: 500, statusText: 'Server Error' });
            expect(answer).toBeNull();
            expect(errorHandler.handleErrorQuietly).toHaveBeenCalledWith('AuditService', 'entries', null);
        });
    });

    describe('actors', () => {
        it('loads the actors of the entries the caller may see', () => {
            let answer: unknown;
            service.actors().subscribe((list) => (answer = list));

            http.expectOne('https://api.example.org/audit-log/actors').flush([{ id: 'user-1', name: 'anna' }]);
            expect(answer).toEqual([{ id: 'user-1', name: 'anna' }]);
        });
    });

    describe('userHasReadAuthorization', () => {
        it('reads the cached rule for the audit log URL', () => {
            expect(service.userHasReadAuthorization()).toBeTrue();
            expect(ladon.getUserAuthorizationsForURI).toHaveBeenCalledWith('https://api.example.org/audit-log');
        });

        it('is false when the rule is missing or not GET', () => {
            ladon.getUserAuthorizationsForURI.and.returnValue(undefined);
            expect(service.userHasReadAuthorization()).toBeFalse();
            ladon.getUserAuthorizationsForURI.and.returnValue({ GET: false });
            expect(service.userHasReadAuthorization()).toBeFalse();
        });
    });

    describe('watch', () => {
        const filter: AuditFilter = { resource_type: ['device'], resource_id: '', actor: [], action: [] };
        const entry = { id: 'e1' } as AuditEntry;

        it('connects to the websocket of the audit log, authenticates and then sends the filter', fakeAsync(() => {
            const received: AuditEntry[] = [];
            const subscription = service.watch(filter).subscribe((e) => received.push(e));
            flushMicrotasks();

            expect(service.openedUrls).toEqual(['wss://audit-log-ws.example.org/entries/ws']);
            const socket = service.sockets[0];
            expect(socket.sent).toEqual([{ type: 'auth', payload: 'Bearer token' }]);

            socket.incoming.next({ type: 'auth_ok' });
            expect(socket.sent[1]).toEqual({ type: 'filter', payload: filter });

            socket.incoming.next({ type: 'filter_ok' });
            socket.incoming.next({ type: 'entry', payload: entry });
            expect(received).toEqual([entry]);

            subscription.unsubscribe();
        }));

        it('authenticates again when the server asks for it, and filters again after the new authentication', fakeAsync(() => {
            const subscription = service.watch(filter).subscribe();
            flushMicrotasks();
            const socket = service.sockets[0];
            socket.incoming.next({ type: 'auth_ok' });

            socket.incoming.next({ type: 'auth_request' });
            flushMicrotasks();
            expect(socket.sent[2]).toEqual({ type: 'auth', payload: 'Bearer token' });

            socket.incoming.next({ type: 'auth_ok' });
            expect(socket.sent[3]).toEqual({ type: 'filter', payload: filter });

            subscription.unsubscribe();
        }));

        it('ends with an error when the server reports one', fakeAsync(() => {
            let failure: unknown;
            const subscription = service.watch(filter).subscribe({ error: (err) => (failure = err) });
            flushMicrotasks();

            service.sockets[0].incoming.next({ type: 'error', payload: 'invalid auth token' });
            expect((failure as Error).message).toBe('invalid auth token');

            subscription.unsubscribe();
        }));

        it('closes the socket when the subscriber leaves', fakeAsync(() => {
            const subscription = service.watch(filter).subscribe();
            flushMicrotasks();
            const socket = service.sockets[0];
            const completed = spyOn(socket, 'complete').and.callThrough();

            subscription.unsubscribe();
            expect(completed).toHaveBeenCalled();
        }));
    });
});
