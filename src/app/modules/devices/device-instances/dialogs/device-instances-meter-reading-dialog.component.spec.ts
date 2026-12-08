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

import { ComponentFixture, discardPeriodicTasks, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { Observable, of, Subject, throwError } from 'rxjs';
import { DeviceCommandResponseModel, DeviceCommandService } from '../../../../core/services/device-command.service';
import { ExportDataService } from '../../../../widgets/shared/export-data.service';
import { DeviceInstanceModel } from '../shared/device-instances.model';
import { MeterReadingSetter } from '../shared/meter-reading-setters';
import {
    CONFIRM_POLL_INTERVAL_MS,
    CONFIRM_POLL_LIMIT_MS,
    DeviceInstancesMeterReadingDialogComponent,
    setterLabels
} from './device-instances-meter-reading-dialog.component';

describe('DeviceInstancesMeterReadingDialogComponent', () => {
    let fixture: ComponentFixture<DeviceInstancesMeterReadingDialogComponent>;
    let component: DeviceInstancesMeterReadingDialogComponent;
    let commands: Spy<DeviceCommandService>;
    let exportData: Spy<ExportDataService>;
    let dialogRef: Spy<MatDialogRef<DeviceInstancesMeterReadingDialogComponent>>;
    let lastValue: { time: string | null; value: number | null };
    let fetch: () => Observable<unknown>;

    const device = { id: 'urn:device:1', name: 'meter', display_name: 'Boiler room meter', device_type_id: 'dt1' } as unknown as DeviceInstanceModel;
    const setter = {
        setService: { id: 'urn:service:set', name: 'SetReading' },
        functionId: 'urn:function:set',
        aspectIds: ['urn:aspect:a', 'urn:aspect:b'],
        readService: { id: 'urn:service:read', name: 'Sensor' },
        readPath: 'GAS.Value',
        characteristicId: 'urn:char:m3',
        unit: 'm³',
        integerOnly: false,
    } as unknown as MeterReadingSetter;
    const secondSetter = { ...setter, setService: { id: 'urn:service:set2', name: 'SetOther' }, readService: { id: 'urn:service:read2', name: 'Other' }, readPath: 'B.Value', unit: 'kWh' } as unknown as MeterReadingSetter;

    function create(options: { responses?: DeviceCommandResponseModel[] | Subject<DeviceCommandResponseModel[]>; setters?: MeterReadingSetter[] } = {}) {
        const responses = options.responses ?? [{ status_code: 200 }];
        commands = createSpyFromClass(DeviceCommandService);
        exportData = createSpyFromClass(ExportDataService);
        dialogRef = createSpyFromClass(MatDialogRef<DeviceInstancesMeterReadingDialogComponent>);
        commands.runCommands.and.returnValue(Array.isArray(responses) ? of(responses) : responses);
        exportData.getLastValuesTimescale.and.callFake(() => fetch() as never);
        TestBed.configureTestingModule({
            imports: [NoopAnimationsModule, DeviceInstancesMeterReadingDialogComponent],
            providers: [
                { provide: DeviceCommandService, useValue: commands },
                { provide: ExportDataService, useValue: exportData },
                { provide: MatDialogRef, useValue: dialogRef },
                { provide: MAT_DIALOG_DATA, useValue: { device, setters: options.setters ?? [setter] } },
            ],
        });
        fixture = TestBed.createComponent(DeviceInstancesMeterReadingDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    }

    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
    const buttons = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).map(b => (b.textContent ?? '').trim());

    beforeEach(() => {
        lastValue = { time: '2026-12-01T10:00:00Z', value: 100 };
        fetch = () => of([lastValue]);
    });

    it('shows the current reading with its unit and reads it from the read service', fakeAsync(() => {
        create();

        expect(exportData.getLastValuesTimescale).toHaveBeenCalledOnceWith([{ deviceId: device.id, serviceId: 'urn:service:read', columnName: 'GAS.Value' }]);
        expect(text()).toContain('Boiler room meter');
        expect(text()).toContain('100');
        expect(text()).toContain('m³');
    }));

    it('asks before setting a value when the device has no reading, and sends only after the confirmation', fakeAsync(() => {
        lastValue = { time: null, value: null };
        create();
        component.input.setValue('5');
        component.submit();
        fixture.detectChanges();

        expect(text()).toContain('No current reading');
        expect(text()).toContain('There is no current reading to compare with. Set it anyway?');
        expect(commands.runCommands).not.toHaveBeenCalled();

        component.confirm();
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
    }));

    it('does not accept a submit before the reading has loaded', fakeAsync(() => {
        const answer = new Subject<unknown>();
        fetch = () => answer;
        create();
        component.input.setValue('150');

        expect(component.canSubmit).toBeFalse();
        component.submit();
        expect(commands.runCommands).not.toHaveBeenCalled();
        expect(component.step).toBe('input');

        answer.next([lastValue]);
        answer.complete();
        component.submit();
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
    }));

    it('blocks the submit when the reading could not be loaded, until a retry has loaded it', fakeAsync(() => {
        fetch = () => throwError(() => new Error('503'));
        create();
        component.input.setValue('50');
        fixture.detectChanges();

        expect(text()).toContain('The current reading could not be loaded');
        expect(buttons()).toContain('Retry');
        component.submit();
        expect(component.step).toBe('input');
        expect(commands.runCommands).not.toHaveBeenCalled();

        fetch = () => of([lastValue]);
        component.retry();
        component.submit();
        // 50 is lower than the 100 that the retry loaded
        expect(component.step).toBe('confirm-lower');
        expect(commands.runCommands).not.toHaveBeenCalled();
    }));

    it('forgets the reading and loads the one of the other meter when the setter is switched', fakeAsync(() => {
        create({ setters: [setter, secondSetter] });
        const answer = new Subject<unknown>();
        fetch = () => answer;
        component.input.setValue('150');
        component.setterIndex = 1;
        component.setterChanged();
        fixture.detectChanges();

        expect(component.current).toBeNull();
        expect(component.input.value).toBe('');
        expect(component.canSubmit).toBeFalse();
        expect(exportData.getLastValuesTimescale.calls.mostRecent().args).toEqual([[{ deviceId: device.id, serviceId: 'urn:service:read2', columnName: 'B.Value' }]]);
        expect(text()).toContain('Loading');
        expect(text()).not.toContain('m³');
    }));

    it('sends the typed value once as a command with the read characteristic and the input aspects', fakeAsync(() => {
        create();
        component.input.setValue('123,5');
        component.submit();

        expect(commands.runCommands).toHaveBeenCalledOnceWith([{
            device_id: device.id, service_id: 'urn:service:set', function_id: 'urn:function:set',
            characteristic_id: 'urn:char:m3', aspect_ids: ['urn:aspect:a', 'urn:aspect:b'], input: 123.5,
        }], true, 25);
        discardPeriodicTasks();
    }));

    it('does not send an invalid value', fakeAsync(() => {
        create();
        component.input.setValue('-3');
        component.submit();

        expect(commands.runCommands).not.toHaveBeenCalled();
        expect(component.step).toBe('input');
    }));

    it('rejects a fraction for an integer meter and accepts a whole number', fakeAsync(() => {
        create({ setters: [{ ...setter, integerOnly: true } as MeterReadingSetter] });
        component.input.setValue('150,5');
        fixture.detectChanges();

        expect(component.input.hasError('integer')).toBeTrue();
        component.submit();
        expect(commands.runCommands).not.toHaveBeenCalled();

        component.input.setValue('150');
        expect(component.input.valid).toBeTrue();
        component.submit();
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
    }));

    it('lets the user choose between a thousands and a decimal separator before anything is sent', fakeAsync(() => {
        create();
        component.input.setValue('1.234');
        component.submit();
        fixture.detectChanges();

        expect(component.step).toBe('choose-separator');
        expect(buttons()).toContain('1234 m³');
        expect(buttons()).toContain('1.234 m³');
        expect(commands.runCommands).not.toHaveBeenCalled();

        component.choose(1234);
        expect((commands.runCommands.calls.mostRecent().args[0] as { input: number }[])[0].input).toBe(1234);
        discardPeriodicTasks();
    }));

    it('still checks the chosen reading against the current one', fakeAsync(() => {
        create();
        component.input.setValue('1,234');
        component.submit();
        component.choose(1.234);

        expect(component.step).toBe('confirm-lower');
        expect(commands.runCommands).not.toHaveBeenCalled();
    }));

    it('does not ask for a choice when the text has no ambiguous separator', fakeAsync(() => {
        create();
        for (const typed of ['12.', '.5', '1234', '12,5']) {
            component.input.setValue(typed);
            component.step = 'input';
            component.submit();
            expect(component.step).not.toBe('choose-separator');
            component.step = 'input';
        }
    }));

    it('sends only one command while the first one is pending, and cannot be closed meanwhile', fakeAsync(() => {
        const pending = new Subject<DeviceCommandResponseModel[]>();
        create({ responses: pending });
        component.input.setValue('150');
        component.submit();
        component.submit();
        component.confirm();
        component.close();

        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        expect(component.step).toBe('sending');
        expect(dialogRef.disableClose).toBeTrue();
        expect(dialogRef.close).not.toHaveBeenCalled();
        pending.next([{ status_code: 200 }]);
        expect(dialogRef.disableClose).toBeFalse();
        component.close();
        expect(dialogRef.close).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
    }));

    it('starts no polling and no request when a late answer arrives after the dialog was destroyed', fakeAsync(() => {
        const pending = new Subject<DeviceCommandResponseModel[]>();
        create({ responses: pending });
        component.input.setValue('150');
        component.submit();
        const calls = exportData.getLastValuesTimescale.calls.count();
        fixture.destroy();

        expect(pending.observed).toBeFalse();
        pending.next([{ status_code: 200 }]);
        tick(CONFIRM_POLL_LIMIT_MS);

        expect(component.outcome).toBeNull();
        expect(exportData.getLastValuesTimescale.calls.count()).toBe(calls);
    }));

    it('asks before a value below the current reading and sends only after the confirmation', fakeAsync(() => {
        create();
        component.input.setValue('90');
        component.submit();

        expect(commands.runCommands).not.toHaveBeenCalled();
        expect(component.step).toBe('confirm-lower');
        fixture.detectChanges();
        expect(text()).toContain('lower than the current one (100 → 90)');

        component.confirm();
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
    }));

    it('goes back from the confirmation without sending', fakeAsync(() => {
        create();
        component.input.setValue('90');
        component.submit();
        component.back();

        expect(component.step).toBe('input');
        expect(commands.runCommands).not.toHaveBeenCalled();
    }));

    it('reports success on 200 and confirms when the device reports the new value with a newer time', fakeAsync(() => {
        create();
        component.input.setValue('150');
        component.submit();

        expect(component.outcome).toBe('success');
        expect(component.confirmation).toBe('waiting');

        tick(CONFIRM_POLL_INTERVAL_MS); // still the old reading
        expect(component.confirmation).toBe('waiting');

        lastValue = { time: '2026-12-07T10:00:00Z', value: 150 };
        tick(CONFIRM_POLL_INTERVAL_MS);
        fixture.detectChanges();

        expect(component.confirmation).toBe('confirmed');
        expect(text()).toContain('Reading set to 150 m³');
        expect(text()).toContain('Confirmed by the device');
        const calls = exportData.getLastValuesTimescale.calls.count();
        tick(CONFIRM_POLL_LIMIT_MS);
        expect(exportData.getLastValuesTimescale.calls.count()).toBe(calls);
    }));

    it('keeps the shown reading when a poll fails', fakeAsync(() => {
        create();
        component.input.setValue('150');
        component.submit();
        fetch = () => throwError(() => new Error('503'));
        tick(CONFIRM_POLL_INTERVAL_MS);

        expect(component.current?.value).toBe(100);
        discardPeriodicTasks();
    }));

    it('does not take an unchanged old reading for the confirmation, and gives up after the limit', fakeAsync(() => {
        lastValue = { time: '2026-12-01T10:00:00Z', value: 150 };
        create();
        component.input.setValue('150');
        component.submit();
        tick(CONFIRM_POLL_LIMIT_MS);
        fixture.detectChanges();

        expect(component.confirmation).toBe('not-reported');
        expect(text()).toContain('has not reported the new reading yet');
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
    }));

    it('stops polling when the dialog is destroyed', fakeAsync(() => {
        create();
        component.input.setValue('150');
        component.submit();
        tick(CONFIRM_POLL_INTERVAL_MS);
        const calls = exportData.getLastValuesTimescale.calls.count();
        fixture.destroy();
        tick(CONFIRM_POLL_LIMIT_MS);

        expect(exportData.getLastValuesTimescale.calls.count()).toBe(calls);
    }));

    it('explains a timeout, reloads the reading and does not send again', fakeAsync(() => {
        create({ responses: [{ status_code: 408 }] });
        component.input.setValue('150');
        component.submit();
        fixture.detectChanges();

        expect(component.outcome).toBe('timeout');
        expect(text()).toContain('The device did not answer in time. The reading may or may not have been set.');
        expect(exportData.getLastValuesTimescale).toHaveBeenCalledTimes(2);
        tick(CONFIRM_POLL_LIMIT_MS);
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
        expect(exportData.getLastValuesTimescale).toHaveBeenCalledTimes(2);
    }));

    it('treats a timeout message under another status as a timeout', fakeAsync(() => {
        create({ responses: [{ status_code: 500, message: 'Request Timeout while waiting' }] });
        component.input.setValue('150');
        component.submit();

        expect(component.outcome).toBe('timeout');
    }));

    it('shows the status code of a rejected command and does not poll', fakeAsync(() => {
        create({ responses: [{ status_code: 502, message: 'device offline' }] });
        component.input.setValue('150');
        component.submit();
        fixture.detectChanges();

        expect(component.outcome).toBe('error');
        expect(text()).toContain('status 502');
        expect(text()).toContain('device offline');
        expect(buttons()).toContain('Back');
        tick(CONFIRM_POLL_LIMIT_MS);
        expect(exportData.getLastValuesTimescale).toHaveBeenCalledTimes(1);
    }));

    it('treats an empty answer, which the service gives for a failed request, as an unknown outcome', fakeAsync(() => {
        create({ responses: [] });
        component.input.setValue('150');
        component.submit();
        fixture.detectChanges();

        expect(component.outcome).toBe('unconfirmed');
        expect(text()).toContain('The platform did not confirm the command. The reading may or may not have been set. Check the current reading before trying again.');
        expect(commands.runCommands).toHaveBeenCalledTimes(1);
    }));

    it('offers only to check the reading after an unknown outcome, which returns to an empty input', fakeAsync(() => {
        for (const responses of [[], [{ status_code: 408 }]]) {
            TestBed.resetTestingModule();
            create({ responses });
            component.input.setValue('150');
            component.submit();
            fixture.detectChanges();

            expect(buttons()).toContain('Check reading');
            expect(buttons()).not.toContain('Back');
            const loads = exportData.getLastValuesTimescale.calls.count();
            component.checkReading();

            expect(component.step).toBe('input');
            expect(component.input.value).toBe('');
            expect(exportData.getLastValuesTimescale.calls.count()).toBe(loads + 1);
            expect(commands.runCommands).toHaveBeenCalledTimes(1);
        }
    }));

    describe('pulse factor', () => {
        const factorSetter = {
            kind: 'pulse-factor', setService: { id: 'urn:service:factor', name: 'SetFactor' }, functionId: 'urn:function:factor',
            aspectIds: ['urn:aspect:a'], readService: { id: 'urn:service:read', name: 'Sensor' }, readPath: 'GAS.Teiler',
            characteristicId: 'urn:char:imp', unit: 'imp/m³', integerOnly: true,
        } as unknown as MeterReadingSetter;
        const readingSetter = { ...setter, kind: 'reading' } as unknown as MeterReadingSetter;

        beforeEach(() => {
            lastValue = { time: '2026-12-01T10:00:00Z', value: 100 };
        });

        it('asks for a confirmation even when the new factor is higher, and sends nothing before it', fakeAsync(() => {
            create({ setters: [factorSetter] });
            component.input.setValue('200');
            component.submit();
            fixture.detectChanges();

            expect(component.step).toBe('confirm-factor');
            expect(text()).toContain('Changing the pulse factor from 100 to 200 keeps the meter reading shown on the device.');
            expect(buttons()).toContain('Change factor');
            expect(commands.runCommands).not.toHaveBeenCalled();
            discardPeriodicTasks();
        }));

        it('names an unknown current factor in the confirmation', fakeAsync(() => {
            lastValue = { time: null, value: null };
            create({ setters: [factorSetter] });
            component.input.setValue('200');
            component.submit();
            fixture.detectChanges();

            expect(text()).toContain('from unknown to 200');
        }));

        it('sends exactly one command with the factor service, function, characteristic and an integer', fakeAsync(() => {
            create({ setters: [factorSetter] });
            component.input.setValue('200');
            component.submit();
            component.confirm();
            component.confirm();

            expect(commands.runCommands).toHaveBeenCalledOnceWith([{
                device_id: device.id, service_id: 'urn:service:factor', function_id: 'urn:function:factor',
                characteristic_id: 'urn:char:imp', aspect_ids: ['urn:aspect:a'], input: 200,
            }], true, 25);
            discardPeriodicTasks();
        }));

        it('rejects 0, a fraction and a value above the limit', fakeAsync(() => {
            create({ setters: [factorSetter] });
            for (const value of ['0', '2.5', '100001']) {
                component.input.setValue(value);
                component.submit();
                expect(component.canSubmit).withContext(value).toBeFalse();
            }
            component.input.setValue('2.5');
            expect(component.input.hasError('integer')).toBeTrue();
            component.input.setValue('0');
            expect(component.input.hasError('range')).toBeTrue();
            expect(commands.runCommands).not.toHaveBeenCalled();
        }));

        it('takes the only valid reading of an ambiguous text without asking', fakeAsync(() => {
            create({ setters: [factorSetter] });
            component.input.setValue('1.234');

            expect(component.canSubmit).toBeTrue();
            expect(component.ambiguous).toBeNull();
            expect(component.parsed).toBe(1234);
        }));

        it('uses the factor texts', fakeAsync(() => {
            create({ setters: [factorSetter] });
            fixture.detectChanges();

            expect(text()).toContain('Current pulse factor');
            expect(text()).toContain('New pulse factor');
            expect(buttons()).toContain('Set pulse factor');
        }));

        it('names each setting by what it sets, not by its service', fakeAsync(() => {
            create({ setters: [readingSetter, factorSetter] });
            fixture.detectChanges();
            (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
            fixture.detectChanges();
            tick();
            const options = Array.from(document.querySelectorAll('mat-option')).map(o => (o.textContent ?? '').trim());

            expect(options).toEqual(['Meter reading', 'Pulse factor']);
            discardPeriodicTasks();
        }));

        it('adds the service name where two settings set the same', () => {
            expect(setterLabels([readingSetter, factorSetter])).toEqual(['Meter reading', 'Pulse factor']);
            expect(setterLabels([setter, secondSetter, factorSetter])).toEqual(['Meter reading (SetReading)', 'Meter reading (SetOther)', 'Pulse factor']);
        });

        it('offers to set the reading after a successful change, and switches to the reading setter', fakeAsync(() => {
            create({ setters: [readingSetter, factorSetter] });
            component.setterIndex = 1;
            component.setterChanged();
            component.input.setValue('200');
            component.submit();
            component.confirm();
            fixture.detectChanges();

            expect(component.outcome).toBe('success');
            expect(text()).toContain('Pulse factor set to 200');
            expect(text()).toContain('Now read the meter and set the reading.');
            expect(buttons()).toContain('Set reading');

            const loads = exportData.getLastValuesTimescale.calls.count();
            component.setReading();
            fixture.detectChanges();

            expect(component.setterIndex).toBe(0);
            expect(component.step).toBe('input');
            expect(component.outcome).toBeNull();
            expect(component.input.value).toBe('');
            expect(exportData.getLastValuesTimescale.calls.count()).toBe(loads + 1);
            expect(exportData.getLastValuesTimescale.calls.mostRecent().args).toEqual([[{ deviceId: device.id, serviceId: 'urn:service:read', columnName: 'GAS.Value' }]]);
            tick(CONFIRM_POLL_LIMIT_MS);
            expect(exportData.getLastValuesTimescale.calls.count()).toBe(loads + 1);
        }));

        it('offers no reading button when the dialog has no reading setter', fakeAsync(() => {
            create({ setters: [factorSetter] });
            component.input.setValue('200');
            component.submit();
            component.confirm();
            fixture.detectChanges();

            expect(buttons()).not.toContain('Set reading');
            discardPeriodicTasks();
        }));

        it('explains a timeout in terms of the pulse factor', fakeAsync(() => {
            create({ setters: [factorSetter], responses: [{ status_code: 408 }] });
            component.input.setValue('200');
            component.submit();
            component.confirm();
            fixture.detectChanges();

            expect(text()).toContain('The pulse factor may or may not have been set. Check the current pulse factor before trying again.');
            expect(buttons()).toContain('Check pulse factor');
            tick(CONFIRM_POLL_LIMIT_MS);
        }));
    });
});
