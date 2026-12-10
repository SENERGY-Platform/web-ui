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


export type JsonTokenKind = 'key' | 'string' | 'number' | 'literal' | 'punctuation' | 'space';

export interface JsonToken {
    text: string;
    kind: JsonTokenKind;
}

export type JsonChangeKind = 'added' | 'removed' | 'changed';

/** One leaf that differs between two JSON values; path in JavaScript notation, e.g. attributes[2].value. */
export interface JsonChange {
    path: string;
    kind: JsonChangeKind;
    before?: unknown;
    after?: unknown;
}

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])|(\s+)/g;

/** Splits JSON text into tokens for highlighting; text it does not recognise stays as punctuation. */
export function jsonTokens(text: string): JsonToken[] {
    const tokens: JsonToken[] = [];
    let last = 0;
    for (const match of text.matchAll(TOKEN)) {
        const index = match.index ?? 0;
        if (index > last) {
            tokens.push({ text: text.slice(last, index), kind: 'punctuation' });
        }
        if (match[1] !== undefined) {
            tokens.push({ text: match[1], kind: match[2] !== undefined ? 'key' : 'string' });
            if (match[2] !== undefined) {
                tokens.push({ text: match[2], kind: 'punctuation' });
            }
        } else if (match[3] !== undefined) {
            tokens.push({ text: match[3], kind: 'number' });
        } else if (match[4] !== undefined) {
            tokens.push({ text: match[4], kind: 'literal' });
        } else if (match[5] !== undefined) {
            tokens.push({ text: match[5], kind: 'punctuation' });
        } else {
            tokens.push({ text: match[0], kind: 'space' });
        }
        last = index + match[0].length;
    }
    if (last < text.length) {
        tokens.push({ text: text.slice(last), kind: 'punctuation' });
    }
    return tokens;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function childPath(path: string, key: string | number): string {
    if (typeof key === 'number') {
        return `${path}[${key}]`;
    }
    if (IDENTIFIER.test(key)) {
        return path ? `${path}.${key}` : key;
    }
    return `${path}[${JSON.stringify(key)}]`;
}

/**
 * Leaves that differ between two JSON values. Objects are compared by key, so a different key order is no change;
 * arrays by position. undefined stands for a missing value, as before a creation or after a deletion.
 */
export function jsonDiff(before: unknown, after: unknown, path = ''): JsonChange[] {
    if (isRecord(before) && isRecord(after)) {
        const keys = [...Object.keys(after), ...Object.keys(before).filter((key) => !(key in after))];
        return keys.flatMap((key) => jsonDiff(before[key], after[key], childPath(path, key)));
    }
    if (Array.isArray(before) && Array.isArray(after)) {
        const length = Math.max(before.length, after.length);
        return Array.from({ length }, (_, i) => jsonDiff(before[i], after[i], childPath(path, i))).flat();
    }
    if (before === undefined && after === undefined) {
        return [];
    }
    if (before === undefined) {
        return isRecord(after) ? jsonDiff({}, after, path) : [{ path, kind: 'added', after }];
    }
    if (after === undefined) {
        return isRecord(before) ? jsonDiff(before, {}, path) : [{ path, kind: 'removed', before }];
    }
    return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ path, kind: 'changed', before, after }];
}

export type JsonLineKind = 'same' | 'removed' | 'added';

/** One line of indented JSON, marked as unchanged, only before, or only after. */
export interface JsonLine {
    kind: JsonLineKind;
    tokens: JsonToken[];
}

function valueLines(prefix: string, value: unknown, indent: string, comma: boolean, kind: JsonLineKind): JsonLine[] {
    const text = JSON.stringify(value, null, 2).split('\n');
    return text.map((line, i) => {
        const head = i === 0 ? indent + prefix : indent;
        const tail = i === text.length - 1 && comma ? ',' : '';
        return { kind, tokens: jsonTokens(head + line + tail) };
    });
}

function diffLines(key: string | number | null, before: unknown, after: unknown, indent: string, comma: boolean): JsonLine[] {
    const prefix = typeof key === 'string' ? JSON.stringify(key) + ': ' : '';
    const bothRecords = isRecord(before) && isRecord(after);
    const bothArrays = Array.isArray(before) && Array.isArray(after);
    if ((bothRecords || bothArrays) && JSON.stringify(before) !== JSON.stringify(after)) {
        const [open, close] = bothArrays ? ['[', ']'] : ['{', '}'];
        const children: (string | number)[] = bothArrays
            ? Array.from({ length: Math.max((before as unknown[]).length, (after as unknown[]).length) }, (_, i) => i)
            : [...Object.keys(after as object), ...Object.keys(before as object).filter((k) => !(k in (after as object)))];
        const b = before as Record<string | number, unknown>;
        const a = after as Record<string | number, unknown>;
        return [
            { kind: 'same', tokens: jsonTokens(indent + prefix + open) },
            ...children.flatMap((child, i) => diffLines(child, b[child], a[child], indent + '  ', i < children.length - 1)),
            { kind: 'same', tokens: jsonTokens(indent + close + (comma ? ',' : '')) },
        ];
    }
    if (before !== undefined && after !== undefined && JSON.stringify(before) === JSON.stringify(after)) {
        return valueLines(prefix, after, indent, comma, 'same');
    }
    return [
        ...(before === undefined ? [] : valueLines(prefix, before, indent, comma, 'removed')),
        ...(after === undefined ? [] : valueLines(prefix, after, indent, comma, 'added')),
    ];
}

/**
 * Both JSON values as one indented document, each difference at the place it occurs: the old value as a removed
 * line, the new one as an added line below it. Objects match by key and arrays by position, as in jsonDiff.
 * With one side missing the other is shown unmarked, since every line would be marked.
 */
export function jsonDiffLines(before: unknown, after: unknown): JsonLine[] {
    if (before === undefined || before === null || after === undefined || after === null) {
        const value = before ?? after;
        return value === undefined || value === null ? [] : valueLines('', value, '', false, 'same');
    }
    return diffLines(null, before, after, '', false);
}

/**
 * The one changed leaf as a removed and an added line, keyed by its path, when the change is exactly one
 * value that is not itself an object or array; otherwise null.
 */
export function singleChangeLines(before: unknown, after: unknown): JsonLine[] | null {
    if (before === undefined || before === null || after === undefined || after === null) {
        return null;
    }
    const changes = jsonDiff(before, after);
    if (changes.length !== 1 || [changes[0].before, changes[0].after].some((v) => v !== null && typeof v === 'object')) {
        return null;
    }
    const change = changes[0];
    const line = (kind: JsonLineKind, value: unknown): JsonLine => ({
        kind,
        tokens: [{ text: change.path || '(value)', kind: 'key' }, { text: ': ', kind: 'punctuation' }, ...jsonTokens(JSON.stringify(value))],
    });
    return [
        ...(change.before === undefined ? [] : [line('removed', change.before)]),
        ...(change.after === undefined ? [] : [line('added', change.after)]),
    ];
}
