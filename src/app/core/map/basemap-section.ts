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
import View from 'ol/View';
import ImageTile from 'ol/ImageTile';
import BaseLayer from 'ol/layer/Base';
import TileLayer from 'ol/layer/Tile';
import VectorTileLayer from 'ol/layer/VectorTile';
import { transformExtent, useGeographic } from 'ol/proj';
import TileWMS from 'ol/source/TileWMS';
import { createXYZ } from 'ol/tilegrid';
import {
    ORTHOPHOTO_OVERVIEW,
    ORTHOPHOTO_SERVICES,
    ORTHOPHOTO_STATES_MINZOOM,
    ORTHOPHOTO_TILE_SIZE,
    OrthophotoSource,
    OrthophotoSourceId,
    orthophotoPath,
    statesInSection,
} from './orthophoto-sources';

/** A section of the map as [west, south, east, north] in degrees */
export type MapSection = number[];

/**
 * The part of the map an image is drawn from. A turned view is not a box, so it is given as its centre, the ground
 * one pixel covers at the image's own size, and how far it is turned.
 */
export interface MapFrame {
    /** [lon, lat] in degrees */
    center: number[];
    /** degrees per pixel of the rendered image */
    resolution: number;
    /** radians, clockwise, as OpenLayers counts a view rotation */
    rotation: number;
}

/**
 * The frame that shows the same ground as a view of `size` pixels, rendered at `renderSize` instead. Only the
 * resolution changes with the size; the picker and the image share their aspect ratio.
 */
export function frameOf(view: { getCenter(): number[] | undefined; getResolution(): number | undefined; getRotation(): number }, size: number[], renderSize: number[]): MapFrame {
    return {
        center: view.getCenter() ?? [0, 0],
        resolution: (view.getResolution() ?? 0) * size[0] / renderSize[0],
        rotation: view.getRotation(),
    };
}

/** The vector style of basemap.de the dashboard draws its map with */
const basemapStyleUrl = 'https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/styles/bm_web_col.json';

/**
 * The basemap of basemap.de, drawn from vector tiles, so it stays sharp at any zoom. It covers Germany and its
 * borders; elsewhere the map stays empty. Resolves once the style is applied. The style library is loaded only
 * here, since it is needed only while a section is chosen or drawn.
 */
export async function basemapLayer(): Promise<VectorTileLayer> {
    const { applyBackground, applyStyle } = await import('ol-mapbox-style');
    const layer = new VectorTileLayer({ declutter: true });
    await Promise.all([
        // a font the browser lacks would be fetched from a CDN, the text takes the app's fonts instead
        applyStyle(layer, basemapStyleUrl, { webfonts: 'data:text/css,' }),
        applyBackground(layer, basemapStyleUrl),
    ]);
    return layer;
}

/** The credit the licence of basemap.de asks for, with the year the tiles were fetched in */
export function basemapAttribution(year = new Date().getFullYear()): string {
    return `© ${year} basemap.de / BKG | Datenquellen: © GeoBasis-DE`;
}

/** What the section is drawn on: the vector map of basemap.de or the aerial photographs of the states */
export type MapBackground = 'map' | 'aerial';

/**
 * The proxy accepts a box only as four plain decimal numbers. OpenLayers writes a tile edge that lies on the
 * prime meridian as a float residue like 1e-9, which is rounded away here.
 */
export function roundBox(url: string): string {
    return url.replace(/([?&]BBOX=)([^&]*)/, (_, key: string, box: string) =>
        key + decodeURIComponent(box).split(',').map(n => String(Math.round(Number(n) * 1e4) / 1e4)).join(','));
}

