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

import { Attribute } from 'src/app/modules/devices/device-instances/shared/device-instances.model';

/** The device attribute holding where the device sits on the plan image of its location */
export const MAP_POSITION_KEY = 'maintenance/map-position';

/** The origin the attribute is written with, which is also the only origin a write replaces */
export const MAP_POSITION_ORIGIN = 'web-ui';

/** A position as fractions of the image, 0 to 1 from the top left corner */
export interface MapPosition {
    x: number;
    y: number;
}

/** `none`: no value, `invalid`: a value that cannot be read, which leaves the device unplaced */
export type ParsedMapPosition = { status: 'none' } | { status: 'invalid' } | { status: 'ok'; position: MapPosition; origin?: string };

/** Reads `"<x>,<y>"`. Anything else, including fractions outside the image, is `invalid` instead of an error. */
export function parseMapPosition(value: string | undefined | null): ParsedMapPosition {
    if (value === undefined || value === null || value.trim() === '') {
        return { status: 'none' };
    }
    const parts = value.split(',');
    if (parts.length !== 2 || parts.some(p => p.trim() === '')) {
        return { status: 'invalid' };
    }
    const [x, y] = parts.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        return { status: 'invalid' };
    }
    return { status: 'ok', position: { x, y } };
}

export function formatMapPosition(position: MapPosition): string {
    const round = (v: number) => String(Math.round(v * 1e6) / 1e6);
    return `${round(position.x)},${round(position.y)}`;
}

/**
 * The position stored on a device, preferring the one written by this app. The origin of the value read comes
 * with it, because a write of this app replaces only its own origin and so cannot change any other.
 */
export function readMapPosition(attributes: Attribute[] | undefined): ParsedMapPosition {
    const matching = (attributes || []).filter(a => a.key === MAP_POSITION_KEY);
    const attribute = matching.find(a => a.origin === MAP_POSITION_ORIGIN) ?? matching[0];
    const parsed = parseMapPosition(attribute?.value);
    return parsed.status === 'ok' ? { ...parsed, origin: attribute?.origin } : parsed;
}

/**
 * The attributes to send so that only the position changes: those of the origin the write replaces, with
 * the position set or, for null, removed. Attributes of other origins are not sent, the server keeps them.
 */
export function ownAttributesWithMapPosition(attributes: Attribute[] | undefined, position: MapPosition | null): Attribute[] {
    const own = (attributes || []).filter(a => a.origin === MAP_POSITION_ORIGIN && a.key !== MAP_POSITION_KEY);
    return position === null
        ? own
        : [...own, { key: MAP_POSITION_KEY, value: formatMapPosition(position), origin: MAP_POSITION_ORIGIN }];
}

/** Where an image sits in a canvas: its offset and the factor it is scaled with */
export interface ImageLayout {
    shiftX: number;
    shiftY: number;
    ratio: number;
}

/** Fits an image into a canvas without distortion, centred */
export function fitImage(canvas: { width: number; height: number }, image: { width: number; height: number }): ImageLayout {
    const ratio = Math.min(canvas.width / image.width, canvas.height / image.height);
    return { ratio, shiftX: (canvas.width - image.width * ratio) / 2, shiftY: (canvas.height - image.height * ratio) / 2 };
}

/** A point on the canvas as fractions of the image, null where it lies beside the image */
export function toRelativePosition(point: { x: number; y: number }, layout: ImageLayout, image: { width: number; height: number }): MapPosition | null {
    if (!(layout.ratio > 0)) {
        return null;
    }
    const x = (point.x - layout.shiftX) / (image.width * layout.ratio);
    const y = (point.y - layout.shiftY) / (image.height * layout.ratio);
    return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

/** A position as a point on the canvas */
export function toCanvasPoint(position: MapPosition, layout: ImageLayout, image: { width: number; height: number }): { x: number; y: number } {
    return { x: position.x * image.width * layout.ratio + layout.shiftX, y: position.y * image.height * layout.ratio + layout.shiftY };
}
