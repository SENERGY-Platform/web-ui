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

import {
    fitImage, formatMapPosition, MAP_POSITION_KEY, ownAttributesWithMapPosition, parseMapPosition, readMapPosition, toCanvasPoint, toRelativePosition
} from './map-position';

describe('parseMapPosition', () => {
    it('reads two fractions', () => {
        expect(parseMapPosition('0.25,0.5')).toEqual({ status: 'ok', position: { x: 0.25, y: 0.5 } });
        expect(parseMapPosition('0,1')).toEqual({ status: 'ok', position: { x: 0, y: 1 } });
    });

    it('treats a missing or empty value as none', () => {
        expect(parseMapPosition(undefined)).toEqual({ status: 'none' });
        expect(parseMapPosition('')).toEqual({ status: 'none' });
    });

    it('treats an unreadable value as invalid', () => {
        for (const value of ['abc', '0.5', '0.5,', ',0.5', '0.1,0.2,0.3', '{"x":0.1}', 'NaN,0.5', '1.5,0.5', '-0.1,0.5']) {
            expect(parseMapPosition(value).status).withContext(value).toBe('invalid');
        }
    });
});

describe('formatMapPosition', () => {
    it('writes the form parseMapPosition reads', () => {
        const text = formatMapPosition({ x: 1 / 3, y: 0.5 });
        expect(text).toBe('0.333333,0.5');
        expect(parseMapPosition(text).status).toBe('ok');
    });
});

describe('readMapPosition', () => {
    it('prefers the value of the own origin', () => {
        expect(readMapPosition([
            { key: MAP_POSITION_KEY, value: '0.1,0.1', origin: 'shared' },
            { key: MAP_POSITION_KEY, value: '0.2,0.2', origin: 'web-ui' },
        ])).toEqual({ status: 'ok', position: { x: 0.2, y: 0.2 }, origin: 'web-ui' });
    });

    it('names the origin of the value it read, so a foreign one can be told apart', () => {
        expect(readMapPosition([{ key: MAP_POSITION_KEY, value: '0.1,0.1', origin: 'other-app' }]))
            .toEqual({ status: 'ok', position: { x: 0.1, y: 0.1 }, origin: 'other-app' });
    });

    it('is none without the attribute and invalid with a broken one', () => {
        expect(readMapPosition(undefined)).toEqual({ status: 'none' });
        expect(readMapPosition([{ key: 'other', value: '1,1', origin: 'web-ui' }])).toEqual({ status: 'none' });
        expect(readMapPosition([{ key: MAP_POSITION_KEY, value: 'oops', origin: 'web-ui' }])).toEqual({ status: 'invalid' });
    });
});

describe('ownAttributesWithMapPosition', () => {
    const attributes = [
        { key: 'a', value: '1', origin: 'web-ui' },
        { key: 'offline', value: 'x', origin: 'shared' },
        { key: MAP_POSITION_KEY, value: '0.9,0.9', origin: 'web-ui' },
    ];

    it('replaces the position and sends no attribute of another origin', () => {
        expect(ownAttributesWithMapPosition(attributes, { x: 0.1, y: 0.2 })).toEqual([
            { key: 'a', value: '1', origin: 'web-ui' },
            { key: MAP_POSITION_KEY, value: '0.1,0.2', origin: 'web-ui' },
        ]);
    });

    it('drops only the position for null', () => {
        expect(ownAttributesWithMapPosition(attributes, null)).toEqual([{ key: 'a', value: '1', origin: 'web-ui' }]);
    });

    it('handles a device without attributes', () => {
        expect(ownAttributesWithMapPosition(undefined, null)).toEqual([]);
    });
});

describe('canvas conversion', () => {
    const image = { width: 200, height: 100 };
    const canvas = { width: 400, height: 400 };

    it('centres the image', () => {
        expect(fitImage(canvas, image)).toEqual({ ratio: 2, shiftX: 0, shiftY: 100 });
    });

    it('converts a point to fractions and back', () => {
        const layout = fitImage(canvas, image);
        expect(toRelativePosition({ x: 100, y: 150 }, layout, image)).toEqual({ x: 0.25, y: 0.25 });
        expect(toCanvasPoint({ x: 0.25, y: 0.25 }, layout, image)).toEqual({ x: 100, y: 150 });
    });

    it('keeps a position when the canvas is resized', () => {
        const position = toRelativePosition({ x: 100, y: 150 }, fitImage(canvas, image), image);
        const small = fitImage({ width: 200, height: 200 }, image);
        expect(toRelativePosition(toCanvasPoint(position!, small, image), small, image)).toEqual(position);
    });

    it('rejects a point beside the image and an image of no size', () => {
        const layout = fitImage(canvas, image);
        expect(toRelativePosition({ x: 100, y: 50 }, layout, image)).toBeNull();
        expect(toRelativePosition({ x: 100, y: 150 }, { ratio: NaN, shiftX: 0, shiftY: 0 }, image)).toBeNull();
    });
});
