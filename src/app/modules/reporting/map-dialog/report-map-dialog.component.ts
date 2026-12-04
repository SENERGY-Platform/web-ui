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

import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatDialog, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatAutocomplete, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { MatOption } from '@angular/material/core';
import { MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { ImageCroppedEvent, ImageCropperComponent } from 'ngx-image-cropper';
import { Map as OlMap, View } from 'ol';
import BaseLayer from 'ol/layer/Base';
import { useGeographic } from 'ol/proj';
import { debounceTime, distinctUntilChanged, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { DialogHeaderComponent } from 'src/app/core/components/dialog-header/dialog-header.component';
import { basemapAttribution, basemapLayer, MapBackground, backgroundAttribution, frameOf, orthophotoLayers, renderFrame } from 'src/app/core/map/basemap-section';
import {
    fitImage, ImageLayout, MAP_POSITION_KEY, MAP_POSITION_ORIGIN, MapPosition, ownAttributesWithMapPosition, readMapPosition, toCanvasPoint, toRelativePosition
} from 'src/app/core/map/map-position';
import { MapComponent } from '../../devices/map/map.component';
import { PhotonHit, photonMinQueryLength, PhotonService } from 'src/app/core/services/photon.service';
import { DialogsService } from 'src/app/core/services/dialogs.service';
import { ErrorHandlerService } from 'src/app/core/services/error-handler.service';
import { Attribute, DeviceInstanceModel } from '../../devices/device-instances/shared/device-instances.model';
import { DeviceInstancesService } from '../../devices/device-instances/shared/device-instances.service';
import { ExtendedLocationModel, LocationModel } from '../../devices/locations/shared/locations.model';
import { LocationsService } from '../../devices/locations/shared/locations.service';
import { MapDevice, dirtyDevices, imageTooLarge, maxImageBytes, orphanDevices, placedDevices, unplacedDevices } from './map-devices';
import { KeepPlacementsDialogComponent, KeepPlacementsChoice } from './keep-placements-dialog.component';

/** The size a map section is drawn at, also the aspect ratio the cropper cuts to */
const sectionSize = [640, 480];
const markerRadius = 10;

/**
 * Sets the plan image of a location and where devices sit on it. The positions are written to the devices
 * and the image to the location, so both are available beyond one report.
 */
@Component({
    selector: 'senergy-report-map-dialog',
    templateUrl: './report-map-dialog.component.html',
    styleUrl: './report-map-dialog.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, MatDialogContent, MatDialogActions, MatFormField, MatLabel, MatSelect, MatOption, FormsModule, ReactiveFormsModule,
        MatButton, MatIconButton, MatIcon, MatTooltip, ImageCropperComponent, MapComponent, MatInput, MatAutocomplete, MatAutocompleteTrigger, MatButtonToggleGroup, MatButtonToggle],
})
export class ReportMapDialogComponent implements OnInit, AfterViewInit, OnDestroy {
    private dialogRef = inject<MatDialogRef<ReportMapDialogComponent>>(MatDialogRef);
    private dialog = inject(MatDialog);
    private locationsService = inject(LocationsService);
    private deviceInstancesService = inject(DeviceInstancesService);
    private dialogsService = inject(DialogsService);
    private errorHandlerService = inject(ErrorHandlerService);
    private cd = inject(ChangeDetectorRef);
    private photonService = inject(PhotonService);
    private destroyRef = inject(DestroyRef);

    readonly aspectRatio = sectionSize[0] / sectionSize[1];
    readonly maxImageKilobytes = maxImageBytes / 1024;
    readonly canUpdateImage = this.locationsService.userHasUpdateAuthorization();
    readonly canUpdatePositions = this.deviceInstancesService.userHasUpdateAttributesAuthorization();

    locations: ExtendedLocationModel[] = [];
    locationControl = new FormControl<string | null>(null);
    location: LocationModel | undefined;
    loading = false;
    saving = false;
    /** The image shown, which differs from the one of the location once a new one is chosen */
    image: string | null = null;
    imageUnreadable = false;
    devices: MapDevice[] = [];
    selectedId: string | undefined;
    cropping = false;
    croppedImage?: string;
    selectingSection = false;
    sectionMap: OlMap | undefined;
    background: MapBackground = 'map';
    /** The credit line below the map, which follows the background and, for the aerial one, the section shown */
    attribution = basemapAttribution();
    private backgroundLayers: BaseLayer[] = [];
    maySearchSection = this.photonService.userMaySearch();
    sectionSearch = new FormControl<string | PhotonHit>('');
    sectionHits: PhotonHit[] = [];

    @ViewChild('canvas') canvas: ElementRef<HTMLCanvasElement> | undefined;

    private loaded: HTMLImageElement | undefined;
    private layout: ImageLayout | undefined;
    private dragging: string | undefined;
    private resizeObserver: ResizeObserver | undefined;
    private redrawTimeout: number | undefined;
    private canvasWait: number | undefined;
    private chosenId: string | null = null;
    private destroyed = false;

    get placed(): MapDevice[] {
        return placedDevices(this.devices);
    }
    get unplaced(): MapDevice[] {
        return unplacedDevices(this.devices);
    }
    get orphans(): MapDevice[] {
        return orphanDevices(this.devices);
    }
    get unreadableCount(): number {
        return this.devices.filter(d => d.unreadable).length;
    }

    get dirty(): boolean {
        return dirtyDevices(this.devices).length > 0 || this.imageChanged;
    }

    private get imageChanged(): boolean {
        return this.location !== undefined && (this.image ?? '') !== (this.location.image ?? '');
    }

    ngOnInit(): void {
        this.locationsService.getLocations({ limit: 500, offset: 0, sortBy: 'name', sortDirection: 'asc' })
            .subscribe(l => {
                this.locations = l.result;
                this.cd.markForCheck();
            });
        this.locationControl.valueChanges.subscribe(id => id !== null && this.locationChosen(id));
        this.sectionSearch.valueChanges.pipe(
            debounceTime(300),
            // a selected hit is the value as well, it is not searched for again
            map(v => typeof v === 'string' ? v.trim() : ''),
            distinctUntilChanged(),
            switchMap(q => q.length < photonMinQueryLength ? of([]) : this.photonService.search(q)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(hits => {
            this.sectionHits = hits;
            this.cd.markForCheck();
        });
    }

    /** Asks before a switch throws the placements away, because until they are saved the dialog holds the only copy */
    private locationChosen(id: string) {
        if (id === this.chosenId) {
            return;
        }
        if (!this.dirty) {
            this.chosenId = id;
            this.selectLocation(id);
            return;
        }
        const previous = this.chosenId;
        this.dialogsService.openConfirmDialog(
            'Discard the changes',
            'The placements and the image of this location are not saved. Switching to another location discards them.',
        ).afterClosed().subscribe(confirmed => {
            if (confirmed === true) {
                this.chosenId = id;
                this.selectLocation(id);
                return;
            }
            this.locationControl.setValue(previous, { emitEvent: false });
            this.cd.markForCheck();
        });
    }

    ngAfterViewInit(): void {
        this.resizeObserver = new ResizeObserver(() => {
            window.clearTimeout(this.redrawTimeout);
            this.redrawTimeout = window.setTimeout(() => {
                this.redraw();
                this.sectionMap?.updateSize();
            }, 30);
        });
        this.resizeObserver.observe(this.dialogContentElement());
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.resizeObserver?.disconnect();
        window.clearTimeout(this.redrawTimeout);
        window.clearTimeout(this.canvasWait);
        this.sectionMap?.setTarget(undefined);
    }

    private dialogContentElement(): Element {
        return document.querySelector('senergy-report-map-dialog') ?? document.body;
    }

    private selectLocation(id: string) {
        this.loading = true;
        this.selectedId = undefined;
        forkJoin({
            location: this.locationsService.getLocation(id),
            atLocation: this.deviceInstancesService.getDeviceInstances({ limit: 1000, offset: 0, locationId: id }),
            withPosition: this.deviceInstancesService.getDeviceInstances({ limit: 1000, offset: 0, attributeKeys: [MAP_POSITION_KEY] }),
        }).subscribe(r => {
            this.loading = false;
            this.location = r.location ?? undefined;
            this.devices = this.rows(r.location, r.atLocation.result, r.withPosition.result);
            this.setImage(this.location?.image || null);
            this.cd.markForCheck();
        });
    }

    /**
     * The devices of the location, and those with a position that are not at it, whose placement has been left behind.
     * Which devices belong to the location is taken from the location itself: a device query that answers with an
     * empty list because it failed would otherwise make every device of the location a left-over, and the dialog
     * offers to clear those.
     */
    private rows(location: LocationModel | null, atLocation: DeviceInstanceModel[], withPosition: DeviceInstanceModel[]): MapDevice[] {
        const row = (device: DeviceInstanceModel, orphan: boolean): MapDevice => {
            const parsed = readMapPosition(device.attributes);
            const position = parsed.status === 'ok' ? parsed.position : null;
            return {
                id: device.id,
                name: device.display_name || device.name,
                position,
                original: position,
                unreadable: parsed.status === 'invalid',
                wasUnreadable: parsed.status === 'invalid',
                foreign: parsed.status === 'ok' && parsed.origin !== MAP_POSITION_ORIGIN,
                orphan,
            };
        };
        const atThisLocation = new Set(location?.device_ids ?? []);
        const resolved = new Set(atLocation.map(d => d.id));
        return [
            ...atLocation.map(d => row(d, false)),
            ...withPosition.filter(d => !resolved.has(d.id)).map(d => row(d, !atThisLocation.has(d.id))),
        ];
    }

    private setImage(image: string | null) {
        this.image = image;
        this.imageUnreadable = false;
        this.loaded = undefined;
        if (image === null) {
            this.redraw();
            return;
        }
        const img = new Image();
        img.onload = () => {
            this.loaded = img;
            this.redraw();
        };
        img.onerror = () => {
            this.imageUnreadable = true;
            this.cd.markForCheck();
        };
        img.src = image;
    }

    redraw() {
        if (this.destroyed) {
            return;
        }
        window.clearTimeout(this.canvasWait);
        const canvas = this.canvas?.nativeElement;
        if (canvas === undefined) {
            // the canvas comes with a later change detection, on a slow machine not with the next one. Waiting ends
            // by itself because it is tied to the conditions under which the canvas is in the template at all.
            if (this.image !== null && !this.loading && !this.cropping && !this.selectingSection) {
                this.canvasWait = window.setTimeout(() => this.redraw(), 50);
            }
            return;
        }
        canvas.width = canvas.parentElement?.offsetWidth || 0;
        canvas.height = canvas.parentElement?.offsetHeight || 0;
        const ctx = canvas.getContext('2d');
        if (ctx === null) {
            return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const img = this.loaded;
        if (img === undefined || img.naturalWidth === 0 || canvas.width === 0) {
            this.layout = undefined;
            return;
        }
        const size = { width: img.naturalWidth, height: img.naturalHeight };
        this.layout = fitImage(canvas, size);
        ctx.drawImage(img, this.layout.shiftX, this.layout.shiftY, size.width * this.layout.ratio, size.height * this.layout.ratio);
        this.placed.forEach((d, index) => {
            const point = toCanvasPoint(d.position!, this.layout!, size);
            const selected = d.id === this.selectedId;
            ctx.beginPath();
            ctx.arc(point.x, point.y, markerRadius, 0, 2 * Math.PI);
            ctx.fillStyle = selected ? '#d32f2f' : '#1565c0';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#fff';
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.font = '10px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(index + 1), point.x, point.y);
        });
    }

    /** The number on the marker, counted over the placed devices so the list under the image reads 1, 2, 3 */
    indexOf(device: MapDevice): number {
        return this.placed.indexOf(device) + 1;
    }

    private pointOf(event: PointerEvent): { x: number; y: number } {
        const rect = (event.target as HTMLCanvasElement).getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    private markerAt(point: { x: number; y: number }): MapDevice | undefined {
        const img = this.loaded;
        if (this.layout === undefined || img === undefined) {
            return undefined;
        }
        const size = { width: img.naturalWidth, height: img.naturalHeight };
        return this.placed.find(d => {
            if (d.foreign) {
                return false;
            }
            const at = toCanvasPoint(d.position!, this.layout!, size);
            return Math.hypot(at.x - point.x, at.y - point.y) <= markerRadius + 2;
        });
    }

    private relative(point: { x: number; y: number }): MapPosition | null {
        const img = this.loaded;
        if (this.layout === undefined || img === undefined) {
            return null;
        }
        return toRelativePosition(point, this.layout, { width: img.naturalWidth, height: img.naturalHeight });
    }

    pointerDown(event: PointerEvent) {
        if (!this.canUpdatePositions) {
            return;
        }
        const point = this.pointOf(event);
        const hit = this.markerAt(point);
        if (hit !== undefined) {
            this.dragging = hit.id;
            this.selectedId = hit.id;
            (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId);
            this.redraw();
            return;
        }
        const target = this.devices.find(d => d.id === this.selectedId);
        const position = this.relative(point);
        if (target !== undefined && position !== null) {
            target.position = position;
            target.unreadable = false;
            this.selectedId = undefined;
            this.redraw();
        }
    }

    pointerMove(event: PointerEvent) {
        if (this.dragging === undefined) {
            return;
        }
        const position = this.relative(this.pointOf(event));
        const device = this.devices.find(d => d.id === this.dragging);
        if (device !== undefined && position !== null) {
            device.position = position;
            this.redraw();
        }
    }

    pointerUp() {
        this.dragging = undefined;
    }

    place(device: MapDevice) {
        if (this.cropping || this.selectingSection) {
            return;
        }
        this.selectedId = this.selectedId === device.id ? undefined : device.id;
        this.redraw();
    }

    removePosition(device: MapDevice) {
        device.position = null;
        device.unreadable = false;
        if (this.selectedId === device.id) {
            this.selectedId = undefined;
        }
        this.redraw();
    }

    // image choice

    onFileChange(event: Event) {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0] ?? null;
        input.value = '';
        if (file === null || !file.type.startsWith('image/')) {
            this.errorHandlerService.showErrorInSnackBar('Please select an image');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => this.changeImage(reader.result as string);
        reader.onerror = () => this.errorHandlerService.showErrorInSnackBar('Could not read the image');
        reader.readAsDataURL(file);
    }

    startCropping() {
        this.cropping = true;
        this.selectedId = undefined;
    }

    stopCropping(save: boolean) {
        this.cropping = false;
        const cropped = this.croppedImage;
        this.croppedImage = undefined;
        if (save && cropped !== undefined) {
            this.changeImage(cropped);
            return;
        }
        if (save) {
            this.errorHandlerService.showErrorInSnackBar('The cut-out is not ready yet, please try again');
        }
        setTimeout(() => this.redraw(), 30);
    }

    imageCropped(event: ImageCroppedEvent) {
        if (event.base64) {
            this.croppedImage = event.base64;
        } else if (event.objectUrl) {
            fetch(event.objectUrl).then(r => r.blob()).then(blob => {
                const reader = new FileReader();
                reader.onload = () => this.croppedImage = reader.result as string;
                reader.onerror = () => this.errorHandlerService.showErrorInSnackBar('Could not read the cut-out');
                reader.readAsDataURL(blob);
            }, () => this.errorHandlerService.showErrorInSnackBar('Could not read the cut-out'));
        }
    }

    startSelectingSection() {
        this.selectedId = undefined;
        if (this.sectionMap === undefined) {
            // the coordinates are lon/lat
            useGeographic();
            this.sectionMap = new OlMap({
                view: new View({ center: [12.380809087977605, 51.3386072545588], zoom: 5, minZoom: 3, maxZoom: 21 }),
                controls: [],
            });
            const sectionMap = this.sectionMap;
            this.showBackground();
            sectionMap.on('moveend', () => this.updateAttribution());
        }
        this.selectingSection = true;
        // the map gets its element with the next change detection, its size is known only then
        setTimeout(() => this.sectionMap?.updateSize());
    }

    /** Swaps the background of the section map, keeping the view */
    setBackground(background: MapBackground) {
        this.background = background;
        this.showBackground();
    }

    private showBackground() {
        const sectionMap = this.sectionMap;
        if (sectionMap === undefined) {
            return;
        }
        const background = this.background;
        const apply = (layers: BaseLayer[]) => {
            // a slow basemap style can resolve after the user has switched again
            if (this.background !== background || this.destroyed) {
                return;
            }
            this.backgroundLayers.forEach(layer => sectionMap.removeLayer(layer));
            this.backgroundLayers = layers;
            layers.forEach((layer, i) => sectionMap.getLayers().insertAt(i, layer));
            this.updateAttribution();
            this.cd.markForCheck();
        };
        if (background === 'aerial') {
            apply(orthophotoLayers());
        } else {
            basemapLayer().then(layer => apply([layer]), () => this.errorHandlerService.showErrorInSnackBar('Could not load the map section'));
        }
    }

    private updateAttribution() {
        const view = this.sectionMap?.getView();
        const size = this.sectionMap?.getSize();
        this.attribution = view === undefined || size === undefined
            ? basemapAttribution()
            : backgroundAttribution(this.background, view.calculateExtent(size), view.getZoom() ?? 0);
        this.cd.markForCheck();
    }

    stopSelectingSection(save: boolean) {
        const sectionMap = this.sectionMap;
        if (!save || sectionMap === undefined) {
            this.selectingSection = false;
            setTimeout(() => this.redraw(), 30);
            return;
        }
        const frame = frameOf(sectionMap.getView(), sectionMap.getSize() ?? sectionSize, sectionSize);
        renderFrame(frame, sectionSize, this.background).then(rendered => {
            // the render takes a moment and the dialog can be gone by then
            if (this.destroyed) {
                return;
            }
            this.selectingSection = false;
            this.changeImage(rendered.image);
            this.cd.markForCheck();
        }, () => {
            if (!this.destroyed) {
                this.errorHandlerService.showErrorInSnackBar('Could not load the map section');
            }
        });
    }

    hitLabel(hit: PhotonHit | string | null): string {
        return typeof hit === 'string' ? hit : hit?.label || '';
    }

    /** Moves the map to a found place, an area as a whole, an address close enough to tell the buildings apart */
    showHit(hit: PhotonHit) {
        if (hit.extent !== undefined) {
            this.sectionMap?.getView().fit(hit.extent, { maxZoom: 18 });
        } else {
            const view = this.sectionMap?.getView();
            view?.setCenter([hit.lon, hit.lat]);
            view?.setZoom(18);
        }
    }

    zoomSection(delta: number) {
        const view = this.sectionMap?.getView();
        const zoom = view?.getZoom();
        if (view !== undefined && zoom !== undefined) {
            view.setZoom(zoom + delta);
        }
    }

    /** Turns the frame over the ground, so a site that does not run north to south still fills the image */
    rotateSection(degrees: number) {
        const view = this.sectionMap?.getView();
        if (view !== undefined) {
            view.setRotation(degrees === 0 ? 0 : view.getRotation() + degrees * Math.PI / 180);
            this.cd.markForCheck();
        }
    }

    /** Whether the view is turned, which is what the control to put it back upright is offered for */
    get sectionRotated(): boolean {
        return (this.sectionMap?.getView().getRotation() ?? 0) !== 0;
    }

    removeImage() {
        this.changeImage(null);
    }

    /**
     * Takes a new image. Positions are fractions of the image and stay valid only if the new image shows the
     * same section, which cannot be told, so the user decides.
     */
    private changeImage(image: string | null) {
        if (image !== null && imageTooLarge(image)) {
            this.errorHandlerService.showErrorInSnackBar(
                `The image is too large: ${Math.ceil(image.length / 1024)} KB stored, at most ${this.maxImageKilobytes} KB. `
                + 'It is stored as text, which takes about a third more than the file. Cut it down or choose a smaller one.');
            setTimeout(() => this.redraw(), 30);
            return;
        }
        const count = this.placed.length;
        if (count === 0 || this.image === null) {
            this.setImage(image);
            return;
        }
        this.dialog.open(KeepPlacementsDialogComponent, { data: { count }, width: '400px', maxWidth: '95vw' })
            .afterClosed().subscribe((choice: KeepPlacementsChoice | undefined) => {
                if (this.destroyed) {
                    return;
                }
                if (choice === undefined || choice === 'cancel') {
                    setTimeout(() => this.redraw(), 30);
                    return;
                }
                if (choice === 'clear') {
                    this.devices.filter(d => !d.orphan).forEach(d => d.position = null);
                }
                this.setImage(image);
                this.cd.markForCheck();
            });
    }

    // saving

    close() {
        this.dialogRef.close(false);
    }

    save() {
        const location = this.location;
        if (location === undefined) {
            return;
        }
        this.saving = true;
        const writes: Observable<unknown>[] = [];
        if (this.imageChanged && this.canUpdateImage) {
            writes.push(this.writeImage(location.id));
        }
        if (this.canUpdatePositions) {
            dirtyDevices(this.devices).forEach(d => writes.push(this.writePosition(d)));
        }
        (writes.length === 0 ? of([]) : forkJoin(writes)).subscribe(results => {
            this.saving = false;
            if ((results as unknown[]).some(r => r === null)) {
                this.errorHandlerService.showErrorInSnackBar('Not everything could be saved, the dialog stays open so it can be tried again');
                this.cd.markForCheck();
                return;
            }
            this.dialogRef.close(true);
        });
    }

    /**
     * Reads the location again first. The write takes the whole location, so the device list from when the dialog
     * was opened would undo every assignment made in the meantime.
     */
    private writeImage(id: string): Observable<unknown> {
        return this.locationsService.getLocation(id).pipe(
            switchMap(fresh => fresh === null ? of(null) : this.locationsService.updateLocation({ ...fresh, image: this.image ?? '' })));
    }

    /** Reads the device again first, so attributes changed elsewhere since the dialog was opened are not overwritten */
    private writePosition(device: MapDevice): Observable<unknown> {
        return this.deviceInstancesService.getDeviceInstance(device.id).pipe(
            switchMap(fresh => {
                if (fresh === null) {
                    return of(null);
                }
                const attributes: Attribute[] = ownAttributesWithMapPosition(fresh.attributes, device.position);
                return this.deviceInstancesService.updateDeviceInstanceAttributesOfOrigin(device.id, attributes, MAP_POSITION_ORIGIN);
            }));
    }
}