function orthophotoLayer(id: OrthophotoSourceId, source: OrthophotoSource): TileLayer<TileWMS> {
    return new TileLayer({
        source: new TileWMS({
            url: orthophotoPath(id),
            // the proxy fixes every other parameter, the client's are the same values and are dropped there
            params: { LAYERS: source.layers, FORMAT: source.format ?? 'image/png', TRANSPARENT: true, ...source.params },
            tileGrid: createXYZ({ tileSize: ORTHOPHOTO_TILE_SIZE }),
            hidpi: false,
            // a canvas that has drawn a tile without cross-origin access cannot be read back into the snapshot
            crossOrigin: 'anonymous',
            tileLoadFunction: (tile, src) => ((tile as ImageTile).getImage() as HTMLImageElement).src = roundBox(src),
        }),
    });
}

/**
 * The aerial photographs: the overview below {@link ORTHOPHOTO_STATES_MINZOOM}, from there the sixteen states, the
 * bottom of the stack first. A layer with a `maxZoom` is shown below that zoom, one with a `minZoom` from it in.
 */
export function orthophotoLayers(): TileLayer<TileWMS>[] {
    const overview = orthophotoLayer('EU', ORTHOPHOTO_OVERVIEW);
    overview.setMaxZoom(ORTHOPHOTO_STATES_MINZOOM);
    const states = ORTHOPHOTO_SERVICES.map(service => {
        const layer = orthophotoLayer(service.state, service);
        layer.setMinZoom(ORTHOPHOTO_STATES_MINZOOM);
        return layer;
    });
    return [overview, ...states];
}

/**
 * One line with the credits of the states the section touches, and of the overview where the section is drawn
 * below {@link ORTHOPHOTO_STATES_MINZOOM}. Empty when the section shows nothing of either.
 */
export function orthophotoAttribution(section: MapSection, zoom: number, year = new Date().getFullYear()): string {
    const credits = ORTHOPHOTO_SERVICES.filter(s => statesInSection(section).includes(s.state)).map(s => s.attribution(year));
    if (zoom < ORTHOPHOTO_STATES_MINZOOM) {
        credits.push(ORTHOPHOTO_OVERVIEW.attribution(year));
    }
    return credits.join(' | ');
}

/** The credit for what a section shows on the given background, which is what is written into the image */
export function backgroundAttribution(background: MapBackground, section: MapSection, zoom: number): string {
    return background === 'aerial' ? orthophotoAttribution(section, zoom) : basemapAttribution();
}

/** Writes the credit into the bottom right corner of the image, smaller where the image is too narrow for it */
function drawAttribution(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, text: string) {
    const padding = 3;
    const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `11px ${family}`;
    const fontSize = 11 * Math.min(1, (canvas.width - 2 * padding) / ctx.measureText(text).width);
    ctx.font = `${fontSize}px ${family}`;
    const width = ctx.measureText(text).width + 2 * padding;
    const height = fontSize + 2 * padding;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fillRect(canvas.width - width, canvas.height - height, width, height);
    ctx.fillStyle = '#333';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width - width + padding, canvas.height - height / 2);
}

/**
 * Draws what the map shows into a single image, one pixel per CSS pixel, which keeps it in the size range
 * of an uploaded image, with the attribution written into it, so it stays with the image. Resolves once the
 * tiles of the section are loaded. Rejects when a layer cannot be read back, which is the case for a tile
 * source without cross-origin access.
 */
export function mapSnapshot(map: Map, attribution?: string): Promise<string> {
    return new Promise((resolve, reject) => {
        map.once('rendercomplete', () => {
            try {
                const size = map.getSize();
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                if (size === undefined || ctx === null) {
                    reject(new Error('the map is not rendered'));
                    return;
                }
                canvas.width = Math.round(size[0]);
                canvas.height = Math.round(size[1]);
                map.getViewport()?.querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer').forEach(layer => {
                    if (layer.width === 0) {
                        return;
                    }
                    // a layer canvas is placed in the viewport by a CSS transform, which maps its pixels to CSS pixels
                    const m = layer.style.transform.match(/^matrix\(([^(]*)\)$/)?.[1].split(',').map(Number)
                        ?? [parseFloat(layer.style.width) / layer.width, 0, 0, parseFloat(layer.style.height) / layer.height, 0, 0];
                    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
                    ctx.drawImage(layer, 0, 0);
                });
                if (attribution !== undefined) {
                    drawAttribution(canvas, ctx, attribution);
                }
                // JPEG rather than WebP of the same size: a PDF renderer embeds a JPEG unchanged and
                // has to decode and recompress anything else, which turned three 60 KB plans into 1.5 MB.
                resolve(canvas.toDataURL('image/jpeg', 0.9));
            } catch (e) {
                reject(e);
            }
        });
        map.render();
    });
}

