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

import { Injectable, InjectionToken, NgZone, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { IClientOptions } from 'mqtt';
import { environment } from '../../../environments/environment';
import { AUTH_CLIENT } from '../../core/services/auth-client';
import { AuthorizationService } from '../../core/services/authorization.service';

/** One event of a device as the platform broker carries it: the service it belongs to and the parsed payload. */
export interface DeviceEvent {
    /** The local id of the service, the last part of the topic. */
    serviceLocalId: string;
    /** The parsed JSON payload: one key per protocol segment name, plus optionally `timestamp_rfc3339nano`. */
    payload: unknown;
    receivedAt: Date;
}

/** The part of an mqtt.js client this service uses. It has no publish: the broker drops a session that publishes. */
export interface DeviceEventsClient {
    on(event: string, listener: (...args: never[]) => void): unknown;
    /** `granted` carries QoS 128 for a topic the broker refused; mqtt.js reports no error for that. */
    subscribe(topic: string, options: { qos: 0 }, callback?: (error: Error | null, granted?: { qos: number }[]) => void): unknown;
    end(force?: boolean): unknown;
}

export type DeviceEventsClientFactory = (url: string, options: IClientOptions) => DeviceEventsClient | Promise<DeviceEventsClient>;

/**
 * Creates the mqtt.js client. The library is loaded on first use, so it is a chunk of its own and
 * not part of the main bundle. Replaced in specs, which need no network.
 */
export const DEVICE_EVENTS_CLIENT_FACTORY = new InjectionToken<DeviceEventsClientFactory>('DEVICE_EVENTS_CLIENT_FACTORY', {
    providedIn: 'root',
    factory: () => async (url: string, options: IClientOptions) => {
        const connect = mqttConnect(await import('mqtt'));
        return connect(url, options) as unknown as DeviceEventsClient;
    },
});

type MqttModule = typeof import('mqtt');

/**
 * The connect function of mqtt.js. The browser build the bundler picks (`dist/mqtt.esm.js`) has a default export
 * only, while the typings and the Node build have named exports; a destructured `connect` is undefined in the browser.
 */
export function mqttConnect(module: MqttModule): MqttModule['connect'] {
    const connect = module.connect ?? (module as unknown as { default?: MqttModule }).default?.connect;
    if (typeof connect !== 'function') {
        throw new Error('mqtt.js has no connect function');
    }
    return connect;
}

/** The ingress closes a connection after 60 s of silence; a ping every 30 s keeps it open. */
export const KEEPALIVE_SECONDS = 30;
export const RETRY_START_MS = 500;
export const RETRY_MAX_MS = 30000;
/**
 * The connection is renewed this long before the token expires, so the broker never has to drop it. It is below
 * the 20 s under which the Keycloak client really issues a new token (UPDATE_MIN_VALIDITY of
 * keycloak-public-client.ts); above that, the renewal would get the same token back and reconnect again 5 s later.
 */
export const RENEW_BEFORE_EXPIRY_MS = 15000;
/** A renewal is never planned sooner than this after a connect, so a token that is nearly spent cannot make a loop. */
export const MIN_RENEW_DELAY_MS = 5000;
/** A token with less validity than this is renewed before it is used as the password; above RENEW_BEFORE_EXPIRY_MS. */
const MIN_TOKEN_VALIDITY_MS = 18000;
/** A token that still has less than this after a renewal is not sent: the renewal failed, the broker would refuse it. */
const MIN_USABLE_VALIDITY_MS = 5000;

export interface TokenClaims {
    sub: string;
    /** Expiry in milliseconds since the epoch. */
    expiresAt: number;
}

/** The subject and expiry of a JWT, read without verifying it; undefined when the token has no such claims. */
export function tokenClaims(token: string): TokenClaims | undefined {
    const part = token.split('.')[1];
    if (part === undefined) {
        return undefined;
    }
    try {
        const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
        const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
        if (typeof claims.sub === 'string' && claims.sub !== '' && typeof claims.exp === 'number') {
            return { sub: claims.sub, expiresAt: claims.exp * 1000 };
        }
    } catch {
        // not a JWT
    }
    return undefined;
}

/**
 * Follows the events of one device at the broker of the senergy-platform-connector (MQTT over WebSocket,
 * `environment.deviceEventsMqttUrl`). The broker takes the user id as username and the access token as
 * password, lets the user subscribe to `event/<owner>/<device local id>/<service local id or +>` only, and drops
 * the session when the token expires or when the client publishes. A refused login for an old token stays
 * refused, so every connect reads a token that is valid for a while, renewing it first where needed.
 *
 * mqtt.js reconnects with its own, unchanged password, so its reconnect is off; the service reconnects itself with
 * backoff from 0.5 s to 30 s and a new token each time, and renews the connection shortly before the token
 * expires. A hidden tab holds no connection. Without a URL the Observable never emits.
 */
@Injectable({
    providedIn: 'root',
})
export class DeviceEventsService {
    private authorizationService = inject(AuthorizationService);
    private authClient = inject(AUTH_CLIENT);
    private createClient = inject(DEVICE_EVENTS_CLIENT_FACTORY);
    private zone = inject(NgZone);

    /**
     * `onLive` is told true once the broker has granted the subscription and false when that connection is gone,
     * so a caller knows when the events cover the device and when it has to read the values itself.
     */
    watch(ownerId: string, localId: string, onLive: (live: boolean) => void = () => undefined): Observable<DeviceEvent> {
        return new Observable<DeviceEvent>((subscriber) => {
            const url = environment.deviceEventsMqttUrl;
            // an id with a wildcard would widen the subscription; the broker refuses it, so none is tried
            if (!url || /[+#]/.test(ownerId + localId) || ownerId === '' || localId === '') {
                return undefined;
            }
            // the access token is the MQTT password, so it travels only encrypted, except to a broker on this machine
            if (!isEncryptedOrLocal(url)) {
                console.error('deviceEventsMqttUrl must use wss://, live values are off');
                return undefined;
            }
            const prefix = 'event/' + ownerId + '/' + localId + '/';
            let client: DeviceEventsClient | undefined;
            let stopped = false;
            let generation = 0;
            let retry = RETRY_START_MS;
            let reconnectTimer: number | undefined;
            let renewTimer: number | undefined;
            let live = false;

            const setLive = (value: boolean) => {
                if (live !== value) {
                    live = value;
                    this.zone.run(() => onLive(value));
                }
            };

            const hidden = () => document.visibilityState === 'hidden';

            const closeClient = () => {
                setLive(false);
                const closing = client;
                client = undefined;
                generation++;
                clearTimeout(reconnectTimer);
                clearTimeout(renewTimer);
                reconnectTimer = renewTimer = undefined;
                try {
                    closing?.end(true);
                } catch {
                    // already closed
                }
            };

            const scheduleReconnect = () => {
                if (stopped || hidden()) {
                    return;
                }
                clearTimeout(reconnectTimer);
                reconnectTimer = window.setTimeout(connect, retry);
                retry = Math.min(2 * retry, RETRY_MAX_MS);
            };

            /** The connection of this generation is gone: forget it and try again later. */
            const lost = (own: number) => {
                if (own !== generation || stopped) {
                    return;
                }
                closeClient();
                scheduleReconnect();
            };

            const freshToken = async (): Promise<{ token: string; claims: TokenClaims }> => {
                let token = (await this.authorizationService.getToken()).replace(/^bearer\s+/i, '');
                let claims = tokenClaims(token);
                if (claims === undefined || claims.expiresAt - Date.now() < MIN_TOKEN_VALIDITY_MS) {
                    await this.authClient.updateToken();
                    token = (await this.authorizationService.getToken()).replace(/^bearer\s+/i, '');
                    claims = tokenClaims(token);
                }
                if (claims === undefined) {
                    throw new Error('the access token has no subject or expiry');
                }
                // updateToken answers false instead of failing when the session is gone or Keycloak is unreachable
                if (claims.expiresAt - Date.now() < MIN_USABLE_VALIDITY_MS) {
                    throw new Error('the access token is expired and could not be renewed');
                }
                return { token, claims };
            };

            const connect = async () => {
                closeClient();
                if (stopped || hidden()) {
                    return;
                }
                const own = generation;
                try {
                    const { token, claims } = await freshToken();
                    if (own !== generation || stopped) {
                        return;
                    }
                    const created = await this.createClient(url, {
                        protocolVersion: 4,
                        clean: true,
                        keepalive: KEEPALIVE_SECONDS,
                        clientId: 'web-ui-' + randomId(),
                        username: claims.sub,
                        password: token,
                        reconnectPeriod: 0,
                    });
                    if (own !== generation || stopped) {
                        created.end(true);
                        return;
                    }
                    client = created;
                    created.on('connect', () => {
                        if (own !== generation) {
                            return;
                        }
                        created.subscribe(prefix + '+', { qos: 0 }, (error, granted) => {
                            if (error || granted?.some(g => g.qos === 128)) {
                                lost(own);
                            } else if (own === generation) {
                                retry = RETRY_START_MS;
                                setLive(true);
                            }
                        });
                    });
                    created.on('message', (topic: string, payload: Uint8Array) => {
                        if (own !== generation || !topic.startsWith(prefix)) {
                            return;
                        }
                        let parsed: unknown;
                        try {
                            parsed = JSON.parse(new TextDecoder().decode(payload));
                        } catch {
                            return;
                        }
                        const event = { serviceLocalId: topic.slice(prefix.length), payload: parsed, receivedAt: new Date() };
                        this.zone.run(() => subscriber.next(event));
                    });
                    created.on('close', () => lost(own));
                    created.on('error', () => lost(own));
                    const delay = Math.max(claims.expiresAt - Date.now() - RENEW_BEFORE_EXPIRY_MS, MIN_RENEW_DELAY_MS);
                    renewTimer = window.setTimeout(() => {
                        retry = RETRY_START_MS;
                        void connect();
                    }, delay);
                } catch (e) {
                    // without this line a failure here only shows as a dialog that polls
                    console.warn('live device values: no connection to the broker', e);
                    if (own === generation) {
                        scheduleReconnect();
                    }
                }
            };

            const onVisibility = () => {
                if (stopped) {
                    return;
                }
                if (hidden()) {
                    closeClient();
                } else if (client === undefined && reconnectTimer === undefined) {
                    retry = RETRY_START_MS;
                    void connect();
                }
            };
            document.addEventListener('visibilitychange', onVisibility);
            void connect();

            return () => {
                stopped = true;
                live = false;
                document.removeEventListener('visibilitychange', onVisibility);
                closeClient();
            };
        });
    }
}

function isEncryptedOrLocal(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'wss:' || (parsed.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname));
    } catch {
        return false;
    }
}

function randomId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
