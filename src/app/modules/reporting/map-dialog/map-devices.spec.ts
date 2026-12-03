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

import { MapDevice, dirtyDevices, imageTooLarge, maxImageBytes, orphanDevices, placedDevices, unplacedDevices } from './map-devices';

const device = (patch: Partial<MapDevice>): MapDevice => ({
    id: 'd', name: 'd', position: null, original: null, unreadable: false, wasUnreadable: false, orphan: false, foreign: false, ...patch,
});

describe('map devices', () => {
    it('separates placed, unplaced and left-over devices', () => {
        const devices = [
            device({ id: 'a', position: { x: 0.1, y: 0.1 } }),
            device({ id: 'b' }),
            device({ id: 'c', orphan: true, position: { x: 0.2, y: 0.2 } }),
            device({ id: 'e', orphan: true }),
        ];
        expect(placedDevices(devices).map(d => d.id)).toEqual(['a']);
        expect(unplacedDevices(devices).map(d => d.id)).toEqual(['b']);
        expect(orphanDevices(devices).map(d => d.id)).toEqual(['c']);
    });

    it('lists a left-over device whose value cannot be read, which is the only place it can be cleared', () => {
        const devices = [device({ id: 'broken', orphan: true, unreadable: true, wasUnreadable: true })];
        expect(orphanDevices(devices).map(d => d.id)).toEqual(['broken']);
    });

    it('writes only what changed', () => {
        const same = { x: 0.5, y: 0.5 };
        const devices = [
            device({ id: 'unchanged', position: same, original: { ...same } }),
            device({ id: 'moved', position: { x: 0.6, y: 0.5 }, original: same }),
            device({ id: 'placed', position: same }),
            device({ id: 'removed', original: same }),
            device({ id: 'untouched' }),
        ];
        expect(dirtyDevices(devices).map(d => d.id)).toEqual(['moved', 'placed', 'removed']);
    });

    it('never writes a position of another origin, because the write cannot reach it', () => {
        const same = { x: 0.5, y: 0.5 };
        expect(dirtyDevices([device({ id: 'foreign', foreign: true, position: null, original: same })])).toEqual([]);
    });

    it('leaves an unreadable value alone until it is removed', () => {
        expect(dirtyDevices([device({ unreadable: true, wasUnreadable: true })])).toEqual([]);
        expect(dirtyDevices([device({ unreadable: false, wasUnreadable: true })]).length).toBe(1);
    });

    it('measures the image as the data URL it is stored in', () => {
        expect(imageTooLarge('x'.repeat(maxImageBytes))).toBeFalse();
        expect(imageTooLarge('x'.repeat(maxImageBytes + 1))).toBeTrue();
    });
});
