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

import Map from 'ol/Map';
import { backgroundAttribution, basemapAttribution, frameOf, mapSnapshot, moveIntoSection, orthophotoAttribution, orthophotoLayers, roundBox } from './basemap-section';
import { ORTHOPHOTO_SERVICES, ORTHOPHOTO_STATES_MINZOOM } from './orthophoto-sources';

describe('mapSnapshot', () => {
    /** a map of 40 x 20 CSS pixels whose single layer canvas has twice the resolution, left half red, right half blue */
    const fakeMap = (): Map => {
        const viewport = document.createElement('div');
        const layer = document.createElement('div');
        layer.className = 'ol-layer';
        const canvas = document.createElement('canvas');
        canvas.width = 80;
        canvas.height = 40;
        canvas.style.transform = 'matrix(0.5, 0, 0, 0.5, 0, 0)';
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, 40, 40);
        ctx.fillStyle = '#0000ff';
        ctx.fillRect(40, 0, 40, 40);
        layer.appendChild(canvas);
        viewport.appendChild(layer);
        let rendered: (() => void) | undefined;
        return {
            once: (_: string, listener: () => void) => rendered = listener,
            render: () => rendered?.(),
            getSize: () => [40, 20],
            getViewport: () => viewport,
        } as unknown as Map;
    };

    it('draws the layers at one pixel per CSS pixel', async () => {
        const img = new Image();
        img.src = await mapSnapshot(fakeMap());
        await img.decode();

        expect([img.naturalWidth, img.naturalHeight]).toEqual([40, 20]);
        const canvas = document.createElement('canvas');
        canvas.width = 40;
        canvas.height = 20;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const left = ctx.getImageData(5, 10, 1, 1).data;
        const right = ctx.getImageData(35, 10, 1, 1).data;
        expect(left[0]).toBeGreaterThan(200);
        expect(left[2]).toBeLessThan(50);
        expect(right[2]).toBeGreaterThan(200);
        expect(right[0]).toBeLessThan(50);
    });

    it('hands out a jpeg, which a pdf renderer embeds without recompressing it', async () => {
        expect(await mapSnapshot(fakeMap())).toMatch(/^data:image\/jpeg;base64,/);
    });

    it('writes the attribution into the bottom right corner', async () => {
        const img = new Image();
        img.src = await mapSnapshot(fakeMap(), basemapAttribution(2026));
        await img.decode();

        const canvas = document.createElement('canvas');
        canvas.width = 40;
        canvas.height = 20;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        // the light box behind the text lies over the blue half, the top of that half stays blue
        expect(ctx.getImageData(38, 18, 1, 1).data[0]).toBeGreaterThan(150);
        expect(ctx.getImageData(38, 2, 1, 1).data[0]).toBeLessThan(50);
    });
});

describe('basemapAttribution', () => {
    it('names basemap.de and the year', () => {
        expect(basemapAttribution(2026)).toBe('© 2026 basemap.de / BKG | Datenquellen: © GeoBasis-DE');
    });
});

describe('moveIntoSection', () => {
    it('keeps the position when the section stays the same', () => {
        const section = [12.3, 51.3, 12.4, 51.4];

        const moved = moveIntoSection({ x: 0.25, y: 0.75 }, section, section);

        expect(moved.x).toBeCloseTo(0.25, 9);
        expect(moved.y).toBeCloseTo(0.75, 9);
    });

    it('follows the spot when the section is narrowed to its eastern half', () => {
        const moved = moveIntoSection({ x: 0.75, y: 0.4 }, [10, 50, 12, 52], [11, 50, 12, 52]);

        expect(moved.x).toBeCloseTo(0.5, 9);
        expect(moved.y).toBeCloseTo(0.4, 9);
    });

    it('puts the equator at the bottom edge of the northern half', () => {
        const moved = moveIntoSection({ x: 0.5, y: 0.5 }, [0, -10, 10, 10], [0, 0, 10, 10]);

        expect(moved.y).toBeCloseTo(1, 9);
    });

    it('measures the vertical position in Web Mercator, not in degrees', () => {
        // halfway down the image between 0° and 80° is about 57°, not 40°
        const moved = moveIntoSection({ x: 0.5, y: 0.5 }, [0, 0, 10, 80], [0, 40, 10, 80]);

        expect(moved.y).toBeCloseTo(0.728, 2);
    });

    it('returns to the original position when moved back', () => {
        const a = [8, 49, 9, 50];
        const b = [8.2, 49.1, 9.4, 50.3];

        const back = moveIntoSection(moveIntoSection({ x: 0.6, y: 0.3 }, a, b), b, a);

        expect(back.x).toBeCloseTo(0.6, 9);
        expect(back.y).toBeCloseTo(0.3, 9);
    });

    it('drops the position of a spot outside the new section', () => {
        expect(moveIntoSection({ x: 0.1, y: 0.5 }, [10, 50, 12, 52], [11, 50, 12, 52])).toEqual({ x: null, y: null });
    });

    it('leaves an element without a position as it is', () => {
        expect(moveIntoSection({ x: null, y: null }, [10, 50, 12, 52], [11, 50, 12, 52])).toEqual({ x: null, y: null });
    });
});

