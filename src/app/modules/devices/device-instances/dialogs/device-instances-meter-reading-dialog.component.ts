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

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatOption, MatSelect } from '@angular/material/select';
import { DatePipe } from '@angular/common';
import { catchError, interval, map, Observable, of, Subscription, switchMap, take } from 'rxjs';
import { DeviceCommandModel, DeviceCommandResponseModel, DeviceCommandService } from '../../../../core/services/device-command.service';
import { DialogHeaderComponent } from '../../../../core/components/dialog-header/dialog-header.component';
import { snackError } from '../../../../core/services/snack-bar-messages';
import { ExportDataService } from '../../../../widgets/shared/export-data.service';
import { TimeValuePairModel } from '../../../../widgets/shared/export-data.model';
import { DeviceInstanceModel } from '../shared/device-instances.model';
import { counterResetSwap, openMeterLinks } from '../../things/shared/things.model';
import { ThingsService } from '../../things/shared/things.service';
import { MeterReadingSetter } from '../shared/meter-reading-setters';
import { ambiguousReadings, MAX_METER_READING, parseMeterReading } from '../shared/meter-reading-input';
import { AuditService } from '../../../audit/shared/audit.service';
import { actorLabel, AuditEntry, AuditQuery, commandInput, commandPrevious, resultLabel, valueLabel } from '../../../audit/shared/audit.model';

export interface MeterReadingDialogData {
    device: DeviceInstanceModel;
    setters: MeterReadingSetter[];
}

/** How often the reading is read back after a successful command, and for how long. */
export const CONFIRM_POLL_INTERVAL_MS = 3000;
export const CONFIRM_POLL_LIMIT_MS = 45000;

/** The platform waits this long for the device; the dialog cannot be closed meanwhile. */
const COMMAND_TIMEOUT_SECONDS = 25;

/** Number of past commands of the device shown under the dialog. */
export const HISTORY_LIMIT = 5;

/** After a successful command the history is reloaded this often, for at most the limit, until the new entry shows up. */
export const HISTORY_POLL_INTERVAL_MS = 2000;
export const HISTORY_POLL_LIMIT = 30;

/** Bounds of a pulse factor; anything else is taken for a typing error. */
const MIN_PULSE_FACTOR = 1;
const MAX_PULSE_FACTOR = 100000;

interface Reading {
    value: number;
    time: string | null;
}

/** A fetch of the reading: failed, or answered with the reading, which is null when the device has none. */
type Fetched = { failed: true } | { failed: false; reading: Reading | null };

type Step = 'input' | 'choose-separator' | 'confirm-factor' | 'confirm-lower' | 'confirm-no-reading' | 'sending' | 'done';
/** timeout and unconfirmed leave open whether the device set the reading. */
type Outcome = 'success' | 'timeout' | 'unconfirmed' | 'error';
type Confirmation = 'waiting' | 'confirmed' | 'not-reported';
type ReadingState = 'loading' | 'loaded' | 'failed';
/** Whether the reset was recorded on the meter thing of the device: none when the device has no meter. */
type Correction = 'none' | 'recording' | 'recorded' | 'failed';
type HistoryState = 'hidden' | 'loading' | 'loaded' | 'failed';

export const CORRECTION_FAILED_MESSAGE = 'The reading was set, but the correction could not be recorded on the meter. The consumption around the change may be wrong.';

/** Marks the field invalid as soon as it holds text that is not a reading, not only after it was touched. */
const invalidWhenFilled: ErrorStateMatcher = {
    isErrorState: control => !!control && !!control.value && control.invalid,
};

