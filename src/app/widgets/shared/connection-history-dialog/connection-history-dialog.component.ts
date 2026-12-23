/*
 * Copyright 2025 InfAI (CC SES)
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

import { AfterViewInit, Component, ElementRef, ChangeDetectionStrategy, inject } from '@angular/core';
import { ChartsExportVAxesModel } from '../../charts/export/shared/charts-export-properties.model';
import { DialogHeaderComponent } from '../../../core/components/dialog-header/dialog-header.component';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { concatMap, map } from 'rxjs';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CloseMtxSelectOnScrollDirective } from '../../../core/directives/close-mtx-select-on-scroll.directive';
import { WidgetSpinnerComponent } from '../../components/widget-spinner/widget-spinner.component';
import { TimelineComponent } from '../../charts/shared/chart-types/timeline/timeline.component';
import { MatButton } from '@angular/material/button';
import { connectionAxis, connectionRows } from './connection-timeline';

@Component({
    selector: 'senergy-connection-history-dialog',
    templateUrl: './connection-history-dialog.component.html',
    styleUrl: './connection-history-dialog.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [DialogHeaderComponent, CdkScrollable, MatDialogContent, CloseMtxSelectOnScrollDirective, WidgetSpinnerComponent, TimelineComponent, MatDialogActions, MatButton]
})
export class ConnectionHistoryDialogComponent implements AfterViewInit {
    private el = inject(ElementRef);
    private dialogRef = inject<MatDialogRef<ConnectionHistoryDialogComponent>>(MatDialogRef);
    private deviceInstancesService = inject(DeviceInstancesService);

    ready = false;
    connectionHistory: any[][][] = [];
    timelineAxes: ChartsExportVAxesModel[] = [];
    id = '';
    width = 0;

    constructor() {
        const data = inject<{
            id: string;
        }>(MAT_DIALOG_DATA);

        this.id = data.id;
    }

    /** Inner width of the dialog content; clientWidth includes the padding, which the chart must not cover. */
    private contentWidth(): number {
        const content: HTMLElement | null = this.el.nativeElement.querySelector('mat-dialog-content');
        if (content === null) {
            return 0;
        }
        const style = getComputedStyle(content);
        return content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    }

    ngAfterViewInit(): void {
       this.width = this.contentWidth() || window.innerWidth * 0.75;
       this.deviceInstancesService.getHistory({ ids: [this.id], range: '168h' }).pipe(
        map(m => {
            this.connectionHistory = [];
            this.timelineAxes = [];
            const deviceIds: string[] = [];    
            Array.from(m.values()).forEach((histories, i) => {
                histories.forEach((history, j) => {
                    this.connectionHistory.push([connectionRows(history, new Date())]);
                    this.timelineAxes.push(connectionAxis(i + j > 0 ? 'Period ' + (i + j) : 'Period'));
                    deviceIds.push(history.id);
                });
            });
            return deviceIds;
        }),
        concatMap(deviceIds => {
            return this.deviceInstancesService.getDeviceListByIds(deviceIds);
        }),
        map(devices => {
            devices.forEach((d, i) =>  this.timelineAxes[i].valueAlias = d.display_name);
            return;
        }),
    ).subscribe(_ => this.ready = true);
            
    }

    close() {
        this.dialogRef.close();
    }
}