describe('orthophotoLayers', () => {
    it('stacks the overview below the sixteen states, which come in table order', () => {
        const layers = orthophotoLayers();

        expect(layers.length).toBe(17);
        const urls = layers.map(layer => layer.getSource()!.getUrls()![0]);
        expect(urls[0]).toBe('/orthophotos/EU');
        expect(urls.slice(1)).toEqual(ORTHOPHOTO_SERVICES.map(s => `/orthophotos/${s.state}`));
        expect(urls[1]).toBe('/orthophotos/TH');
    });

    it('draws the overview below zoom 12 and the states from zoom 12', () => {
        const [overview, ...states] = orthophotoLayers();

        expect(overview.getMaxZoom()).toBe(ORTHOPHOTO_STATES_MINZOOM);
        expect(overview.getMinZoom()).toBe(-Infinity);
        states.forEach(layer => {
            expect(layer.getMinZoom()).toBe(ORTHOPHOTO_STATES_MINZOOM);
            expect(layer.getMaxZoom()).toBe(Infinity);
        });
    });

    it('reads tiles back cross-origin, with the layers and format of the service', () => {
        const layers = orthophotoLayers();
        const hamburg = layers[1 + ORTHOPHOTO_SERVICES.findIndex(s => s.state === 'HH')].getSource()!;

        expect(hamburg.getParams()).toEqual(jasmine.objectContaining({
            LAYERS: 'dop_zeitreihe_unbelaubt', FORMAT: 'image/vnd.jpeg-png', TRANSPARENT: true, TIME: '2026',
        }));
        layers.forEach(layer => expect(layer.getSource()!.getTileGrid()!.getTileSize(0)).toBe(512));
        layers.forEach(layer => expect((layer.getSource() as unknown as { crossOrigin: string }).crossOrigin).toBe('anonymous'));
    });
});

describe('roundBox', () => {
    it('writes the box as plain decimals the proxy accepts, whatever OpenLayers wrote', () => {
        expect(roundBox('/orthophotos/EU?SERVICE=WMS&BBOX=1.1641532182693481e-10%2C5009377.085697311%2C1e-7%2C-5')).toBe(
            '/orthophotos/EU?SERVICE=WMS&BBOX=0,5009377.0857,0,-5');
    });

    it('leaves a url without a box alone', () => {
        expect(roundBox('/orthophotos/EU?SERVICE=WMS')).toBe('/orthophotos/EU?SERVICE=WMS');
    });
});

describe('frameOf', () => {
    const view = (rotation: number) => ({ getCenter: () => [12.37, 51.34], getResolution: () => 0.002, getRotation: () => rotation });

    it('scales the resolution so the image covers the ground the picker showed', () => {
        // the picker is 800 wide, the image 640: a pixel of the image covers a quarter more ground
        expect(frameOf(view(0), [800, 400], [640, 480]).resolution).toBeCloseTo(0.0025, 10);
    });

    it('carries the centre and the turn over unchanged', () => {
        const frame = frameOf(view(0.5), [800, 400], [640, 480]);

        expect(frame.center).toEqual([12.37, 51.34]);
        expect(frame.rotation).toBe(0.5);
    });
});

describe('orthophotoAttribution', () => {
    it('names only the states of the section, in one line', () => {
        const text = orthophotoAttribution([12.36, 51.33, 12.38, 51.35], 15, 2026);

        expect(text).toBe('© GeoSN, dl-de/by-2-0');
    });

    it('joins the credits of a section across a border with the year of the fetch', () => {
        const text = orthophotoAttribution([9.9, 51.2, 10.1, 51.5], 15, 2031);

        expect(text).toContain('© GDI-Th, CC BY 4.0');
        expect(text).toContain('Hessische Verwaltung');
        expect(text).toContain(' | ');
        expect(text).not.toContain('\n');
        expect(text).not.toContain('Bayerische');
        expect(text).toContain('LGLN (2031)');
    });

    it('adds the credit of the overview below zoom 12 and not from it', () => {
        expect(orthophotoAttribution([12.36, 51.33, 12.38, 51.35], 11, 2026)).toBe(
            '© GeoSN, dl-de/by-2-0 | © Europäische Union, enthält veränderte Copernicus Sentinel-Daten 2026');
        expect(orthophotoAttribution([12.36, 51.33, 12.38, 51.35], 12, 2026)).not.toContain('Copernicus');
    });

    it('has no credit for a section that shows nothing of either', () => {
        expect(orthophotoAttribution([2.3, 48.8, 2.4, 48.9], 15, 2026)).toBe('');
    });
});

describe('backgroundAttribution', () => {
    it('follows the background', () => {
        const section = [12.36, 51.33, 12.38, 51.35];

        expect(backgroundAttribution('map', section, 15)).toBe(basemapAttribution());
        expect(backgroundAttribution('aerial', section, 15)).toBe('© GeoSN, dl-de/by-2-0');
    });
});