@Component({
    templateUrl: './device-instances-meter-reading-dialog.component.html',
    styleUrls: ['./device-instances-meter-reading-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    providers: [{ provide: ErrorStateMatcher, useValue: invalidWhenFilled }],
    imports: [DialogHeaderComponent, MatDialogContent, MatDialogActions, MatButton, MatFormField, MatLabel, MatError, MatSuffix, MatInput, MatSelect, MatOption, ReactiveFormsModule, DatePipe],
})
export class DeviceInstancesMeterReadingDialogComponent implements OnInit {
    private dialogRef = inject<MatDialogRef<DeviceInstancesMeterReadingDialogComponent>>(MatDialogRef);
    private data = inject<MeterReadingDialogData>(MAT_DIALOG_DATA);
    private exportDataService = inject(ExportDataService);
    private deviceCommandService = inject(DeviceCommandService);
    private destroyRef = inject(DestroyRef);
    private thingsService = inject(ThingsService);
    private snackBar = inject(MatSnackBar);
    private audit = inject(AuditService);

    readonly device = this.data.device;
    readonly setters = this.data.setters;
    readonly setterLabels = setterLabels(this.setters);
    readonly maxReading = MAX_METER_READING;
    setterIndex = 0;
    input = new FormControl<string>('', { nonNullable: true, validators: [control => this.validateReading(control.value)] });

    step: Step = 'input';
    outcome: Outcome | null = null;
    confirmation: Confirmation = 'waiting';
    correction: Correction = 'none';
    errorText = '';
    sentValue: number | null = null;
    /** The value waiting for a confirmation or a choice of the separator. */
    pendingValue: number | null = null;
    /** The reading of the selected setter; null while unknown and when the device has none. */
    current: Reading | null = null;
    readingState: ReadingState = 'loading';
    /** The last commands that set a value on the device, newest first. */
    history: AuditEntry[] = [];
    historyState: HistoryState = 'hidden';

    private polling: Subscription | undefined;
    private loadingCurrent: Subscription | undefined;
    private historyPolling: Subscription | undefined;

    get setter(): MeterReadingSetter {
        return this.setters[this.setterIndex];
    }

    get title(): string {
        return this.device.display_name || this.device.name;
    }

    get isFactor(): boolean {
        return this.setter.kind === 'pulse-factor';
    }

    get hasReadingSetter(): boolean {
        return this.setters.some(s => s.kind !== 'pulse-factor');
    }

    get maxFactor(): number {
        return MAX_PULSE_FACTOR;
    }

    get parsed(): number | null {
        const raw = ambiguousReadings(this.input.value);
        if (raw !== null && this.ambiguous === null) {
            // only one reading of the text is valid for this setter
            return [raw.whole, raw.decimal].find(v => this.check(v) === null) ?? null;
        }
        return parseMeterReading(this.input.value);
    }

    /** Both readings of a text like "1.234" when both are valid for the selected setter, or null. */
    get ambiguous(): { whole: number; decimal: number } | null {
        const raw = ambiguousReadings(this.input.value);
        return raw !== null && this.check(raw.whole) === null && this.check(raw.decimal) === null ? raw : null;
    }

    get placeholder(): string {
        return this.current !== null ? String(this.current.value) : '0';
    }

    get canSubmit(): boolean {
        return this.readingState === 'loaded' && this.input.valid && this.parsed !== null;
    }

    ngOnInit(): void {
        this.loadCurrent();
        this.loadHistory();
    }

    historyActor(entry: AuditEntry): string {
        return actorLabel(entry.actor);
    }

    historyValue(entry: AuditEntry): string {
        return valueLabel(commandInput(entry));
    }

    historyPrevious(entry: AuditEntry): string {
        return valueLabel(commandPrevious(entry));
    }

    historyResult(entry: AuditEntry): string {
        return resultLabel(entry.result);
    }

    /** A command in flight cannot be recalled, so the dialog stays open until the answer is in. */
    close(): void {
        if (this.step !== 'sending') {
            this.dialogRef.close();
        }
    }

    /** After a factor change the reading has to be set from the real meter, so the dialog moves to the reading setter. */
    setReading(): void {
        const index = this.setters.findIndex(s => s.kind !== 'pulse-factor');
        if (index < 0 || this.step === 'sending') {
            return;
        }
        this.setterIndex = index;
        this.step = 'input';
        this.outcome = null;
        this.pendingValue = null;
        this.confirmation = 'waiting';
        this.correction = 'none';
        this.polling?.unsubscribe();
        this.setterChanged();
    }

    setterChanged(): void {
        this.input.setValue('');
        this.current = null;
        this.loadCurrent();
    }

    retry(): void {
        this.loadCurrent();
    }

    /** Needs the reading of the selected setter, so the comparison with the new value cannot be skipped. */
    submit(): void {
        const value = this.parsed;
        if (this.step !== 'input' || !this.canSubmit || value === null) {
            return;
        }
        if (this.ambiguous !== null) {
            this.step = 'choose-separator';
            return;
        }
        this.choose(value);
    }

    /** Takes the value the user meant and goes on to the check against the current reading. */
    choose(value: number): void {
        if (this.step !== 'input' && this.step !== 'choose-separator') {
            return;
        }
        this.pendingValue = value;
        if (this.isFactor) {
            this.step = 'confirm-factor';
        } else if (this.current === null) {
            this.step = 'confirm-no-reading';
        } else if (value < this.current.value) {
            this.step = 'confirm-lower';
        } else {
            this.send(value);
        }
    }

    confirm(): void {
        if ((this.step === 'confirm-factor' || this.step === 'confirm-lower' || this.step === 'confirm-no-reading') && this.pendingValue !== null) {
            this.send(this.pendingValue);
        }
    }

    back(): void {
        if (this.step === 'sending') {
            return;
        }
        this.step = 'input';
        this.outcome = null;
        this.pendingValue = null;
    }

    /** After an unknown outcome the typed value is dropped: the reading is looked at first and the value typed again. */
    checkReading(): void {
        this.input.setValue('');
        this.step = 'input';
        this.outcome = null;
        this.pendingValue = null;
        this.loadCurrent();
    }

    /** One command per call; the result is never retried, since a timeout does not say whether the device set the reading. */
    private send(value: number): void {
        if (this.step === 'sending') {
            return;
        }
        this.step = 'sending';
        this.dialogRef.disableClose = true;
        this.sentValue = value;
        this.polling?.unsubscribe();
        const before = this.current;
        this.correction = 'none';
        // values before this instant are the old counter, the first one after it already the new one
        const at = new Date().toISOString();
        const command: DeviceCommandModel = {
            device_id: this.device.id,
            service_id: this.setter.setService.id,
            function_id: this.setter.functionId,
            characteristic_id: this.setter.characteristicId,
            aspect_ids: this.setter.aspectIds,
            input: value,
        };
        this.deviceCommandService.runCommands([command], true, COMMAND_TIMEOUT_SECONDS).pipe(take(1), takeUntilDestroyed(this.destroyRef)).subscribe(responses => {
            this.step = 'done';
            this.dialogRef.disableClose = false;
            if (responses.length === 1 && responses[0].status_code === 200) {
                this.outcome = 'success';
                this.confirmation = 'waiting';
                this.confirm$(value, before);
                this.recordOnMeter(value, before, at);
                this.followHistory(at);
            } else if (responses.length === 0) {
                // the service answers [] for any HTTP failure, including a lost response
                this.outcome = 'unconfirmed';
                this.loadCurrent();
            } else if (responses.some(isTimeout)) {
                this.outcome = 'timeout';
                this.loadCurrent();
            } else {
                this.outcome = 'error';
                this.errorText = errorText(responses, this.isFactor);
            }
        });
    }

    /**
     * A new reading makes the stored series jump, so a device on a meter thing gets a counter reset at `at`. The pulse
     * factor changes no reading and records nothing. Runs on after the dialog is closed, so the reset is not lost.
     */
    private recordOnMeter(value: number, before: Reading | null, at: string): void {
        if (this.isFactor) {
            return;
        }
        const column = { service_id: this.setter.readService.id, column: this.setter.readPath };
        const deviceId = this.device.id;
        this.correction = 'recording';
        this.thingsService.getThingsByDevices([deviceId]).pipe(
            take(1),
            switchMap((things): Observable<Correction> => {
                if (things === undefined) {
                    return of('failed');
                }
                const open = openMeterLinks(things, deviceId)[0];
                if (open === undefined) {
                    return of('none');
                }
                const swap = counterResetSwap(open.link, column, at, before?.value ?? null, value);
                return this.thingsService.swapDeviceLink(open.thing.id, open.link.id, swap).pipe(
                    take(1),
                    map((thing): Correction => (thing === null ? 'failed' : 'recorded')),
                );
            }),
        ).subscribe(result => {
            this.correction = result;
            if (result === 'failed') {
                snackError(this.snackBar, CORRECTION_FAILED_MESSAGE);
            }
        });
    }

    /** Reads the reading back until the device reports the new value with a time after the old reading, or the limit passes. */
    private confirm$(value: number, before: Reading | null): void {
        const polls = Math.ceil(CONFIRM_POLL_LIMIT_MS / CONFIRM_POLL_INTERVAL_MS);
        this.polling = interval(CONFIRM_POLL_INTERVAL_MS).pipe(
            take(polls),
            switchMap(() => this.fetchCurrent()),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: fetched => {
                // a failed poll leaves the reading shown as it is
                if (fetched.failed) {
                    return;
                }
                this.current = fetched.reading;
                if (this.confirmation === 'waiting' && reported(fetched.reading, value, before)) {
                    this.confirmation = 'confirmed';
                    this.polling?.unsubscribe();
                }
            },
            complete: () => {
                if (this.confirmation === 'waiting') {
                    this.confirmation = 'not-reported';
                }
            },
        });
    }

    /** Hidden for users without read access to the audit log, who are not asked for it. */
    private historyQuery(): AuditQuery {
        return { resource_type: ['device'], resource_id: this.device.id, action: ['command'], limit: HISTORY_LIMIT, offset: 0 };
    }

    /**
     * Reloads the history until an entry newer than the command shows up, then stops. Gives up after the poll limit without a
     * message, and stops when the dialog closes.
     */
    private followHistory(since: string): void {
        if (this.historyState === 'hidden') {
            return;
        }
        this.historyPolling?.unsubscribe();
        this.historyPolling = interval(HISTORY_POLL_INTERVAL_MS).pipe(
            take(HISTORY_POLL_LIMIT),
            switchMap(() => this.audit.entries(this.historyQuery())),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(list => {
            if (list === null) {
                return;
            }
            this.history = list.entries;
            this.historyState = 'loaded';
            if (list.entries.some(e => Date.parse(e.time) > Date.parse(since))) {
                this.historyPolling?.unsubscribe();
            }
        });
    }

    private loadHistory(): void {
        if (!this.audit.userHasReadAuthorization()) {
            this.historyState = 'hidden';
            return;
        }
        this.historyState = 'loading';
        this.audit.entries(this.historyQuery())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(list => {
                if (list === null) {
                    this.historyState = 'failed';
                    return;
                }
                this.history = list.entries;
                this.historyState = 'loaded';
            });
    }

    private loadCurrent(): void {
        this.loadingCurrent?.unsubscribe();
        this.readingState = 'loading';
        this.loadingCurrent = this.fetchCurrent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(fetched => {
            if (fetched.failed) {
                this.readingState = 'failed';
                return;
            }
            this.current = fetched.reading;
            this.readingState = 'loaded';
        });
    }

    private fetchCurrent(): Observable<Fetched> {
        const setter = this.setter;
        return this.exportDataService.getLastValuesTimescale([{
            deviceId: this.device.id,
            serviceId: setter.readService.id,
            columnName: setter.readPath,
        }]).pipe(
            map((values: TimeValuePairModel[]): Fetched => ({ failed: false, reading: toReading(values?.[0]) })),
            catchError(() => of<Fetched>({ failed: true })),
        );
    }

    private validateReading(text: string): ValidationErrors | null {
        if (!text) {
            return null;
        }
        const raw = ambiguousReadings(text);
        if (raw !== null) {
            return this.check(raw.whole) === null || this.check(raw.decimal) === null ? null : this.check(raw.decimal);
        }
        const value = parseMeterReading(text);
        return value === null ? { reading: true } : this.check(value);
    }

    /** Whether a parsed number is acceptable for the selected setter. */
    private check(value: number): ValidationErrors | null {
        if (this.setter?.kind === 'pulse-factor') {
            if (!Number.isInteger(value)) {
                return { integer: true };
            }
            return value < MIN_PULSE_FACTOR || value > MAX_PULSE_FACTOR ? { range: true } : null;
        }
        return this.setter?.integerOnly && !Number.isInteger(value) ? { integer: true } : null;
    }
}

/** What each setter sets, named by its service only where two of them set the same. */
export function setterLabels(setters: MeterReadingSetter[]): string[] {
    const kindLabel = (s: MeterReadingSetter) => (s.kind === 'pulse-factor' ? 'Pulse factor' : 'Meter reading');
    return setters.map(s => {
        const label = kindLabel(s);
        return setters.filter(o => kindLabel(o) === label).length > 1 ? label + ' (' + s.setService.name + ')' : label;
    });
}

function toReading(pair: TimeValuePairModel | undefined): Reading | null {
    if (pair === undefined || pair.value === null || pair.value === undefined || pair.value === '' || typeof pair.value === 'boolean') {
        return null;
    }
    const value = Number(pair.value);
    return Number.isFinite(value) ? { value, time: pair.time } : null;
}

function isTimeout(response: DeviceCommandResponseModel): boolean {
    return response.status_code === 408 || (response.status_code !== 200 && String(response.message ?? '').toLowerCase().includes('timeout'));
}

function errorText(responses: DeviceCommandResponseModel[], factor: boolean): string {
    const noun = factor ? 'pulse factor' : 'reading';
    const failed = responses.find(r => r.status_code !== 200);
    if (failed === undefined) {
        return 'The platform answered unexpectedly. Check the current ' + noun + ' before trying again.';
    }
    const message = typeof failed.message === 'string' && failed.message.length > 0 ? ': ' + failed.message : '';
    return 'The device did not accept the ' + noun + ' (status ' + failed.status_code + ')' + message;
}

/** The new value has arrived when it equals the sent one and is newer than the reading before the command. */
function reported(reading: Reading | null, sent: number, before: Reading | null): boolean {
    if (reading === null || Math.abs(reading.value - sent) > 1e-9 * Math.max(1, Math.abs(sent))) {
        return false;
    }
    if (before?.time === null || before?.time === undefined) {
        return true;
    }
    return reading.time !== null && Date.parse(reading.time) > Date.parse(before.time);
}
