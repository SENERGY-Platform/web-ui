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

import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { IClientOptions } from 'mqtt';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AUTH_CLIENT } from '../../core/services/auth-client';
import { AuthorizationService } from '../../core/services/authorization.service';
import {
    DEVICE_EVENTS_CLIENT_FACTORY, DeviceEvent, DeviceEventsClient, DeviceEventsService, KEEPALIVE_SECONDS, mqttConnect, RENEW_BEFORE_EXPIRY_MS, tokenClaims,
} from './device-events.service';

describe('mqttConnect', () => {
    // the module the bundler hands the browser, not a stand-in: its build has a default export only
    it('finds connect in the browser build of mqtt.js', async () => {
        expect(typeof mqttConnect(await import('mqtt'))).toBe('function');
    });

    it('takes a named connect as well as one on the default export', () => {
        const connect = () => undefined;
        expect(mqttConnect({ connect } as never)).toBe(connect as never);
        expect(mqttConnect({ default: { connect } } as never)).toBe(connect as never);
    });
});

/** stands in for an mqtt.js client; the spec drives its events */
class FakeClient implements DeviceEventsClient {
    handlers = new Map<string, (...args: never[]) => void>();
    subscriptions: { topic: string; options: { qos: 0 } }[] = [];
    ended = false;

    constructor(public url: string, public options: IClientOptions) {}

    on(event: string, listener: (...args: never[]) => void): this {
        this.handlers.set(event, listener);
        return this;
    }

    /** QoS the broker grants; 128 stands for a refused subscription */
    grantedQos = 0;

    subscribe(topic: string, options: { qos: 0 }, callback?: (error: Error | null, granted?: { qos: number }[]) => void): void {
        this.subscriptions.push({ topic, options });
        callback?.(null, [{ qos: this.grantedQos }]);
    }

    end(): void {
        this.ended = true;
    }

    fire(event: string, ...args: unknown[]): void {
        (this.handlers.get(event) as ((...a: unknown[]) => void) | undefined)?.(...args);
    }
}

