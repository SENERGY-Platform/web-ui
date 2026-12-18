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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of } from 'rxjs';
import { DialogsService } from 'src/app/core/services/dialogs.service';
import { HeatingWindow, weekSegments } from '../../shared/heating-schedule.plan';
import { HeatingScheduleService } from '../../shared/heating-schedule.service';
import { HeatingZone, serialiseZones } from '../../shared/heating-schedule.zones';
import { EditableWindow, EditableZone, HeatingScheduleDialogComponent, copyForOtherDays, endsNextDay, newWindow, newZone, toEditable, toEditableZones, toWindows, toZones, validate, validateZones, windowOverlapDays, windowProblem, windowSummary, windowTemperatureText } from './schedule-dialog.component';

describe('heating schedule editor rules', () => {
    const window = (change: Partial<EditableWindow> = {}): EditableWindow => ({ ...newWindow(), ...change });

    it('accepts the default new window and a setback', () => {
        expect(validate([newWindow()], 17)).toBeNull();
    });

    it('refuses equal times unless the window is all day', () => {
        expect(validate([window({ from: '08:00', to: '08:00' })], 17)).toContain('All day');
        expect(validate([window({ from: '08:00', to: '08:00', allDay: true })], 17)).toBeNull();
    });

    it('limits the temperature to 5 to 30 in half degrees', () => {
        expect(validate([window({ temperature: 4.5 })], 17)).toContain('between 5 and 30');
        expect(validate([window({ temperature: 30.5 })], 17)).toContain('between 5 and 30');
        expect(validate([window({ temperature: 20.3 })], 17)).toContain('between 5 and 30');
        expect(validate([window({ temperature: null })], 17)).toContain('between 5 and 30');
        expect(validate([window({ temperature: 21.5 })], 17)).toBeNull();
    });

    it('requires a weekday and a whole-number setback', () => {
        expect(validate([window({ weekdays: [] })], 17)).toContain('weekday');
        expect(validate([], 16.5)).toContain('whole number');
        expect(validate([], null)).toContain('whole number');
        expect(validate([], 4)).toContain('whole number');
    });

    describe('24:00', () => {
        const meaning = (entry: HeatingWindow) => weekSegments({ windows: [entry], setback: 10 });
        const roundTrip = (from: string, to: string) => {
            const stored: HeatingWindow = { weekdays: [0, 1], from, to, temperature: 20 };
            const edited = toEditable(stored);
            return { stored, edited, written: edited === null ? null : toWindows([edited])[0] };
        };

        for (const [from, to] of [['18:00', '24:00'], ['00:00', '24:00'], ['24:00', '24:00']]) {
            it(`keeps the meaning of ${from} to ${to}`, () => {
                const { stored, written } = roundTrip(from, to);

                expect(written).not.toBeNull();
                expect(meaning(written!)).toEqual(meaning(stored));
            });
        }

        it('shows a whole day as a whole day', () => {
            expect(roundTrip('00:00', '24:00').edited!.allDay).toBeTrue();
            expect(roundTrip('24:00', '24:00').edited!.allDay).toBeTrue();
            expect(roundTrip('18:00', '24:00').edited).toEqual(jasmine.objectContaining({ from: '18:00', to: '00:00', allDay: false }));
        });

        it('refuses a start of 24:00 with another end instead of rewriting it', () => {
            expect(roundTrip('24:00', '06:00').edited).toBeNull();
            expect(roundTrip('24:00', '00:00').edited).toBeNull();
        });
    });

    it('writes all day as equal times and sorts the weekdays', () => {
        expect(toWindows([toEditable({ weekdays: [1, 0], from: '18:00', to: '22:00', temperature: 20 })!, window({ allDay: true })])).toEqual([
            { weekdays: [0, 1], from: '18:00', to: '22:00', temperature: 20 },
            { weekdays: [0, 1, 2, 3, 4], from: '00:00', to: '00:00', temperature: 20 },
        ]);
    });
});

