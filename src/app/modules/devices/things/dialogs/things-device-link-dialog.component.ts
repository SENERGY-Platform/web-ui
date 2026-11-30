/*
 * Copyright 2026 InfAI (CC SES)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject } from 'rxjs';
import { AbstractControl, FormControl, FormGroup, FormsModule, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { filter, map, switchMap, takeUntil } from 'rxjs/operators';
import { MtxSelect } from '@ng-matero/extensions/select';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { DialogHeaderComponent } from '../../../../core/components/dialog-header/dialog-header.component';
import { MatErrorMessagesDirective } from '../../../../core/directives/matError.directive';
import { CloseMtxSelectOnScrollDirective } from '../../../../core/directives/close-mtx-select-on-scroll.directive';
import { DeviceInstancesService } from '../../device-instances/shared/device-instances.service';
import { DeviceInstanceModel } from '../../device-instances/shared/device-instances.model';
import { PagedSelectConfig, PagedSelectDirective } from '../../../../core/components/paged-select/paged-select.directive';
import { toRfc3339Seconds } from '../../../environments/shared/environments-datetime';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { MeterColumn, ReadingRow, meterColumnsOf, readingRowsError, rowsFor, toReadings } from '../shared/meter-columns';
import { ThingReadingsEditorComponent } from '../shared/thing-readings-editor.component';
import { ThingDeviceLinkCreateModel, parseFactor, parseReadingValue } from '../shared/things.model';

/** Until has to lie after from; checked only when both are set. */
function untilAfterFrom(control: AbstractControl): ValidationErrors | null {
    const from = control.parent?.get('from')?.value;
    const until = control.value;
    if (!from || !until) {
        return null;
    }
    return new Date(until).getTime() > new Date(from).getTime() ? null : { untilBeforeFrom: true };
}

interface DeviceOption {
    id: string;
    label: string;
    deviceTypeId: string;
}

function toDeviceOption(device: DeviceInstanceModel): DeviceOption {
    return { id: device.id, label: device.display_name || device.name || device.id, deviceTypeId: device.device_type_id };
}

/** Asks for the device and the period of a new link; closes with a ThingDeviceLinkCreateModel or undefined. */
@Component({
    templateUrl: './things-device-link-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: ['.full-width { width: 100%; } .error { color: var(--mat-sys-error, #b3261e); }'],
    imports: [
        DialogHeaderComponent,
        CdkScrollable,
        MatDialogContent,
        MatDialogActions,
        CloseMtxSelectOnScrollDirective,
        ReactiveFormsModule,
        FormsModule,
        MatFormField,
        MatLabel,
        MatHint,
        MatError,
        MatInput,
        MtxSelect,
        PagedSelectDirective,
        MatErrorMessagesDirective,
        MatButton,
        ThingReadingsEditorComponent,
    ],
})
export class ThingsDeviceLinkDialogComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<ThingsDeviceLinkDialogComponent, ThingDeviceLinkCreateModel>>(MatDialogRef);
    private deviceInstancesService = inject(DeviceInstancesService);
    private deviceTypeService = inject(DeviceTypeService);
    private destroyRef = inject(DestroyRef);
    /** `meter` when the link goes to a meter thing: then it carries readings and a factor. */
    private data = inject<{ meter?: boolean } | null>(MAT_DIALOG_DATA, { optional: true });

    meter = this.data?.meter === true;
    /** The device select loads its options page by page; a selected device outside the loaded pages comes by id. */
    devicesSource: PagedSelectConfig<DeviceOption> = {
        page: (search, limit, offset) => this.deviceInstancesService
            .getDeviceInstances({ limit, offset, searchText: search })
            .pipe(map(devices => ({ items: (devices.result || []).map(toDeviceOption), total: devices.total }))),
        byIds: ids => this.deviceInstancesService.getDeviceListByIds(ids).pipe(map(devices => devices.map(toDeviceOption))),
    };
    columns: MeterColumn[] = [];
    rows: ReadingRow[] = [];
    /** The energy columns of the chosen device are known; otherwise service and column are entered by hand. */
    columnsKnown = false;
    submitted = false;
    factor = '';
    private columnLoad$ = new Subject<void>();
    form = new FormGroup({
        device_id: new FormControl<string | null>(null, Validators.required),
        from: new FormControl<string>('', { nonNullable: true }),
        until: new FormControl<string>('', { nonNullable: true, validators: untilAfterFrom }),
    });

    ngOnInit(): void {
        this.form.controls.from.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.form.controls.until.updateValueAndValidity());
        this.form.controls.device_id.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => this.loadColumns(id));
    }

    /** The energy columns of the chosen device become the rows; none found leaves one row to fill in by hand. */
    private loadColumns(deviceId: string | null): void {
        this.columnLoad$.next();
        this.columns = [];
        this.rows = [];
        this.columnsKnown = false;
        if (!this.meter || !deviceId) {
            return;
        }
        this.deviceInstancesService
            .getDeviceListByIds([deviceId])
            .pipe(
                map((devices) => devices[0]),
                filter((device): device is DeviceInstanceModel => device !== undefined),
                switchMap((device) => this.deviceTypeService.getDeviceType(device.device_type_id)),
                takeUntil(this.columnLoad$),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe((deviceType) => {
                this.columns = meterColumnsOf(deviceType, (o) => this.deviceTypeService.getValuePathsAndContentVariables(o.content_variable));
                this.columnsKnown = this.columns.length > 0;
                this.rows = this.columnsKnown ? rowsFor(this.columns) : [{ service_id: '', column: '', from: '', until: '' }];
            });
    }

    /** Why the meter fields cannot be sent, or null. */
    meterError(): string | null {
        if (!this.meter) {
            return null;
        }
        if (parseFactor(this.factor) === null) {
            return 'The factor has to be a number greater than 0.';
        }
        return readingRowsError(this.rows, parseReadingValue);
    }

    close(): void {
        this.dialogRef.close();
    }

    save(): void {
        this.form.markAllAsTouched();
        this.submitted = true;
        if (this.form.invalid || this.meterError() !== null) {
            return;
        }
        const raw = this.form.getRawValue();
        const link: ThingDeviceLinkCreateModel = { device_id: raw.device_id as string };
        if (raw.from) {
            link.from = toRfc3339Seconds(raw.from);
        }
        if (raw.until) {
            link.until = toRfc3339Seconds(raw.until);
        }
        if (this.meter) {
            const readings = toReadings(this.rows, parseReadingValue, !!raw.until);
            if (readings.length > 0) {
                link.readings = readings;
            }
            const factor = parseFactor(this.factor);
            if (typeof factor === 'number') {
                link.factor = factor;
            }
        }
        this.dialogRef.close(link);
    }
}