function jwt(sub: string, expiresAt: number): string {
    const payload = btoa(JSON.stringify({ sub, exp: Math.floor(expiresAt / 1000) })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'e30.' + payload + '.sig';
}

describe('DeviceEventsService', () => {
    let service: DeviceEventsService;
    let clients: FakeClient[];
    let token: string;
    let updateToken: jasmine.Spy;
    let events: DeviceEvent[];
    let sub: Subscription | undefined;
    let visibility: DocumentVisibilityState;
    const url = 'wss://broker.example/mqtt';
    const originalUrl = environment.deviceEventsMqttUrl;

    const watch = () => {
        sub = service.watch('owner-1', 'local/1').subscribe(e => events.push(e));
        flushMicrotasks();
    };
    const setVisibility = (state: DocumentVisibilityState) => {
        visibility = state;
        document.dispatchEvent(new Event('visibilitychange'));
        flushMicrotasks();
    };

    beforeEach(() => {
        clients = [];
        events = [];
        visibility = 'visible';
        environment.deviceEventsMqttUrl = url;
        token = jwt('user-1', Date.now() + 10 * 60000);
        updateToken = jasmine.createSpy('updateToken').and.callFake(() => {
            token = jwt('user-1', Date.now() + 10 * 60000);
            return Promise.resolve(true);
        });
        spyOnProperty(document, 'visibilityState', 'get').and.callFake(() => visibility);
        TestBed.configureTestingModule({
            providers: [
                { provide: AuthorizationService, useValue: { getToken: () => Promise.resolve('Bearer ' + token) } },
                { provide: AUTH_CLIENT, useValue: { updateToken } },
                {
                    provide: DEVICE_EVENTS_CLIENT_FACTORY,
                    useValue: (u: string, options: IClientOptions) => {
                        const client = new FakeClient(u, options);
                        clients.push(client);
                        return client;
                    },
                },
            ],
        });
        service = TestBed.inject(DeviceEventsService);
    });

    afterEach(() => {
        sub?.unsubscribe();
        environment.deviceEventsMqttUrl = originalUrl;
    });

    it('connects with user id and token without the Bearer prefix, a clean session and no mqtt.js reconnect', fakeAsync(() => {
        watch();

        expect(clients.length).toBe(1);
        expect(clients[0].url).toBe(url);
        expect(clients[0].options).toEqual(jasmine.objectContaining({
            protocolVersion: 4, clean: true, keepalive: KEEPALIVE_SECONDS, reconnectPeriod: 0, username: 'user-1', password: token,
        }));
        expect(clients[0].options.clientId).toMatch(/^web-ui-[0-9a-f]{16}$/);
        expect(KEEPALIVE_SECONDS).toBe(30);
    }));

    it('subscribes to the services of the device with QoS 0 once connected, and never publishes', fakeAsync(() => {
        watch();
        expect(clients[0].subscriptions).toEqual([]);
        clients[0].fire('connect');

        expect(clients[0].subscriptions).toEqual([{ topic: 'event/owner-1/local/1/+', options: { qos: 0 } }]);
        expect('publish' in clients[0]).toBeFalse();
    }));

    it('reports live once the subscription is granted, and not live when the connection is gone', fakeAsync(() => {
        const states: boolean[] = [];
        sub = service.watch('owner-1', 'local/1', live => states.push(live)).subscribe();
        flushMicrotasks();
        expect(states).toEqual([]);
        clients[0].fire('connect');
        expect(states).toEqual([true]);
        clients[0].fire('close');
        expect(states).toEqual([true, false]);
    }));

    it('treats a subscription the broker refused as no connection', fakeAsync(() => {
        const states: boolean[] = [];
        sub = service.watch('owner-1', 'local/1', live => states.push(live)).subscribe();
        flushMicrotasks();
        clients[0].grantedQos = 128;
        clients[0].fire('connect');
        expect(states).toEqual([]);
        expect(clients[0].ended).toBeTrue();
    }));

    it('reports nothing after the caller unsubscribed', fakeAsync(() => {
        const states: boolean[] = [];
        sub = service.watch('owner-1', 'local/1', live => states.push(live)).subscribe();
        flushMicrotasks();
        clients[0].fire('connect');
        sub.unsubscribe();
        expect(states).toEqual([true]);
    }));

    it('emits the service local id and the parsed payload of a message, and skips what is not JSON', fakeAsync(() => {
        watch();
        const body = '{"metrics":"{\\"level\\": 42}"}';
        clients[0].fire('message', 'event/owner-1/local/1/svc-a', new TextEncoder().encode(body));
        clients[0].fire('message', 'event/owner-1/local/1/svc-a', new TextEncoder().encode('not json'));
        clients[0].fire('message', 'event/other/local/1/svc-a', new TextEncoder().encode(body));

        expect(events.length).toBe(1);
        expect(events[0].serviceLocalId).toBe('svc-a');
        expect(events[0].payload).toEqual({ metrics: '{"level": 42}' });
        expect(events[0].receivedAt instanceof Date).toBeTrue();
    }));

    it('reconnects with a fresh token after the connection closes, with backoff from 0.5 s doubling', fakeAsync(() => {
        watch();
        const first = token;
        clients[0].fire('close');
        token = jwt('user-1', Date.now() + 20 * 60000);

        tick(499);
        expect(clients.length).toBe(1);
        tick(1);
        flushMicrotasks();
        expect(clients.length).toBe(2);
        expect(clients[1].options.password).toBe(token);
        expect(clients[1].options.password).not.toBe(first);

        clients[1].fire('close'); // no successful subscribe in between: the wait doubles
        tick(999);
        expect(clients.length).toBe(2);
        tick(1);
        flushMicrotasks();
        expect(clients.length).toBe(3);
    }));

    it('starts the backoff over once a subscription succeeded, and caps it at 30 s', fakeAsync(() => {
        watch();
        for (let i = 0; i < 8; i++) {
            clients[clients.length - 1].fire('close');
            tick(30000);
            flushMicrotasks();
        }
        expect(clients.length).toBe(9);
        clients[8].fire('close');
        tick(29999);
        expect(clients.length).toBe(9);
        tick(1);
        flushMicrotasks();
        expect(clients.length).toBe(10);

        clients[9].fire('connect'); // the subscription succeeds: the next wait is 0.5 s again
        clients[9].fire('close');
        tick(500);
        flushMicrotasks();
        expect(clients.length).toBe(11);
    }));

    it('renews the token with the client before it is used when it is nearly spent', fakeAsync(() => {
        token = jwt('user-1', Date.now() + 10000);
        watch();

        expect(updateToken).toHaveBeenCalledTimes(1);
        expect(tokenClaims(clients[0].options.password as string)?.expiresAt).toBeGreaterThan(Date.now() + 60000);
    }));

    it('reconnects shortly before the token expires, with a new token', fakeAsync(() => {
        token = jwt('user-1', Date.now() + 120000);
        watch();
        token = jwt('user-1', Date.now() + 600000);

        tick(120000 - RENEW_BEFORE_EXPIRY_MS - 1000);
        expect(clients.length).toBe(1);
        tick(1000);
        flushMicrotasks();

        expect(clients.length).toBe(2);
        expect(clients[0].ended).toBeTrue();
        expect(clients[1].options.password).toBe(token);
    }));

    it('holds no connection in a hidden tab, and connects when the tab becomes visible', fakeAsync(() => {
        watch();
        setVisibility('hidden');
        expect(clients[0].ended).toBeTrue();

        tick(60000);
        flushMicrotasks();
        expect(clients.length).toBe(1);

        setVisibility('visible');
        expect(clients.length).toBe(2);
        expect(clients[1].ended).toBeFalse();
    }));

    it('does not connect while the tab is hidden at the start', fakeAsync(() => {
        visibility = 'hidden';
        watch();

        expect(clients.length).toBe(0);
        setVisibility('visible');
        expect(clients.length).toBe(1);
    }));

    it('opens no connection and never emits without a URL', fakeAsync(() => {
        environment.deviceEventsMqttUrl = '';
        watch();
        tick(60000);

        expect(clients.length).toBe(0);
        expect(events).toEqual([]);
    }));

    it('opens no connection for an id with a wildcard', fakeAsync(() => {
        sub = service.watch('owner-1', 'a+b').subscribe();
        flushMicrotasks();

        expect(clients.length).toBe(0);
    }));

    it('ends the connection on unsubscribe and does not reconnect', fakeAsync(() => {
        watch();
        sub?.unsubscribe();
        expect(clients[0].ended).toBeTrue();
        clients[0].fire('close');
        tick(60000);
        flushMicrotasks();

        expect(clients.length).toBe(1);
    }));

    it('does not log in with a token the client could not renew, and keeps trying with backoff', fakeAsync(() => {
        token = jwt('user-1', Date.now() + 2000);
        updateToken.and.callFake(() => Promise.resolve(false));
        watch();
        expect(clients.length).toBe(0);

        tick(500);
        flushMicrotasks();
        expect(clients.length).toBe(0);

        updateToken.and.callFake(() => {
            token = jwt('user-1', Date.now() + 10 * 60000);
            return Promise.resolve(true);
        });
        tick(1000);
        flushMicrotasks();
        expect(clients.length).toBe(1);
        expect(tokenClaims(clients[0].options.password as string)?.expiresAt).toBeGreaterThan(Date.now() + 60000);
    }));

    it('renews a token with 20 s or less left through the client, so the renewal brings a new one', fakeAsync(() => {
        token = jwt('user-1', Date.now() + 17000);
        watch();
        expect(updateToken).toHaveBeenCalledTimes(1);
        expect(clients.length).toBe(1);
        expect(tokenClaims(clients[0].options.password as string)?.expiresAt).toBeGreaterThan(Date.now() + 60000);
    }));

    it('opens no connection to an unencrypted broker other than a local one', fakeAsync(() => {
        environment.deviceEventsMqttUrl = 'ws://broker.example/mqtt';
        spyOn(console, 'error');
        watch();
        expect(clients.length).toBe(0);
        sub?.unsubscribe();

        environment.deviceEventsMqttUrl = 'ws://localhost:8080/mqtt';
        watch();
        expect(clients.length).toBe(1);
    }));

    it('tries again after a failed token read', fakeAsync(() => {
        const original = token;
        token = 'not a jwt';
        updateToken.and.callFake(() => Promise.resolve(false));
        watch();
        expect(clients.length).toBe(0);

        token = original;
        tick(500);
        flushMicrotasks();
        expect(clients.length).toBe(1);
    }));
});

describe('tokenClaims', () => {
    it('reads subject and expiry of a JWT', () => {
        expect(tokenClaims(jwt('u', 1_700_000_000_000))).toEqual({ sub: 'u', expiresAt: 1_700_000_000_000 });
    });

    it('gives undefined for a token without them', () => {
        expect(tokenClaims('abc')).toBeUndefined();
        expect(tokenClaims('a.b.c')).toBeUndefined();
        expect(tokenClaims('a.' + btoa('{"sub":"x"}') + '.c')).toBeUndefined();
    });
});
