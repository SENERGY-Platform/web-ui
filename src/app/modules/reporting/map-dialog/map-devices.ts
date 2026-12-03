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

import { MapPosition } from 'src/app/core/map/map-position';

/**
 * The largest image, measured on the base64 data URL it is stored in. The floorplan widget allows the same
 * number of bytes but measures the file, so the file that still fits here is about a quarter smaller.
 */
export const maxImageBytes = 256 * 1024;

/** Whether the image, as the data URL it is stored in, exceeds the limit */
export function imageTooLarge(dataUrl: string): boolean {
    return dataUrl.length > maxImageBytes;
}

export interface MapDevice {
    id: string;
    name: string;
    /** What is shown, changed by placing, dragging and removing */
    position: MapPosition | null;
    /** What the device held when the dialog was opened */
    original: MapPosition | null;
    /** The device holds a position that cannot be read, which counts as no position until it is replaced or removed */
    unreadable: boolean;
    /** Whether it did when the dialog was opened */
    wasUnreadable: boolean;
    /** The device is not at the chosen location but still holds a position, left over from another plan or a removed device */
    orphan: boolean;
    /** The position was written by another app. This dialog shows it but cannot change or remove it. */
    foreign: boolean;
}

export const placedDevices = (devices: MapDevice[]) => devices.filter(d => !d.orphan && d.position !== null);

export const unplacedDevices = (devices: MapDevice[]) => devices.filter(d => !d.orphan && d.position === null);

/**
 * Orphans that still hold something to clear, a value that cannot be read included. One removed in the dialog
 * disappears from the list.
 */
export const orphanDevices = (devices: MapDevice[]) => devices.filter(d => d.orphan && (d.position !== null || d.unreadable));

const samePosition = (a: MapPosition | null, b: MapPosition | null) =>
    a === null || b === null ? a === b : a.x === b.x && a.y === b.y;

/**
 * The devices whose stored position has to be written. An unreadable value is left alone until it is replaced or
 * removed, and a position of another origin is left alone because a write of this app never reaches it.
 */
export function dirtyDevices(devices: MapDevice[]): MapDevice[] {
    return devices.filter(d => !d.foreign && (!samePosition(d.position, d.original) || (d.wasUnreadable && !d.unreadable)));
}
