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

import { JsonLine, jsonDiff, jsonDiffLines, jsonTokens, singleChangeLines } from './json-view';

function text(lines: JsonLine[]): string[] {
    return lines.map((line) => (line.kind === 'removed' ? '-' : line.kind === 'added' ? '+' : ' ') + line.tokens.map((t) => t.text).join(''));
}

describe('json-view', () => {
    it('tells keys from string values', () => {
        const kinds = jsonTokens('{"a": "b", "n": 1, "t": true}').filter((t) => t.kind !== 'punctuation' && t.kind !== 'space');
        expect(kinds.map((t) => t.kind)).toEqual(['key', 'string', 'key', 'number', 'key', 'literal']);
    });

    it('finds changed, added and removed leaves regardless of key order', () => {
        expect(jsonDiff({ a: 1, b: { c: 2 }, d: [1] }, { b: { c: 3 }, a: 1, d: [1, 2], e: 'x' })).toEqual([
            { path: 'b.c', kind: 'changed', before: 2, after: 3 },
            { path: 'd[1]', kind: 'added', after: 2 },
            { path: 'e', kind: 'added', after: 'x' },
        ]);
    });

    it('marks a changed value in place, old line above the new one', () => {
        expect(text(jsonDiffLines({ id: 'x', name: 'old', tags: [1] }, { id: 'x', name: 'new', tags: [1] }))).toEqual([
            ' {',
            '   "id": "x",',
            '-  "name": "old",',
            '+  "name": "new",',
            '   "tags": [',
            '     1',
            '   ]',
            ' }',
        ]);
    });

    it('marks a whole removed or added member', () => {
        expect(text(jsonDiffLines({ a: 1, b: { c: 2 } }, { a: 1 }))).toEqual([' {', '   "a": 1,', '-  "b": {', '-    "c": 2', '-  }', ' }']);
    });

    it('shows a single side unmarked', () => {
        expect(text(jsonDiffLines(undefined, { a: 1 }))).toEqual([' {', '   "a": 1', ' }']);
    });

    it('reduces one changed value to two lines keyed by its path', () => {
        expect(text(singleChangeLines({ attributes: [{ value: 'a' }] }, { attributes: [{ value: 'b' }] }) ?? [])).toEqual([
            '-attributes[0].value: "a"',
            '+attributes[0].value: "b"',
        ]);
    });

    it('does not reduce more than one changed leaf or a creation', () => {
        expect(singleChangeLines({ a: 1, b: 1 }, { a: 2, b: 2 })).toBeNull();
        expect(singleChangeLines({ a: 1 }, { a: 1, b: { c: 1, d: 2 } })).toBeNull();
        expect(singleChangeLines(undefined, { a: 1 })).toBeNull();
    });
});
