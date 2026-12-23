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

import { AfterViewInit, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, NgZone, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { BaseChartDirective } from 'ng2-charts';
import { catchError, forkJoin, map, of, Subject, switchMap } from 'rxjs';
import { crosshairPlugin } from 'src/app/core/charts/chart-look';
import { DialogHeaderComponent } from 'src/app/core/components/dialog-header/dialog-header.component';
import { ResourceHistoricalConnectionStatesModelV2 } from 'src/app/modules/devices/device-instances/shared/device-instances-history.model';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { toLocalDateTimeInput } from 'src/app/modules/environments/shared/environments-datetime';
import { TimelineComponent } from '../../charts/shared/chart-types/timeline/timeline.component';
import { WidgetSpinnerComponent } from '../../components/widget-spinner/widget-spinner.component';
import { connectionAxis, connectionRows } from '../../shared/connection-history-dialog/connection-timeline';
import { ExportDataService } from '../../shared/export-data.service';
import {
    beforeElement, defaultHistoryPreset, HistoryPreset, historyElement, historyPresets, HistoryRange, historyStep, HistoryTarget, shortestHistoryRange, valueHistory, ValueHistory,
} from '../shared/floorplan-value-history';
import { valueHistoryChart } from '../shared/floorplan-value-history-chartjs';

export interface FloorplanValueHistoryDialogData {
    alias: string;
    /** what is measured, e.g. "Temperature Air" */
    description: string;
    unit: string;
    target: HistoryTarget;
    /** the devices of the group, whose names tell the lines apart */
    deviceIds: string[];
}

/** A device id without the modifier a device group may carry it with; the answers name the plain id. */
function plainDeviceId(id: string): string {
    return id.split('$')[0];
}

/** The course of one value of the floorplan over a period, with the connection of its devices below. */
@Component({
    selector: 'senergy-floorplan-value-history-dialog',
    templateUrl: './floorplan-value-history-dialog.component.html',
    styleUrl: './floorplan-value-history-dialog.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        BaseChartDirective, CdkScrollable, DatePipe, DialogHeaderComponent, MatButton, MatButtonToggle, MatButtonToggleGroup, MatDialogActions, MatDialogContent,
        MatFormField, MatIcon, MatInput, MatLabel, TimelineComponent, WidgetSpinnerComponent,
    ],
})
export class FloorplanValueHistoryDialogComponent implements AfterViewInit {
    private dialogRef = inject<MatDialogRef<FloorplanValueHistoryDialogComponent>>(MatDialogRef);
    private exportDataService = inject(ExportDataService);
    private deviceInstancesService = inject(DeviceInstancesService);
    private destroyRef = inject(DestroyRef);
    private zone = inject(NgZone);
    readonly data = inject<FloorplanValueHistoryDialogData>(MAT_DIALOG_DATA);

    readonly presets = historyPresets;
    readonly plugins = [crosshairPlugin];

    readonly range = signal<HistoryRange>({ from: 0, to: 0 });
    /** the preset the range comes from, undefined for a range of the user's own */
    readonly preset = signal<HistoryPreset | undefined>(undefined);
    readonly invalidRange = signal(false);
    /** the ranges a selection on the chart came from, the way back out of it */
    readonly zoomedFrom = signal<{ range: HistoryRange; preset: HistoryPreset | undefined }[]>([]);

    readonly loading = signal(true);
    readonly failed = signal(false);
    readonly history = signal<ValueHistory | undefined>(undefined);
    /** undefined while loading, null when it could not be read */
    readonly connections = signal<{ range: HistoryRange; end: number; histories: ResourceHistoricalConnectionStatesModelV2[] } | null | undefined>(undefined);
    private readonly deviceNames = signal(new Map<string, string>());
    readonly width = signal(0);
    private readonly connectionBox = viewChild.required<ElementRef<HTMLElement>>('connectionBox');