describe('time window summary rules', () => {
    const window = (change: Partial<EditableWindow> = {}): EditableWindow => ({ ...newWindow(), ...change });

    it('writes the days and the time as one line, all day without a time', () => {
        expect(windowSummary(window())).toBe('Mon to Fri · 06:00–08:00');
        expect(windowSummary(window({ weekdays: [5, 6], allDay: true }))).toBe('Sat, Sun · All day');
        expect(windowSummary(window({ weekdays: [] }))).toContain('No day');
    });

    it('sets the temperature apart and leaves it empty when it is not a number', () => {
        expect(windowTemperatureText(window({ temperature: 21.5 }))).toBe('21.5 °C');
        expect(windowTemperatureText(window({ temperature: null }))).toBe('');
    });

    it('names what is wrong with one window', () => {
        expect(windowProblem(window())).toBeNull();
        expect(windowProblem(window({ weekdays: [] }))).toContain('weekday');
        expect(windowProblem(window({ from: '' }))).toContain('start and an end');
        expect(windowProblem(window({ temperature: 3 }))).toContain('between 5 and 30');
    });

    it('copies to the weekdays the original leaves out, and to the same ones when it has all seven', () => {
        expect(copyForOtherDays(window({ temperature: 22 }))).toEqual(window({ weekdays: [5, 6], temperature: 22 }));
        expect(copyForOtherDays(window({ weekdays: [0, 1, 2, 3, 4, 5, 6] })).weekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
        const original = window();
        copyForOtherDays(original).weekdays.push(1);
        expect(original.weekdays).toEqual([0, 1, 2, 3, 4]);
    });

    it('says a window ends the next day only when it is valid, not all day and starts after it ends', () => {
        expect(endsNextDay(window({ weekdays: [5], from: '22:00', to: '01:00' }))).toBeTrue();
        expect(endsNextDay(window())).toBeFalse();
        expect(endsNextDay(window({ from: '22:00', to: '01:00', allDay: true }))).toBeFalse();
        expect(endsNextDay(window({ from: '22:00', to: '01:00', weekdays: [] }))).toBeFalse();
    });

    it('finds the overlap with the other valid windows of the zone and ignores a window with a problem', () => {
        const mine = window({ weekdays: [0, 1, 2], from: '06:00', to: '08:00' });
        const other = window({ weekdays: [0, 1, 2, 4], from: '07:30', to: '10:00' });
        const broken = window({ weekdays: [3], from: '06:00', to: '08:00', temperature: 99 });

        expect(windowOverlapDays([mine, other, broken], mine)).toEqual([0, 1, 2]);
        expect(windowOverlapDays([mine, broken], mine)).toEqual([]);
        expect(windowOverlapDays([mine, other, broken], broken)).toEqual([]);
        expect(windowOverlapDays([mine, window({ weekdays: [0], from: '08:00', to: '09:00' })], mine)).toEqual([]);
    });
});

describe('zone editor rules', () => {
    const thermostats = [{ deviceId: 'urn:a', label: 'A' }, { deviceId: 'urn:b', label: 'B' }];
    const zone = (change: Partial<EditableZone> = {}): EditableZone => ({ ...newZone(0), ...change });

    it('accepts one rest zone and a list of zones that share the thermostats', () => {
        expect(validateZones([zone({ rest: true })], 17, thermostats)).toBeNull();
        expect(validateZones([zone({ name: 'X', devices: ['urn:a'] }), zone({ name: 'Y', rest: true })], 17, thermostats)).toBeNull();
    });

    it('refuses a thermostat in two zones', () => {
        expect(validateZones([zone({ name: 'X', devices: ['urn:a'] }), zone({ name: 'Y', devices: ['urn:a'] })], 17, thermostats)).toContain('X');
    });

    it('refuses two rest zones', () => {
        expect(validateZones([zone({ name: 'X', rest: true }), zone({ name: 'Y', rest: true })], 17, thermostats)).toContain('Only one zone');
    });

    it('refuses zone names that are equal after trimming and counts an empty name as its position', () => {
        expect(validateZones([zone({ name: 'Bad', devices: ['urn:a'] }), zone({ name: ' Bad ', devices: ['urn:b'] })], 17, thermostats)).toContain('unique');
        expect(validateZones([zone({ name: '', devices: ['urn:a'] }), zone({ name: 'Zone 1', devices: ['urn:b'] })], 17, thermostats)).toContain('unique');
    });

    it('needs at least one zone with a selected thermostat', () => {
        expect(validateZones([zone({ devices: [] })], 17, thermostats)).toContain('No zone has a thermostat');
        expect(validateZones([zone({ rest: true })], 17, [])).toContain('No zone has a thermostat');
    });

    it('checks the windows of every zone with its name and the own setback only when it is switched on', () => {
        expect(validateZones([zone({ name: 'X', rest: true, windows: [newWindow(), { ...newWindow(), temperature: 40 }] })], 17, thermostats)).toMatch(/^X, Window 2: /);
        expect(validateZones([zone({ rest: true, ownSetback: false, setback: 2 })], 17, thermostats)).toBeNull();
        expect(validateZones([zone({ rest: true, ownSetback: true, setback: 2 })], 17, thermostats)).toContain('own setback');
        expect(validateZones([zone({ rest: true })], null, thermostats)).toContain('setback');
    });

    it('takes the stored zones over and keeps device ids that are not selected', () => {
        const zones = toEditableZones([
            { name: 'Bad', devices: ['urn:a', 'urn:gone'], windows: [{ weekdays: [0], from: '06:00', to: '08:00', temperature: 20 }], setback: 19 },
            { name: 'Rest', devices: null, windows: [], setback: null },
        ], 17)!;

        expect(zones.map((entry) => [entry.name, entry.rest, entry.devices, entry.ownSetback, entry.setback])).toEqual([
            ['Bad', false, ['urn:a', 'urn:gone'], true, 19],
            ['Rest', true, [], false, 17],
        ]);
    });

    it('has no form for a window it cannot show', () => {
        expect(toEditableZones([{ name: 'X', devices: null, windows: [{ weekdays: [0], from: '24:00', to: '06:00', temperature: 20 }], setback: null }], 17)).toBeNull();
    });

    it('writes an unselected device id back unchanged, also after another thermostat is toggled', () => {
        const stored: HeatingZone[] = [{ name: 'Bad', devices: ['urn:gone', 'urn:a'], windows: [], setback: null }, { name: 'Rest', devices: null, windows: [], setback: null }];
        const zones = toEditableZones(stored, 17)!;

        expect(toZones(zones)).toEqual(stored);

        zones[0].devices = zones[0].devices.filter((id) => id !== 'urn:a');
        expect(toZones(zones)[0].devices).toEqual(['urn:gone']);
    });

    it('writes the form back as stored zones and the legacy shape for a lone rest zone', () => {
        expect(toZones([zone({ name: ' Bad ', devices: ['urn:a'], ownSetback: true, setback: 19 }), zone({ name: 'Rest', rest: true })])).toEqual([
            { name: 'Bad', devices: ['urn:a'], windows: [{ weekdays: [0, 1, 2, 3, 4], from: '06:00', to: '08:00', temperature: 20 }], setback: 19 },
            { name: 'Rest', devices: null, windows: [{ weekdays: [0, 1, 2, 3, 4], from: '06:00', to: '08:00', temperature: 20 }], setback: null },
        ]);
        expect(serialiseZones(toZones([zone({ name: 'Alle', rest: true })]))).toBe('{"windows":[{"weekdays":[0,1,2,3,4],"from":"06:00","to":"08:00","temperature":20}]}');
        expect(serialiseZones(toZones([zone({ name: ' ', rest: true })]))).toContain('{"windows":');
        expect(serialiseZones(toZones([zone({ name: 'Living', rest: true })]))).toMatch(/^\{"zones":\[\{"name":"Living","windows"/);
    });
});

/** A dialog ref that records close and lets a test fire the backdrop click and the key events. */
function serviceMock(releaseParameters: string[] | null = []): jasmine.SpyObj<HeatingScheduleService> {
    const service = jasmine.createSpyObj<HeatingScheduleService>('HeatingScheduleService', ['saveSchedule', 'releaseParameterIds']);
    service.releaseParameterIds.and.returnValue(of(releaseParameters));
    return service;
}

function dialogRefMock() {
    const backdrop = new Subject<MouseEvent>();
    const keys = new Subject<KeyboardEvent>();
    const ref = { disableClose: false, close: jasmine.createSpy('close'), backdropClick: () => backdrop.asObservable(), keydownEvents: () => keys.asObservable() };
    return { ref, backdrop, keys };
}

describe('HeatingScheduleDialogComponent zones', () => {
    let fixture: ComponentFixture<HeatingScheduleDialogComponent>;
    let component: HeatingScheduleDialogComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: dialogRefMock().ref },
                {
                    provide: MAT_DIALOG_DATA,
                    useValue: {
                        instance: { id: 'inst-1' },
                        zones: [{ name: 'Alle', devices: null, windows: [], setback: null }],
                        setback: 17,
                        thermostats: [{ deviceId: 'urn:a', label: 'A' }, { deviceId: 'urn:b', label: 'B' }],
                    },
                },
                { provide: DialogsService, useValue: { openConfirmDialog: () => ({ afterClosed: () => of(true) }) } },
                { provide: HeatingScheduleService, useValue: serviceMock() },
            ],
        })
            .overrideComponent(HeatingScheduleDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();
        fixture = TestBed.createComponent(HeatingScheduleDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('adds a named zone with the default window and keeps the names unique', () => {
        component.addZone();
        component.addZone();

        expect(component.zones.map((zone) => zone.name)).toEqual(['Alle', 'Zone 2', 'Zone 3']);
        expect(component.zones[1].windows).toEqual([newWindow()]);
        expect(component.zones[1].devices).toEqual([]);

        component.removeZone(1);
        component.addZone();

        expect(component.zones.map((zone) => zone.name)).toEqual(['Alle', 'Zone 3', 'Zone 4']);
    });

    it('keeps at least one zone', () => {
        component.removeZone(0);

        expect(component.zones.length).toBe(1);
    });

    it('locks a thermostat that another zone has and the rest toggle while one zone has it', () => {
        component.setRest(component.zones[0], false);
        component.addZone();
        component.setDevice(component.zones[0], 'urn:a', true);

        expect(component.takenBy(component.zones[1], 'urn:a')).toBe('Alle');
        expect(component.takenBy(component.zones[0], 'urn:a')).toBeNull();
        expect(component.restElsewhere(component.zones[1])).toBeFalse();

        component.setRest(component.zones[1], true);

        expect(component.restElsewhere(component.zones[0])).toBeTrue();
        expect(component.restElsewhere(component.zones[1])).toBeFalse();
    });

    it('keeps the thermostats of a zone while it is the rest zone and writes them again after the toggle is off', () => {
        const zone = toEditableZones([{ name: 'Bad', devices: ['urn:gone', 'urn:a'], windows: [], setback: null }], 17)![0];
        component.zones = [zone];

        component.setRest(zone, true);
        expect(toZones(component.zones)[0].devices).toBeNull();

        component.setRest(zone, false);
        expect(toZones(component.zones)[0].devices).toEqual(['urn:gone', 'urn:a']);
    });

    it('does not lock a thermostat for other zones because a rest zone still holds its hidden id', () => {
        component.setRest(component.zones[0], false);
        component.addZone();
        component.setDevice(component.zones[0], 'urn:a', true);
        component.setRest(component.zones[0], true);

        expect(component.takenBy(component.zones[1], 'urn:a')).toBeNull();
    });

    it('adds and removes single thermostats', () => {
        component.setRest(component.zones[0], false);
        component.setDevice(component.zones[0], 'urn:a', true);
        component.setDevice(component.zones[0], 'urn:b', true);
        component.setDevice(component.zones[0], 'urn:a', false);

        expect(component.zones[0].devices).toEqual(['urn:b']);
    });
});

describe('HeatingScheduleDialogComponent save', () => {
    let fixture: ComponentFixture<HeatingScheduleDialogComponent>;
    let dialogRef: ReturnType<typeof dialogRefMock>['ref'];
    let saving: Subject<boolean>;
    let service: jasmine.SpyObj<HeatingScheduleService>;

    beforeEach(async () => {
        dialogRef = dialogRefMock().ref;
        saving = new Subject<boolean>();
        service = serviceMock();
        service.saveSchedule.and.returnValue(saving);
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: dialogRef },
                { provide: MAT_DIALOG_DATA, useValue: { instance: { id: 'inst-1' }, zones: [{ name: 'Alle', devices: null, windows: [], setback: null }], setback: 17, thermostats: [{ deviceId: 'urn:a', label: 'A' }] } },
                { provide: DialogsService, useValue: { openConfirmDialog: () => ({ afterClosed: () => of(true) }) } },
                { provide: HeatingScheduleService, useValue: service },
            ],
        })
            .overrideComponent(HeatingScheduleDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();
        fixture = TestBed.createComponent(HeatingScheduleDialogComponent);
        fixture.detectChanges();
    });

    it('cannot be dismissed while the save runs and closes with true after it', () => {
        fixture.componentInstance.save();

        expect(service.saveSchedule).toHaveBeenCalledOnceWith('inst-1', '{"windows":[]}', 17, {});
        expect(dialogRef.disableClose).toBeTrue();
        fixture.componentInstance.close();
        expect(dialogRef.close).not.toHaveBeenCalled();

        saving.next(true);

        expect(dialogRef.close).toHaveBeenCalledOnceWith(true);
    });

    it('can be closed again when the save failed', () => {
        fixture.componentInstance.save();
        saving.next(false);

        expect(dialogRef.close).not.toHaveBeenCalled();
        fixture.componentInstance.close();
        expect(dialogRef.close).toHaveBeenCalledOnceWith(false);
    });
});

