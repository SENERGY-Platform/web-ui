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

import federalStates from './federal-states.json';
import { MapSection } from './basemap-section';

/** ISO 3166-2 subdivision code of a federal state without the `DE-` */
export type FederalState = 'BB' | 'BE' | 'BW' | 'BY' | 'HB' | 'HE' | 'HH' | 'MV' | 'NI' | 'NW' | 'RP' | 'SH' | 'SL' | 'SN' | 'ST' | 'TH';

/** Where an orthophoto source is asked for: a state, or the overview */
export type OrthophotoSourceId = FederalState | 'EU';

/** One WMS layer set, as the proxy asks the service for it */
export interface OrthophotoSource {
    /** The WMS endpoint without query. The browser never calls it, it goes to {@link orthophotoPath}. */
    upstream: string;
    /** `LAYERS`, comma separated where a state serves its area as several */
    layers: string;
    /** Further GetMap parameters the service is pinned to */
    params?: Record<string, string>;
    /** `FORMAT` where it is not `image/png`. `image/vnd.jpeg-png` is JPEG where a tile is all picture and PNG where it has a transparent edge. */
    format?: string;
    /** The credit the service's licence asks for, with the year the tiles are fetched in */
    attribution: (year: number) => string;
}

export interface OrthophotoService extends OrthophotoSource {
    state: FederalState;
}

/**
 * The official aerial photographs of the sixteen federal states, bottom of the stack first. There is no open
 * nationwide orthophoto. Every service is transparent outside its own state, so stacking them leaves the border
 * to the services themselves.
 */
export const ORTHOPHOTO_SERVICES: readonly OrthophotoService[] = [
    {
        // Near its border this service paints its neighbours opaque white. At the bottom, the services above cover that.
        state: 'TH',
        upstream: 'https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP',
        layers: 'th_dop',
        attribution: () => '© GDI-Th, CC BY 4.0',
    },
    {
        // The open-data service: the one the portals list stops at 1:65.000 and stamps its copyright into every tile.
        state: 'ST',
        upstream: 'https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest',
        layers: 'lsa_lvermgeo_dop20_2',
        attribution: () => '© GeoBasis-DE / LVermGeo ST, dl-de/by-2-0',
    },
    {
        state: 'BW',
        upstream: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C',
        layers: 'IMAGES_DOP_20_RGB',
        attribution: year => `© LGL-BW (${year}) dl-de/by-2-0, www.lgl-bw.de`,
    },
    {
        state: 'BY',
        upstream: 'https://geoservices.bayern.de/od/wms/dop/v1/dop20',
        layers: 'by_dop20c',
        format: 'image/vnd.jpeg-png',
        attribution: () => '© Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0',
    },
    {
        state: 'BE',
        upstream: 'https://gdi.berlin.de/services/wms/truedop_2024',
        layers: 'truedop_2024',
        attribution: () => '© Geoportal Berlin / TrueDOP 2024, dl-de/zero-2-0',
    },
    {
        state: 'BB',
        upstream: 'https://inspire.brandenburg.de/services/oi_dop20_wms',
        layers: 'OI.OrthoimageCoverage',
        attribution: () => '© GeoBasis-DE/LGB, dl-de/by-2-0',
    },
    {
        // Bremen and Bremerhaven are two layers, per flight year: 2025 is the newest.
        state: 'HB',
        upstream: 'https://geodienste.bremen.de/wms_dop_lb',
        layers: 'dop10_2025_HB,dop10_2025_BHV',
        attribution: () => '© Landesamt GeoInformation Bremen, CC BY',
    },
    {
        // A time series, pinned to one flight year.
        state: 'HH',
        upstream: 'https://geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt',
        layers: 'dop_zeitreihe_unbelaubt',
        format: 'image/vnd.jpeg-png',
        params: { TIME: '2026' },
        attribution: () => '© Freie und Hansestadt Hamburg, LGV, dl-de/by-2-0',
    },
    {
        // The group layer, not `he_dop20_rgb`, which ends at 1:9.000, about zoom 15.
        state: 'HE',
        upstream: 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/de-viewer/access/ogc-free-images.ows',
        layers: 'he_dop_rgb',
        format: 'image/vnd.jpeg-png',
        attribution: () => 'Geobasisdaten © Hessische Verwaltung für Bodenmanagement und Geoinformation',
    },
    {
        state: 'MV',
        upstream: 'https://www.geodaten-mv.de/dienste/adv_dop',
        layers: 'mv_dop',
        attribution: year => `© GeoBasis-DE/M-V ${year}, CC BY 4.0`,
    },
    {
        state: 'NI',
        upstream: 'https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms',
        layers: 'ni_dop20',
        format: 'image/vnd.jpeg-png',
        attribution: year => `© LGLN (${year}), CC BY 4.0`,
    },
    {
        state: 'NW',
        upstream: 'https://www.wms.nrw.de/geobasis/wms_nw_dop',
        layers: 'nw_dop_rgb',
        attribution: year => `© Land NRW (${year}), dl-de/zero-2-0`,
    },
    {
        state: 'RP',
        upstream: 'https://geo4.service24.rlp.de/wms/rp_dop20.fcgi',
        layers: 'rp_dop20',
        format: 'image/vnd.jpeg-png',
        attribution: year => `© GeoBasis-DE / LVermGeoRP (${year}), dl-de/by-2-0, www.lvermgeo.rlp.de`,
    },
    {
        state: 'SL',
        upstream: 'https://geoportal.saarland.de/freewms/dop2020',
        layers: 'sl_dop2020',
        format: 'image/vnd.jpeg-png',
        attribution: year => `© GeoBasis DE/LVGL-SL (${year}), dl-de/by-2-0`,
    },
    {
        state: 'SN',
        upstream: 'https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest',
        layers: 'sn_dop_020',
        attribution: () => '© GeoSN, dl-de/by-2-0',
    },
    {
        state: 'SH',
        upstream: 'https://service.gdi-sh.de/WMS_SH_DOP20col_OpenGBD',
        layers: 'sh_dop20_rgb',
        format: 'image/vnd.jpeg-png',
        attribution: () => '© GeoBasis-DE/LVermGeo SH/CC BY 4.0',
    },
];