/**
 * Draws a section at the size the widget shows it, independent of the map it was chosen on, so the tiles are
 * those of the widget's resolution. Resolves with the image and the section it covers, which differs from the
 * requested one by less than a pixel. Always upright; a caller that turns its view uses {@link renderFrame}.
 */
export function renderSection(section: MapSection, size: number[], background: MapBackground = 'map'): Promise<{ image: string; section: MapSection }> {
    return render(view => view.fit(section, { size }), size, background);
}

/**
 * Draws a turned view, which a box cannot describe. The image keeps the turn: it is stored as a picture, so what
 * is up in it is decided here and cannot be changed afterwards without choosing the section again.
 */
export function renderFrame(frame: MapFrame, size: number[], background: MapBackground = 'map'): Promise<{ image: string; section: MapSection }> {
    return render(view => {
        view.setCenter(frame.center);
        view.setResolution(frame.resolution);
        view.setRotation(frame.rotation);
    }, size, background);
}

async function render(place: (view: View) => void, size: number[], background: MapBackground): Promise<{ image: string; section: MapSection }> {
    useGeographic();
    // the style has to be applied before the first render, or that render completes with nothing drawn
    const layers: BaseLayer[] = background === 'aerial' ? orthophotoLayers() : [await basemapLayer()];
    // laid out but out of sight, a map renders only into an element with a size
    const target = document.createElement('div');
    target.style.cssText = `position: fixed; left: -100000px; top: 0; width: ${size[0]}px; height: ${size[1]}px;`;
    document.body.appendChild(target);
    const map = new Map({
        target,
        pixelRatio: 1,
        controls: [],
        interactions: [],
        layers,
        view: new View({}),
    });
    try {
        place(map.getView());
        // for a turned view this is the axis-aligned box around it, so it covers the picture and a little beyond
        const covered = map.getView().calculateExtent(size);
        const attribution = backgroundAttribution(background, covered, map.getView().getZoom() ?? 0);
        return { image: await mapSnapshot(map, attribution || undefined), section: covered };
    } finally {
        map.setTarget(undefined);
        target.remove();
    }
}

/**
 * The position a placement has in another section, pointing at the same spot on the map. Positions are
 * fractions of the image, and the image is linear in Web Mercator, not in degrees. A spot outside the
 * other section has no position there.
 */
export function moveIntoSection(position: { x: number | null; y: number | null }, from: MapSection, to: MapSection): { x: number | null; y: number | null } {
    if (position.x === null || position.y === null) {
        return position;
    }
    const [fromWest, fromSouth, fromEast, fromNorth] = transformExtent(from, 'EPSG:4326', 'EPSG:3857');
    const [toWest, toSouth, toEast, toNorth] = transformExtent(to, 'EPSG:4326', 'EPSG:3857');
    const mercatorX = fromWest + position.x * (fromEast - fromWest);
    const mercatorY = fromNorth - position.y * (fromNorth - fromSouth);
    const x = (mercatorX - toWest) / (toEast - toWest);
    const y = (toNorth - mercatorY) / (toNorth - toSouth);
    if (x < 0 || x > 1 || y < 0 || y > 1) {
        return { x: null, y: null };
    }
    return { x, y };
}
