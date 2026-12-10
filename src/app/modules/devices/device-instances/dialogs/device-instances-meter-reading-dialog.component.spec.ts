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
import { ThingModel } from '../../things/shared/things.model';
import { ThingsService } from '../../things/shared/things.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ExportDataService } from '../../../../widgets/shared/export-data.service';
import { AuditService } from '../../../audit/shared/audit.service';
import { AuditEntry, AuditEntryList } from '../../../audit/shared/audit.model';
import { DeviceInstanceModel } from '../shared/device-instances.model';
import { MeterReadingSetter } from '../shared/meter-reading-setters';
import {
    CONFIRM_POLL_INTERVAL_MS,
    CORRECTION_FAILED_MESSAGE,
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
    let things: Spy<ThingsService>;
    let snackBar: Spy<MatSnackBar>;
    let audit: Spy<AuditService>;
    let auditReadable: boolean;
    let history: Observable<AuditEntryList | null>;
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
        things = createSpyFromClass(ThingsService);
        things.getThingsByDevices.and.returnValue(of([]));
        snackBar = createSpyFromClass(MatSnackBar);
        audit = createSpyFromClass(AuditService);
        audit.userHasReadAuthorization.and.returnValue(auditReadable);
        audit.entries.and.callFake(() => history);
        commands.runCommands.and.returnValue(Array.isArray(responses) ? of(responses) : responses);
        exportData.getLastValuesTimescale.and.callFake(() => fetch() as never);
        TestBed.configureTestingModule({
            imports: [NoopAnimationsModule, DeviceInstancesMeterReadingDialogComponent],
            providers: [
                { provide: DeviceCommandService, useValue: commands },
                { provide: ExportDataService, useValue: exportData },
                { provide: MatDialogRef, useValue: dialogRef },
                { provide: ThingsService, useValue: things },
                { provide: MatSnackBar, useValue: snackBar },
                { provide: AuditService, useValue: audit },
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
        history = of({ entries: [], total: 0 });
        auditReadable = true;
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

    describe('counter reset on the meter thing', () => {
        const meter = (extra: Partial<ThingModel> = {}) => ({
            id: 'thing1', name: 'Gas 01', kind: 'meter', attributes: [], content_variables: [], owner_id: 'o',
            device_links: [
                { id: 'old', device_id: device.id, from: '2025-01-01T00:00:00Z', until: '2025-06-01T00:00:00Z' },
                { id: 'open', device_id: device.id, from: '2025-06-01T00:00:00Z', until: null, factor: 2,
                    readings: [{ service_id: 'urn:service:read', column: 'GAS.Value', from_value: 1 }] },
            ],
            ...extra,
        }) as ThingModel;

        beforeEach(() => jasmine.clock().install());
        afterEach(() => jasmine.clock().uninstall());

        it('swaps the open link on the same device, at the instant before the command, with the old and the new reading', fakeAsync(() => {
            jasmine.clock().mockDate(new Date('2026-12-09T10:00:00.123Z'));
            create();
            things.getThingsByDevices.and.returnValue(of([meter()]));
            things.swapDeviceLink.and.returnValue(of(meter()));
            component.input.setValue('150');
            component.submit();
            fixture.detectChanges();

            expect(things.getThingsByDevices).toHaveBeenCalledOnceWith([device.id]);
            expect(things.swapDeviceLink).toHaveBeenCalledOnceWith('thing1', 'open', {
                at: '2026-12-09T10:00:00.123Z', device_id: device.id, factor: 2,
                until_values: [{ service_id: 'urn:service:read', column: 'GAS.Value', until_value: 100 }],
                readings: [{ service_id: 'urn:service:read', column: 'GAS.Value', from_value: 150 }],
            });
            expect(text()).toContain('The correction is recorded on the meter.');
            discardPeriodicTasks();
        }));

        it('leaves until_values empty when the device had no reading', fakeAsync(() => {
            lastValue = { time: null, value: null };
            create();
            things.getThingsByDevices.and.returnValue(of([meter()]));
            things.swapDeviceLink.and.returnValue(of(meter()));
            component.input.setValue('5');
            component.submit();
            component.confirm();

            expect(things.swapDeviceLink.calls.mostRecent().args[2].until_values).toEqual([]);
            discardPeriodicTasks();
        }));

        it('does nothing extra when the device has no open link on a meter', fakeAsync(() => {
            create();
            things.getThingsByDevices.and.returnValue(of([meter({ kind: 'consumer' }), meter({ device_links: [] })]));
            component.input.setValue('150');
            component.submit();

            expect(things.swapDeviceLink).not.toHaveBeenCalled();
            expect(component.correction).toBe('none');
            discardPeriodicTasks();
        }));

        it('does not ask for things when the command failed', fakeAsync(() => {
            create({ responses: [{ status_code: 500, message: 'no' }] });
            component.input.setValue('150');
            component.submit();

            expect(things.getThingsByDevices).not.toHaveBeenCalled();
        }));

        it('keeps the reading set and says so when the swap fails', fakeAsync(() => {
            create();
            things.getThingsByDevices.and.returnValue(of([meter()]));
            things.swapDeviceLink.and.returnValue(of(null));
            component.input.setValue('150');
            component.submit();
            fixture.detectChanges();

            expect(component.outcome).toBe('success');
            expect(snackBar.open).toHaveBeenCalledWith(CORRECTION_FAILED_MESSAGE, 'close', jasmine.anything());
            expect(text()).toContain('The correction could not be recorded on the meter.');
            discardPeriodicTasks();
        }));

        it('also reports it when the meter lookup fails', fakeAsync(() => {
            create();
            things.getThingsByDevices.and.returnValue(of(undefined));
            component.input.setValue('150');
            component.submit();

            expect(things.swapDeviceLink).not.toHaveBeenCalled();
            expect(component.correction).toBe('failed');
            discardPeriodicTasks();
        }));

        it('still swaps when the dialog is closed while the lookup is pending', fakeAsync(() => {
            const lookup = new Subject<ThingModel[]>();
            create();
            things.getThingsByDevices.and.returnValue(lookup as never);
            things.swapDeviceLink.and.returnValue(of(meter()));
            component.input.setValue('150');
            component.submit();
            fixture.destroy();
            lookup.next([meter()]);

            expect(things.swapDeviceLink).toHaveBeenCalledTimes(1);
            discardPeriodicTasks();
        }));
    });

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

        it('records nothing on the meter for a pure factor change', fakeAsync(() => {
            create({ setters: [factorSetter] });
            component.input.setValue('40');
            component.submit();
            component.confirm();

            expect(commands.runCommands).toHaveBeenCalledTimes(1);
            expect(things.getThingsByDevices).not.toHaveBeenCalled();
            discardPeriodicTasks();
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

    describe('recent changes', () => {
        const entry = {
            id: 'e1',
            time: '2026-12-09T08:00:00Z',
            actor: { id: 'user-1', name: 'anna', type: 'user' },
            action: 'command',
            resource: { type: 'device', id: device.id },
            previous: { service_id: 'urn:service:read', time: '2026-12-09T07:59:00Z', value: { energy: 1230.1 } },
            current: null,
            details: { input: 1234.5 },
            result: { code: 200, message: '' },
            cause: 'direct',
        } as unknown as AuditEntry;

        it('asks for the last five commands of this device', fakeAsync(() => {
            create();

            expect(audit.entries).toHaveBeenCalledOnceWith({ resource_type: ['device'], resource_id: device.id, action: ['command'], limit: 5, offset: 0 });
            discardPeriodicTasks();
        }));

        it('shows the set value, the value before and the result of each command', fakeAsync(() => {
            history = of({ entries: [entry], total: 1 });
            create();
            fixture.detectChanges();

            expect(text()).toContain('Recent changes');
            expect(text()).toContain('anna');
            expect(text()).toContain('1234.5');
            expect(text()).toContain('{"energy":1230.1}');
            expect(text()).toContain('200');
            discardPeriodicTasks();
        }));

        it('shows nothing and asks for nothing without read access to the audit log', fakeAsync(() => {
            auditReadable = false;
            create();
            fixture.detectChanges();

            expect(audit.entries).not.toHaveBeenCalled();
            expect(text()).not.toContain('Recent changes');
            discardPeriodicTasks();
        }));

        const older = { ...entry, id: 'old', time: '2000-01-01T00:00:00Z' } as AuditEntry;
        const newer = { ...entry, id: 'new', time: '2999-01-01T00:00:00Z' } as AuditEntry;

        it('reloads the history every 2 s after a command until an entry newer than the command shows up', fakeAsync(() => {
            history = of({ entries: [older], total: 1 });
            create();
            audit.entries.calls.reset();
            component.input.setValue('150');
            component.submit();
            expect(component.outcome).toBe('success');

            tick(2000);
            expect(audit.entries).toHaveBeenCalledTimes(1);

            history = of({ entries: [newer, older], total: 2 });
            tick(2000);
            expect(audit.entries).toHaveBeenCalledTimes(2);
            expect(component.history.length).toBe(2);

            tick(10000);
            expect(audit.entries).toHaveBeenCalledTimes(2);
            discardPeriodicTasks();
        }));

        it('gives up after 60 s without a message', fakeAsync(() => {
            history = of({ entries: [older], total: 1 });
            create();
            audit.entries.calls.reset();
            component.input.setValue('150');
            component.submit();

            tick(60000);
            expect(audit.entries).toHaveBeenCalledTimes(30);
            tick(10000);
            expect(audit.entries).toHaveBeenCalledTimes(30);
            expect(text()).not.toContain('could not be loaded');
            discardPeriodicTasks();
        }));

        it('stops reloading when the dialog is closed', fakeAsync(() => {
            history = of({ entries: [older], total: 1 });
            create();
            audit.entries.calls.reset();
            component.input.setValue('150');
            component.submit();

            fixture.destroy();
            tick(10000);
            expect(audit.entries).not.toHaveBeenCalled();
            discardPeriodicTasks();
        }));

        it('says so when the history could not be loaded and keeps the dialog usable', fakeAsync(() => {
            history = of(null);
            create();
            fixture.detectChanges();

            expect(text()).toContain('The recent changes could not be loaded.');
            expect(buttons()).toContain('Set reading');
            discardPeriodicTasks();
        }));
    });
});
