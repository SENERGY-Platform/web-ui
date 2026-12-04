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

import { ORTHOPHOTO_OVERVIEW, ORTHOPHOTO_SERVICES, ORTHOPHOTO_TILE_SIZE, orthophotoPath, statesInSection } from './orthophoto-sources';

describe('ORTHOPHOTO_SERVICES', () => {
    it('lists the sixteen states once each, Thüringen first', () => {
        expect(ORTHOPHOTO_SERVICES[0].state).toBe('TH');
        expect(ORTHOPHOTO_SERVICES.length).toBe(16);
        expect(new Set(ORTHOPHOTO_SERVICES.map(s => s.state)).size).toBe(16);
    });

    it('gives every service and the overview an upstream, layers and a credit', () => {
        [...ORTHOPHOTO_SERVICES, ORTHOPHOTO_OVERVIEW].forEach(service => {
            expect(service.upstream).toMatch(/^https:\/\//);
            expect(service.layers).not.toBe('');
            expect(service.attribution(2026)).not.toBe('');
        });
    });

    it('asks for tiles of 512 pixels', () => {
        expect(ORTHOPHOTO_TILE_SIZE).toBe(512);
    });
});

describe('orthophotoPath', () => {
    it('is a path on the own origin', () => {
        expect(orthophotoPath('TH')).toBe('/orthophotos/TH');
        expect(orthophotoPath('EU')).toBe('/orthophotos/EU');
    });
});

describe('statesInSection', () => {
    it('finds the one state a section lies in', () => {
        expect(statesInSection([12.36, 51.33, 12.38, 51.35])).toEqual(['SN']);
    });

    it('finds every state a section across a border touches, in stacking order', () => {
        const states = statesInSection([9.9, 51.2, 10.1, 51.5]);

        expect(states).toContain('TH');
        expect(states).toContain('HE');
        expect(states).not.toContain('BY');
        expect(states).toEqual(ORTHOPHOTO_SERVICES.map(s => s.state).filter(s => states.includes(s)));
    });

    it('finds no state for a section outside Germany', () => {
        expect(statesInSection([2.3, 48.8, 2.4, 48.9])).toEqual([]);
    });

    it('finds the state a section lies wholly inside of, with no outline vertex in it', () => {
        // a few metres inside Bavaria, far from every vertex of its simplified outline
        expect(statesInSection([11.4, 48.9, 11.4001, 48.9001])).toEqual(['BY']);
    });

    it('leaves out the state a city state lies inside of', () => {
        // the outlines draw Berlin and Bremen without a hole in their neighbour
        expect(statesInSection([13.4, 52.51, 13.41, 52.52])).toEqual(['BE']);
        expect(statesInSection([8.8, 53.07, 8.81, 53.08])).toEqual(['HB']);
    });

    it('keeps the surrounding state for a section reaching out of the city state', () => {
        expect(statesInSection([13.4, 52.4, 13.8, 52.7])).toContain('BB');
    });
});