/**
 * The zoom from which the states' own photographs are drawn, further out the overview. Sentinel-2 has 10 m to the
 * pixel, which a 512 pixel tile at this latitude matches at zoom 12 and exceeds at 13. All states deliver from here in.
 */
export const ORTHOPHOTO_STATES_MINZOOM = 12;

/**
 * The Sentinel-2 mosaic of Europe by the BKG, one picture at 10 m for the whole country. Copernicus data are free
 * for any use under the credit below.
 */
export const ORTHOPHOTO_OVERVIEW: OrthophotoSource = {
    upstream: 'https://sgx.geodatenzentrum.de/wms_sen2europe',
    layers: 'rgb',
    format: 'image/vnd.jpeg-png',
    attribution: year => `© Europäische Union, enthält veränderte Copernicus Sentinel-Daten ${year}`,
};

/** The pixel size a tile is asked for at, which cuts the requests to the public services to a quarter of 256 */
export const ORTHOPHOTO_TILE_SIZE = 512;

/** Where the browser asks for a source's tiles: on the own origin, which the nginx of the image forwards to the service */
export function orthophotoPath(id: OrthophotoSourceId): string {
    return `/orthophotos/${id}`;
}

type Point = number[];
type Polygon = Point[][];

const outlines = federalStates as unknown as Record<FederalState, Polygon[]>;

/** About a kilometre. The outlines are simplified to about 400 m, so a state counts as touched slightly early. */
const PADDING = 0.01;

function inside(point: Point, ring: Point[]): boolean {
    let result = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > point[1] !== yj > point[1] && point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi) {
            result = !result;
        }
    }
    return result;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
    const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

/** Whether a polygon and a box share any area: a vertex in the box, a corner in the polygon, or crossing edges */
function ringMeetsBox(ring: Point[], [west, south, east, north]: number[]): boolean {
    if (ring.some(([x, y]) => x >= west && x <= east && y >= south && y <= north)) {
        return true;
    }
    const corners: Point[] = [[west, south], [east, south], [east, north], [west, north]];
    if (inside(corners[0], ring)) {
        return true;
    }
    return ring.some((from, i) => {
        const to = ring[(i + 1) % ring.length];
        return corners.some((corner, k) => segmentsCross(from, to, corner, corners[(k + 1) % 4]));
    });
}

/** Whether the whole box lies within one polygon of a state */
function boxInsideState(box: number[], state: FederalState): boolean {
    const corners: Point[] = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
    return outlines[state].some(polygon => corners.every(corner => inside(corner, polygon[0])));
}

/**
 * The city states the outlines draw without a hole in their neighbour, mapped to that neighbour. A section inside
 * one of them would otherwise credit a state of which nothing is in the picture.
 */
const ENCLAVES: Readonly<Partial<Record<FederalState, FederalState>>> = { BE: 'BB', HB: 'NI' };

/**
 * The states whose outline the section touches, in the order of {@link ORTHOPHOTO_SERVICES}. Only these are credited;
 * the imagery itself is cut at the border by the services.
 */
export function statesInSection(section: MapSection): FederalState[] {
    const box = [section[0] - PADDING, section[1] - PADDING, section[2] + PADDING, section[3] + PADDING];
    const found = ORTHOPHOTO_SERVICES.map(s => s.state).filter(state => outlines[state].some(polygon => ringMeetsBox(polygon[0], box)));
    const surrounding = found.filter(state => ENCLAVES[state] !== undefined && boxInsideState(box, state)).map(state => ENCLAVES[state]);
    return found.filter(state => !surrounding.includes(state));
}
