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

export type AuditAction = 'create' | 'update' | 'delete' | 'rights' | 'command' | 'apply' | 'resync';

/** Actions the audit log records, in the order of the filter. */
export const AUDIT_ACTIONS: AuditAction[] = ['create', 'update', 'delete', 'rights', 'command', 'apply', 'resync'];

/** Display names of the actions, in the filter and in the table. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
    create: 'Create',
    update: 'Update',
    delete: 'Delete',
    rights: 'Rights',
    command: 'Command',
    apply: 'Apply',
    resync: 'Resync',
};

export interface AuditActor {
    id: string;
    name?: string;
    /** user, service, system or unknown */
    type: string;
    /** Client of the token, e.g. meter-extractor */
    client?: string;
}

export interface AuditResource {
    type: string;
    id: string;
}

export interface AuditResult {
    code: number;
    message?: string;
}

export type AuditObject = Record<string, unknown>;

export interface AuditEntry {
    id: string;
    source: { topic: string; partition: number; offset: number };
    time: string;
    received_at: string;
    actor: AuditActor;
    action: AuditAction;
    resource: AuditResource;
    owner_id?: string;
    request_id?: string;
    /** direct, or cascade for a change that followed another one */
    cause: string;
    previous: AuditObject | null;
    current: AuditObject | null;
    result?: AuditResult;
    details?: AuditObject;
}

export interface AuditEntryList {
    entries: AuditEntry[];
    /** A lower bound when truncated is set */
    total: number;
    truncated?: boolean;
}

export interface AuditActorInfo {
    id: string;
    name?: string;
}

export interface AuditQuery {
    resource_type?: string[];
    resource_id?: string;
    actor?: string[];
    action?: string[];
    limit?: number;
    offset?: number;
}

/** Selection of the websocket feed; empty fields do not filter. */
export interface AuditFilter {
    resource_type: string[];
    resource_id: string;
    actor: string[];
    action: string[];
}

export interface AuditWsMessage {
    type: string;
    payload?: unknown;
}

export const AUDIT_WS_AUTH = 'auth';
export const AUDIT_WS_AUTH_OK = 'auth_ok';
export const AUDIT_WS_AUTH_REQUEST = 'auth_request';
export const AUDIT_WS_FILTER = 'filter';
export const AUDIT_WS_ENTRY = 'entry';
export const AUDIT_WS_ERROR = 'error';

/** Resource types the audit log records, in the order of the filter. */
export const AUDIT_RESOURCE_TYPES: string[] = [
    'device',
    'hub',
    'thing',
    'graph',
    'device-group',
    'location',
    'device-type',
    'protocol',
    'concept',
    'characteristic',
    'aspect',
    'aspect-class',
    'function',
    'device-class',
    'meter-extractor-job',
];

/** Value of a recorded object, e.g. the reading of a command, as text. Null and missing values are a dash. */
export function valueLabel(value: unknown): string {
    if (value === null || value === undefined) {
        return '-';
    }
    if (typeof value === 'object') {
        return JSON.stringify(value);
    }
    return String(value);
}

/** The value a device command sent. */
export function commandInput(entry: AuditEntry): unknown {
    return entry.details?.['input'];
}

/** The value a device command replaced: the value of the measuring service before the command. */
export function commandPrevious(entry: AuditEntry): unknown {
    return entry.previous?.['value'];
}

export function actorLabel(actor: AuditActor): string {
    return actor.name || actor.id;
}

export function resultLabel(result?: AuditResult): string {
    if (!result) {
        return '-';
    }
    return result.message ? `${result.code}: ${result.message}` : String(result.code);
}

/** Resource type as a word in a sentence, e.g. device group. */
export function resourceTypeLabel(type: string): string {
    return type === 'meter-extractor-job' ? 'document job' : type.replace(/-/g, ' ');
}

/** A recorded value as plain text; an object with a single field, such as {"energy": 1230.1}, shows that field's value. */
export function plainValue(value: unknown): string {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const values = Object.values(value);
        if (values.length === 1 && typeof values[0] !== 'object') {
            return String(values[0]);
        }
    }
    return valueLabel(value);
}

/** Top-level fields whose value differs between the state before and after a change, in the order of the newer state. */
export function changedFields(entry: AuditEntry): string[] {
    if (!entry.previous || !entry.current) {
        return [];
    }
    const before = entry.previous;
    const after = entry.current;
    const keys = [...Object.keys(after), ...Object.keys(before).filter((key) => !(key in after))];
    return keys.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}