describe('HeatingScheduleDialogComponent windows and closing', () => {
    let fixture: ComponentFixture<HeatingScheduleDialogComponent>;
    let component: HeatingScheduleDialogComponent;
    let mock: ReturnType<typeof dialogRefMock>;
    let confirm: jasmine.Spy;
    let questions: Array<Subject<boolean>>;

    const stored: HeatingZone[] = [{
        name: 'Alle',
        devices: null,
        windows: [
            { weekdays: [0, 1, 2, 3, 4], from: '06:00', to: '08:00', temperature: 20 },
            { weekdays: [0, 1, 2, 4], from: '07:30', to: '10:00', temperature: 22 },
            { weekdays: [5], from: '22:00', to: '01:00', temperature: 21 },
        ],
        setback: null,
    }];

    beforeEach(async () => {
        mock = dialogRefMock();
        questions = [];
        confirm = jasmine.createSpy('openConfirmDialog').and.callFake(() => {
            const question = new Subject<boolean>();
            questions.push(question);
            return { afterClosed: () => question.asObservable() };
        });
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: mock.ref },
                { provide: MAT_DIALOG_DATA, useValue: { instance: { id: 'inst-1' }, zones: stored, setback: 17, thermostats: [{ deviceId: 'urn:a', label: 'A' }] } },
                { provide: DialogsService, useValue: { openConfirmDialog: confirm } },
                { provide: HeatingScheduleService, useValue: serviceMock() },
            ],
        })
            .overrideComponent(HeatingScheduleDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();
        fixture = TestBed.createComponent(HeatingScheduleDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    const el = (): HTMLElement => fixture.nativeElement;
    const windows = () => component.zones[0].windows;
    /** Answers the oldest open question like a dialog that closes. */
    const answer = (value: boolean): void => {
        const question = questions.shift()!;
        question.next(value);
        question.complete();
    };

    it('shows a stored window as one summary line with the temperature set apart and no controls', () => {
        const lines = Array.from(el().querySelectorAll('.window-summary')).map((line) => [line.querySelector('.summary-text')!.textContent, line.querySelector('.summary-temperature')!.textContent]);

        expect(lines).toEqual([['Mon to Fri · 06:00–08:00', '20 °C'], ['Mon to Wed, Fri · 07:30–10:00', '22 °C'], ['Sat · 22:00–01:00', '21 °C']]);
        expect(el().querySelector('.window mat-button-toggle-group')).toBeNull();
        expect(el().querySelector('.copy')!.getAttribute('aria-label')).toBe('Copy time window');
        expect(el().querySelector('.remove[aria-label="Delete time window"]')).not.toBeNull();
    });

    it('opens the controls of a window by a click on its line and closes them by another', () => {
        (el().querySelector('.window-summary') as HTMLElement).click();
        fixture.detectChanges();
        expect(el().querySelectorAll('.window mat-button-toggle-group').length).toBe(1);
        expect(el().querySelector('.window-summary')!.getAttribute('aria-expanded')).toBe('true');

        (el().querySelector('.window-summary') as HTMLElement).click();
        fixture.detectChanges();
        expect(el().querySelector('.window mat-button-toggle-group')).toBeNull();
    });

    it('keeps a window with a problem open and ignores the click that would close it', () => {
        windows()[0].weekdays = [];
        fixture.detectChanges();

        expect(component.isOpen(windows()[0])).toBeTrue();
        component.toggleWindow(windows()[0]);
        expect(component.isOpen(windows()[0])).toBeTrue();
    });

    it('starts an added window open and a copy open, right after the original', () => {
        component.addWindow(component.zones[0]);
        expect(component.isOpen(windows()[3])).toBeTrue();
        expect(component.isOpen(windows()[0])).toBeFalse();

        component.copyWindow(component.zones[0], 0);

        expect(windows()[1]).toEqual({ weekdays: [5, 6], from: '06:00', to: '08:00', temperature: 20, allDay: false });
        expect(component.isOpen(windows()[1])).toBeTrue();
        expect(windows().length).toBe(5);
    });

    it('shows the hints at a closed window', () => {
        fixture.detectChanges();
        const overlaps = Array.from(el().querySelectorAll('.overlap')).map((hint) => hint.textContent);

        expect(overlaps).toEqual(['Overlaps another time window on Mon to Wed, Fri. The warmer one applies.', 'Overlaps another time window on Mon to Wed, Fri. The warmer one applies.']);
        expect(Array.from(el().querySelectorAll('.ends-next-day')).map((hint) => hint.textContent)).toEqual(['Ends the next day.']);
    });

    it('closes at once without changes, also on Escape and on a click on the backdrop', () => {
        component.close();
        mock.keys.next({ key: 'Escape' } as KeyboardEvent);
        mock.backdrop.next({} as MouseEvent);

        expect(confirm).not.toHaveBeenCalled();
        expect(mock.ref.close).toHaveBeenCalledTimes(3);
        expect(mock.ref.disableClose).toBeTrue();
    });

    it('does not count opening a window as a change', () => {
        component.toggleWindow(windows()[0]);
        component.close();

        expect(confirm).not.toHaveBeenCalled();
        expect(mock.ref.close).toHaveBeenCalledOnceWith(false);
    });

    it('asks before it discards changes, from the cancel button, Escape and the backdrop alike', () => {
        component.copyWindow(component.zones[0], 0);
        component.close();

        expect(confirm).toHaveBeenCalledOnceWith('Discard changes?', 'The heating plan was changed and not saved.', { cancel: 'Keep editing', confirm: 'Discard' });
        expect(mock.ref.close).not.toHaveBeenCalled();

        answer(false);
        mock.keys.next({ key: 'Escape' } as KeyboardEvent);
        expect(confirm).toHaveBeenCalledTimes(2);
        answer(false);
        mock.keys.next({ key: 'Enter' } as KeyboardEvent);
        mock.backdrop.next({} as MouseEvent);
        expect(confirm).toHaveBeenCalledTimes(3);
        expect(mock.ref.close).not.toHaveBeenCalled();

        answer(true);
        expect(mock.ref.close).toHaveBeenCalledOnceWith(false);
    });

    it('asks once while the question is open', () => {
        component.setback = 18;
        component.close();
        component.close();

        expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('counts a change that is undone as no change', () => {
        component.setback = 18;
        component.setback = 17;
        component.close();

        expect(confirm).not.toHaveBeenCalled();
    });
});

describe('HeatingScheduleDialogComponent manual and warm-up choices', () => {
    let fixture: ComponentFixture<HeatingScheduleDialogComponent>;
    let component: HeatingScheduleDialogComponent;
    let service: jasmine.SpyObj<HeatingScheduleService>;
    let confirm: jasmine.Spy;
    let mock: ReturnType<typeof dialogRefMock>;

    const open = async (releaseParameters: string[] | null, parameters: Array<{ id: string; value: unknown }>): Promise<void> => {
        mock = dialogRefMock();
        service = serviceMock(releaseParameters);
        service.saveSchedule.and.returnValue(of(true));
        confirm = jasmine.createSpy('openConfirmDialog').and.returnValue({ afterClosed: () => of(true) });
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: mock.ref },
                { provide: MAT_DIALOG_DATA, useValue: { instance: { id: 'inst-1', release_id: 'rel-1', parameters }, zones: [{ name: 'Alle', devices: null, windows: [], setback: null }], setback: 17, thermostats: [{ deviceId: 'urn:a', label: 'A' }] } },
                { provide: DialogsService, useValue: { openConfirmDialog: confirm } },
                { provide: HeatingScheduleService, useValue: service },
            ],
        })
            .overrideComponent(HeatingScheduleDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();
        fixture = TestBed.createComponent(HeatingScheduleDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    };
    const el = (): HTMLElement => fixture.nativeElement;

    it('shows a control only for a parameter the release has', async () => {
        await open(['schedule', 'setback', 'warmup'], []);

        expect(el().querySelector('.choice.manual')).toBeNull();
        expect(el().querySelector('.choice.warmup')).not.toBeNull();
    });

    it('shows no control when the release parameters cannot be loaded', async () => {
        await open(null, []);

        expect(el().querySelector('.choice')).toBeNull();
    });

    it('starts on the stored values and on the defaults when the instance has none', async () => {
        await open(['manual', 'warmup'], [{ id: 'manual', value: '120' }, { id: 'warmup', value: 'plan' }]);
        expect([component.manual, component.warmup]).toEqual(['120', 'plan']);

        TestBed.resetTestingModule();
        await open(['manual', 'warmup'], []);
        expect([component.manual, component.warmup]).toEqual(['next', 'show']);
    });

    it('writes both values in the one save', async () => {
        await open(['manual', 'warmup'], []);
        component.manual = 'enforce';
        component.warmup = 'plan';

        component.save();

        expect(service.saveSchedule).toHaveBeenCalledOnceWith('inst-1', '{"windows":[]}', 17, { manual: 'enforce', warmup: 'plan' });
    });

    it('leaves out the value of a parameter the release lacks', async () => {
        await open(['warmup'], []);
        component.manual = '60';

        component.save();

        expect(service.saveSchedule.calls.mostRecent().args[3]).toEqual({ warmup: 'show' });
    });

    it('counts a changed value as a change and asks before it discards it', async () => {
        await open(['manual', 'warmup'], []);
        component.close();
        expect(mock.ref.close).toHaveBeenCalledOnceWith(false);
        mock.ref.close.calls.reset();

        component.warmup = 'plan';
        expect(component.changed).toBeTrue();
        confirm.and.returnValue({ afterClosed: () => of(false) });
        component.close();

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(mock.ref.close).not.toHaveBeenCalled();

        component.warmup = 'show';
        expect(component.changed).toBeFalse();
        component.manual = '240';
        expect(component.changed).toBeTrue();
    });

    it('hints at the location only while it is empty', async () => {
        await open(['warmup'], [{ id: 'location', value: '' }]);
        expect(el().querySelector('.location-hint')?.textContent).toContain('Needs the location of the building.');

        TestBed.resetTestingModule();
        await open(['warmup'], [{ id: 'location', value: '52.5,13.4' }]);
        expect(el().querySelector('.location-hint')).toBeNull();
    });
});