    readonly fromInput = computed(() => toLocalDateTimeInput(new Date(this.range().from).toISOString()).slice(0, 16));
    readonly toInput = computed(() => toLocalDateTimeInput(new Date(this.range().to).toISOString()).slice(0, 16));
    readonly step = computed(() => historyStep(this.range(), this.data.target.numeric));
    readonly empty = computed(() => this.history()?.lines.length === 0);
    readonly chart = computed(() => {
        const history = this.history();
        if (history === undefined) {
            return undefined;
        }
        const names = history.lines.map(line => history.lines.length === 1 ? this.data.description : this.deviceName(line.deviceId));
        return valueHistoryChart(history, names, this.data.unit, this.drawnRange, range => this.zone.run(() => this.zoomTo(range)));
    });
    readonly timeline = computed(() => {
        const connections = this.connections();
        if (!connections) {
            return undefined;
        }
        const start = new Date(connections.range.from);
        const rows = connections.histories
            .map(h => ({ name: this.deviceName(h.id), rows: connectionRows(h, new Date(connections.end), start) }))
            .filter(h => h.rows.length > 0);
        return { data: rows.map(r => [r.rows]), axes: rows.map(r => connectionAxis(r.name)) };
    });

    /** the range the shown history was read for, which stays until the next answer arrives */
    private drawnRange: HistoryRange = { from: 0, to: 0 };
    private readonly requests = new Subject<HistoryRange>();

    constructor() {
        const target = this.data.target;
        this.requests.pipe(
            switchMap(range => forkJoin([
                this.exportDataService.queryTimescaleV2([historyElement(target, range)]),
                // only an addition to the values, so without it the chart is still drawn
                this.exportDataService.queryTimescaleV2([beforeElement(target, range)]).pipe(catchError(() => of(null))),
            ]).pipe(
                map(([answers, before]) => ({ range, history: valueHistory(answers, before, range, Date.now()) })),
                catchError(() => of({ range, history: undefined })),
            )),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(({ range, history }) => {
            this.drawnRange = range;
            this.history.set(history);
            this.failed.set(history === undefined);
            this.loading.set(false);
        });
        this.requests.pipe(
            switchMap(range => {
                const end = Math.min(range.to, Date.now());
                return this.deviceInstancesService.getHistory({ ids: [target.deviceGroupId], since: new Date(range.from), until: new Date(end) }).pipe(
                    map(histories => ({ range, end, histories: Array.from(histories.values()).flat() })),
                    catchError(() => of(null)),
                );
            }),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(connections => this.connections.set(connections));
        if (this.data.deviceIds.length > 0) {
            this.deviceInstancesService.getDeviceListByIds(this.data.deviceIds).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(devices =>
                this.deviceNames.set(new Map(devices.map(d => [plainDeviceId(d.id), d.display_name || d.name]))));
        }
        this.selectPreset(defaultHistoryPreset);
    }

    ngAfterViewInit(): void {
        const box = this.connectionBox().nativeElement;
        const observer = new ResizeObserver(() => this.zone.run(() => this.width.set(box.clientWidth)));
        observer.observe(box);
        this.destroyRef.onDestroy(() => observer.disconnect());
    }

    selectPreset(preset: HistoryPreset): void {
        const now = Date.now();
        this.zoomedFrom.set([]);
        this.show({ from: now - preset.millis, to: now }, preset);
    }

    /** Takes over the period typed into the two fields once it is one. */
    selectPeriod(from: string, to: string): void {
        const range = { from: new Date(from).getTime(), to: new Date(to).getTime() };
        // also false for a field left empty, whose time is NaN
        if (!(range.to > range.from)) {
            this.invalidRange.set(true);
            return;
        }
        this.zoomedFrom.set([]);
        this.show(range, undefined);
    }

    /** Reads the period marked on the chart again, which brings finer values than enlarging the drawn ones. */
    zoomTo(range: HistoryRange): void {
        const middle = (range.from + range.to) / 2;
        const half = Math.max(range.to - range.from, shortestHistoryRange) / 2;
        this.zoomedFrom.update(ranges => [...ranges, { range: this.range(), preset: this.preset() }]);
        this.show({ from: Math.round(middle - half), to: Math.round(middle + half) }, undefined);
    }

    zoomOut(): void {
        const last = this.zoomedFrom().at(-1);
        if (last === undefined) {
            return;
        }
        this.zoomedFrom.update(ranges => ranges.slice(0, -1));
        this.show(last.range, last.preset);
    }

    close(): void {
        this.dialogRef.close();
    }

    private show(range: HistoryRange, preset: HistoryPreset | undefined): void {
        this.invalidRange.set(false);
        this.range.set(range);
        this.preset.set(preset);
        this.loading.set(true);
        this.requests.next(range);
    }

    private deviceName(id: string): string {
        return this.deviceNames().get(plainDeviceId(id)) || 'Device';
    }
}
