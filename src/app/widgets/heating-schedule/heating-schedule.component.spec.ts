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
import { MatDialog } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { DeviceCommandService } from 'src/app/core/services/device-command.service';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { DeviceTypeService } from 'src/app/modules/metadata/device-types-overview/shared/device-type.service';
import { DeviceInstanceModel } from 'src/app/modules/devices/device-instances/shared/device-instances.model';
import { DeviceTypeModel } from 'src/app/modules/metadata/device-types-overview/shared/device-type.model';
import { DashboardService } from 'src/app/modules/dashboard/shared/dashboard.service';
import { WidgetModel } from 'src/app/modules/dashboard/shared/dashboard-widget.model';
import { SmartServiceInstanceModel } from 'src/app/modules/smart-services/instances/shared/instances.model';
import { SmartServiceInstanceService } from 'src/app/modules/smart-services/instances/shared/instances.service';
import { HeatingScheduleComponent } from './heating-schedule.component';
import { AIR_ASPECT, BATTERY_FUNCTION, BINARY_STATE_FUNCTION, CELSIUS_CHARACTERISTIC, HEATING_ASPECT, READING_ASPECT, TARGET_ASPECT, TEMPERATURE_FUNCTION } from './shared/heating-schedule.details';
import { HeatingScheduleService } from './shared/heating-schedule.service';
import { WARMUP_COLUMNS, WarmupConfig, ZoneWarmup, parseWarmupRow } from './shared/heating-schedule.warmup';
import { HeatingHistoryService } from './shared/heating-schedule.history.service';
import { HeatingWarmupService } from './shared/heating-schedule.warmup.service';

describe('HeatingScheduleComponent', () => {
    let component: HeatingScheduleComponent;
    let fixture: ComponentFixture<HeatingScheduleComponent>;
    let instances: jasmine.SpyObj<SmartServiceInstanceService>;
    let dialog: jasmine.SpyObj<MatDialog>;
    let init: Subject<string>;
    let devices: jasmine.SpyObj<DeviceInstancesService>;
    let deviceTypes: jasmine.SpyObj<DeviceTypeService>;
    let commands: jasmine.SpyObj<DeviceCommandService>;
    let warmup: jasmine.SpyObj<HeatingWarmupService>;
    let history: jasmine.SpyObj<HeatingHistoryService>;

    const configuredWidget = { id: 'w1', name: 'Heating', type: 'heating_schedule', properties: { heatingSchedule: { instanceId: 'inst-1' } } } as unknown as WidgetModel;
    const schedule = '{"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"00:00","to":"00:00","temperature":21}]}';

    const option = (id: string, label: string) => JSON.stringify({ device_selection: { device_id: id, service_id: null, path: null }, label });
    const thermostats = JSON.stringify([option('urn:a', 'Hall'), option('urn:b', 'Bath'), option('urn:c', 'Kitchen')]);
    const zonesSchedule = '{"zones":[{"name":"Bath","devices":["urn:b"],"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"00:00","to":"00:00","temperature":24}],"setback":19},{"name":"Rest","windows":[]}]}';

    const instanceWith = (scheduleText: string, setback: unknown, thermostatsValue = '[]'): SmartServiceInstanceModel => ({
        id: 'inst-1',
        name: 'Home',
        release_id: 'rel-1',
        parameters: [
            { id: 'thermostats', value: thermostatsValue, label: 'Thermostats' },
            { id: 'schedule', value: scheduleText, label: 'Schedule' },
            { id: 'setback', value: setback, label: 'Setback' },
        ],
    } as unknown as SmartServiceInstanceModel);

    beforeEach(async () => {
        init = new Subject<string>();
        instances = jasmine.createSpyObj<SmartServiceInstanceService>('SmartServiceInstanceService', ['getInstance']);
        dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
        devices = jasmine.createSpyObj<DeviceInstancesService>('DeviceInstancesService', ['getDeviceListByIds']);
        deviceTypes = jasmine.createSpyObj<DeviceTypeService>('DeviceTypeService', ['getDeviceTypeListByIds']);
        commands = jasmine.createSpyObj<DeviceCommandService>('DeviceCommandService', ['runCommands']);
        devices.getDeviceListByIds.and.returnValue(of([]));
        deviceTypes.getDeviceTypeListByIds.and.returnValue(of([]));
        commands.runCommands.and.returnValue(of([]));
        warmup = jasmine.createSpyObj<HeatingWarmupService>('HeatingWarmupService', ['config', 'newestRows']);
        warmup.config.and.returnValue(of(null));
        warmup.newestRows.and.returnValue(of([]));
        history = jasmine.createSpyObj<HeatingHistoryService>('HeatingHistoryService', ['stage', 'setPoints']);
        history.stage.and.returnValue(of({ kind: 'next' }));
        history.setPoints.and.returnValue(of(null));
        await TestBed.configureTestingModule({
            imports: [HeatingScheduleComponent],
            providers: [
                { provide: SmartServiceInstanceService, useValue: instances },
                { provide: HeatingScheduleService, useValue: jasmine.createSpyObj('HeatingScheduleService', ['openEditDialog']) },
                { provide: MatDialog, useValue: dialog },
                { provide: DeviceInstancesService, useValue: devices },
                { provide: DeviceTypeService, useValue: deviceTypes },
                { provide: DeviceCommandService, useValue: commands },
                { provide: HeatingWarmupService, useValue: warmup },
                { provide: HeatingHistoryService, useValue: history },
                { provide: DashboardService, useValue: { initWidgetObservable: init.asObservable() } },
            ],
        })
            .overrideComponent(HeatingScheduleComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } })
            .compileComponents();

        fixture = TestBed.createComponent(HeatingScheduleComponent);
        component = fixture.componentInstance;
    });

    it('asks to configure the widget and does not load without an instance', () => {
        component.widget = { id: 'w1', name: 'x', type: 'heating_schedule', properties: {} } as unknown as WidgetModel;
        fixture.detectChanges();
        init.next('reloadAll');
        fixture.detectChanges();

        expect(instances.getInstance).not.toHaveBeenCalled();
        expect(fixture.nativeElement.textContent).toContain('Please configure widget!');
    });

    it('loads the configured instance and shows the zone sentence and seven week rows', () => {
        instances.getInstance.and.returnValue(of(instanceWith(schedule, 17)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        expect(instances.getInstance).toHaveBeenCalledWith('inst-1');
        expect(fixture.nativeElement.querySelector('.current').textContent).toBe('–');
        expect(fixture.nativeElement.querySelector('.sentence').textContent).toBe('No room temperature, plan 21 °C');
        expect(fixture.nativeElement.querySelector('.line-next')).toBeNull();
        expect(fixture.nativeElement.querySelectorAll('.week .bar').length).toBe(7);
        expect(fixture.nativeElement.querySelector('.edit-schedule')).not.toBeNull();
    });

    it('shows one row per zone with its name, its own sentence and its own week behind a click', () => {
        instances.getInstance.and.returnValue(of(instanceWith(zonesSchedule, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        const zones: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.zone'));
        expect(zones.length).toBe(2);
        expect(zones[0].querySelector('.zone-name')!.textContent).toBe('Bath');
        expect(zones[0].querySelector('.sentence')!.textContent).toBe('No room temperature, plan 24 °C');
        expect(zones[1].querySelector('.zone-name')!.textContent).toBe('Rest');
        expect(zones[1].querySelector('.sentence')!.textContent).toBe('No room temperature, plan 17 °C');
        expect(zones[0].querySelector('.zone-row')!.getAttribute('aria-label')).toBe('Show details of Bath');
        expect(fixture.nativeElement.querySelectorAll('.week .bar').length).toBe(0);
        zones.forEach((zone) => (zone.querySelector('.zone-row') as HTMLElement).click());
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelectorAll('.week .bar').length).toBe(14);
        expect(zones[0].querySelector('.zone-row')!.getAttribute('aria-label')).toBe('Hide details of Bath');
    });

    it('keeps what the user opened or closed per zone over a reload', () => {
        instances.getInstance.and.returnValue(of(instanceWith(zonesSchedule, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        (fixture.nativeElement.querySelectorAll('.zone-row')[1] as HTMLElement).click();
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        const open = Array.from(fixture.nativeElement.querySelectorAll('.zone-row')).map((row) => (row as HTMLElement).getAttribute('aria-expanded'));
        expect(open).toEqual(['false', 'true']);
    });

    it('leaves a zone without a selected thermostat out and shows a legacy plan without a zone name', () => {
        const gone = '{"zones":[{"name":"Weg","devices":["urn:x"],"windows":[]},{"name":"Da","devices":["urn:a"],"windows":[]}]}';
        instances.getInstance.and.returnValue(of(instanceWith(gone, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();
        expect(Array.from(fixture.nativeElement.querySelectorAll('.zone-name')).map((element) => (element as HTMLElement).textContent)).toEqual(['Da']);

        instances.getInstance.and.returnValue(of(instanceWith(schedule, 17, thermostats)));
        init.next('w1');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelectorAll('.zone').length).toBe(1);
        expect(fixture.nativeElement.querySelector('.zone-name')).toBeNull();
    });

    it('shows a resolution error of the smart service and offers no editor', () => {
        const twice = '{"zones":[{"name":"X","devices":["urn:a"],"windows":[]},{"name":"Y","devices":["urn:a"],"windows":[]}]}';
        instances.getInstance.and.returnValue(of(instanceWith(twice, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('cannot be read');
        expect(fixture.nativeElement.textContent).toContain('Hall');
        expect(fixture.nativeElement.querySelector('.zone')).toBeNull();
        expect(fixture.nativeElement.querySelector('.edit-schedule')).toBeNull();
    });

    it('shows the raw text next to a resolution error', () => {
        const twice = '{"zones":[{"name":"X","devices":["urn:a"],"windows":[]},{"name":"Y","devices":["urn:a"],"windows":[]}]}';
        instances.getInstance.and.returnValue(of(instanceWith(twice, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.raw').textContent).toBe(twice);
    });

    it('hands the stored zones, the setback and the thermostats to the editor', () => {
        instances.getInstance.and.returnValue(of(instanceWith(zonesSchedule, 17, thermostats)));
        dialog.open.and.returnValue({ afterClosed: () => of(false) } as never);
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');

        component.editSchedule();

        const data = dialog.open.calls.mostRecent().args[1]!.data as { zones: { name: string; devices: string[] | null }[]; setback: number; thermostats: { label: string }[] };
        expect(data.zones.map((zone) => [zone.name, zone.devices])).toEqual([['Bath', ['urn:b']], ['Rest', null]]);
        expect(data.setback).toBe(17);
        expect(data.thermostats.map((thermostat) => thermostat.label)).toEqual(['Hall', 'Bath', 'Kitchen']);
    });

    it('shows a failed load as an error and offers no editor', () => {
        instances.getInstance.and.returnValue(throwError(() => new Error('boom')));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('reloadAll');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('The heating schedule could not be loaded.');
        expect(fixture.nativeElement.querySelector('.edit-schedule')).toBeNull();
    });

    it('shows a stored plan it cannot read with its raw text instead of overwriting it', () => {
        instances.getInstance.and.returnValue(of(instanceWith('not json', 17)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('reloadAll');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('cannot be read');
        expect(fixture.nativeElement.querySelector('.raw').textContent).toContain('not json');
        expect(fixture.nativeElement.querySelector('.edit-schedule')).toBeNull();
    });

    it('offers the editor only with the administrate permission', () => {
        const withRights = (administrate: boolean) => ({ ...instanceWith(schedule, 17), permissions_info: { shared: false, permissions: { administrate, execute: true, read: true, write: true } } } as SmartServiceInstanceModel);
        component.widget = configuredWidget;
        fixture.detectChanges();

        instances.getInstance.and.returnValue(of(withRights(true)));
        init.next('w1');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.edit-schedule')).not.toBeNull();

        instances.getInstance.and.returnValue(of(withRights(false)));
        init.next('w1');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.edit-schedule')).toBeNull();
    });

    it('drops the raw text of an unreadable plan when the next load fails', () => {
        component.widget = configuredWidget;
        fixture.detectChanges();
        instances.getInstance.and.returnValue(of(instanceWith('not json', 17)));
        init.next('w1');
        fixture.detectChanges();
        instances.getInstance.and.returnValue(throwError(() => new Error('boom')));
        init.next('w1');
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.raw')).toBeNull();
    });

    it('says why the editor is not offered for a window it cannot show', () => {
        instances.getInstance.and.returnValue(of(instanceWith('{"windows":[{"from":"24:00","to":"06:00","temperature":20}]}', 17)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('cannot show window 1');
        expect(fixture.nativeElement.querySelector('.edit-schedule')).toBeNull();
    });

    it('names the zone of a window the editor cannot show', () => {
        const stored = '{"zones":[{"name":"Bath","windows":[{"from":"24:00","to":"06:00","temperature":20}]}]}';
        instances.getInstance.and.returnValue(of(instanceWith(stored, 17, thermostats)));
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('cannot show window 1 of zone Bath');
    });

    it('reloads after the editor saved', () => {
        instances.getInstance.and.returnValue(of(instanceWith(schedule, 17)));
        dialog.open.and.returnValue({ afterClosed: () => of(true) } as never);
        component.widget = configuredWidget;
        fixture.detectChanges();
        init.next('w1');
        instances.getInstance.calls.reset();

        component.editSchedule();

        expect(dialog.open).toHaveBeenCalled();
        expect(instances.getInstance).toHaveBeenCalledWith('inst-1');
    });

    describe('details', () => {
        const type = (id: string, ...variables: unknown[]) => ({
            id,
            services: [{ id: 's-' + id, outputs: variables.map((content_variable) => ({ content_variable })) }],
        });
        const variable = (function_id: string, aspect_ids: string[]) => ({ function_id, aspect_ids, is_void: false, serialization_options: [] });
        const constant = (temperature: number) => '{"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"00:00","to":"00:00","temperature":' + temperature + '}]}';

        /** Hall has room, set point and battery; the commands are answered in this order. */
        function deviceValues(room: number, setPoint: number, battery: number, setPointColumn?: string): void {
            const setPointVariable = setPointColumn === undefined
                ? variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT])
                : { ...variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT]), name: setPointColumn, characteristic_id: CELSIUS_CHARACTERISTIC };
            devices.getDeviceListByIds.and.returnValue(of([{ id: 'urn:a', device_type_id: 'dt' }] as unknown as DeviceInstanceModel[]));
            deviceTypes.getDeviceTypeListByIds.and.returnValue(of([type('dt',
                variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT]), setPointVariable, variable(BATTERY_FUNCTION, ['urn:aspect:device'])) as unknown as DeviceTypeModel]));
            commands.runCommands.and.returnValue(of([room, setPoint, battery].map((message) => ({ status_code: 200, message }))));
        }

        function load(scheduleText: string, instanceOverrides: Partial<SmartServiceInstanceModel> = {}): void {
            instances.getInstance.and.returnValue(of({ ...instanceWith(scheduleText, 17, JSON.stringify([option('urn:a', 'Hall')])), ready: true, ...instanceOverrides } as SmartServiceInstanceModel));
            component.widget = configuredWidget;
            fixture.detectChanges();
            init.next('w1');
            fixture.detectChanges();
        }

        const infoIcon = () => fixture.nativeElement.querySelector('.info-icon') as (HTMLElement & { matTooltip?: string }) | null;
        const text = (selector: string) => fixture.nativeElement.querySelector(selector)?.textContent?.trim() ?? null;

        it('shows the instance status as error, starting or running', () => {
            load(constant(21), { error: 'The service failed' });
            expect(text('.status-error .status-text')).toBe('The service failed');
            expect(text('.status-error .status-icon')).toBe('error_outline');
            expect(fixture.nativeElement.querySelector('.status-error').title).toBe('The service failed');

            load(constant(21), { ready: false });
            expect(text('.status-starting .status-text')).toBe('Starting');
            expect(text('.status-starting .status-icon')).toBe('hourglass_empty');
            expect(fixture.nativeElement.querySelector('.status-error')).toBeNull();

            load(constant(21));
            expect(text('.status-running .status-text')).toBe('On');
            expect(text('.status-running .status-icon')).toBe('check_circle_outline');
        });

        it('shows the measured value big with the sentence beside it', () => {
            deviceValues(21.3, 24, 80);
            load(constant(24));

            expect(text('.current')).toBe('21.3 °C');
            expect(text('.sentence')).toBe('Target 24 °C');
            expect(fixture.nativeElement.querySelector('.line-battery')).toBeNull();
            expect(fixture.nativeElement.querySelector('.line-manual')).toBeNull();
        });

        it('says that the target is reached within half a degree', () => {
            deviceValues(23.5, 24, 80);
            load(constant(24));

            expect(text('.sentence')).toBe('Target 24 °C reached');
            expect(text('.state-icon')).toBe('check');
        });

        it('shows a dash instead of the planned target without a room value and no error for missing values', () => {
            devices.getDeviceListByIds.and.returnValue(of([{ id: 'urn:a', device_type_id: 'dt' }] as unknown as DeviceInstanceModel[]));
            deviceTypes.getDeviceTypeListByIds.and.returnValue(of([type('dt', variable(TEMPERATURE_FUNCTION, [TARGET_ASPECT])) as unknown as DeviceTypeModel]));
            commands.runCommands.and.returnValue(of([{ status_code: 200, message: 24 }]));
            load(constant(24));

            expect(text('.current')).toBe('–');
            expect(fixture.nativeElement.querySelector('.current').classList).toContain('muted');
            expect(text('.sentence')).toBe('No room temperature, plan 24 °C');
            expect(text('.state-icon')).toBe('warning_amber');
            expect(fixture.nativeElement.querySelector('.message.error')).toBeNull();
        });

        it('shows the widget as before when the device lookup or the batch fails', () => {
            devices.getDeviceListByIds.and.returnValue(throwError(() => new Error('lookup')));
            load(constant(24));
            expect(text('.sentence')).toBe('No room temperature, plan 24 °C');

            devices.getDeviceListByIds.and.returnValue(of([{ id: 'urn:a', device_type_id: 'dt' }] as unknown as DeviceInstanceModel[]));
            deviceTypes.getDeviceTypeListByIds.and.returnValue(of([type('dt', variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT])) as unknown as DeviceTypeModel]));
            commands.runCommands.and.returnValue(of([]));
            init.next('w1');
            fixture.detectChanges();
            expect(text('.sentence')).toBe('No room temperature, plan 24 °C');
        });

        it('reads the list form device-command answers with and says that the zone is heating', () => {
            devices.getDeviceListByIds.and.returnValue(of([{ id: 'urn:a', device_type_id: 'dt' }] as unknown as DeviceInstanceModel[]));
            deviceTypes.getDeviceTypeListByIds.and.returnValue(of([type('dt',
                variable(TEMPERATURE_FUNCTION, [AIR_ASPECT, READING_ASPECT]), variable(BINARY_STATE_FUNCTION, [HEATING_ASPECT])) as unknown as DeviceTypeModel]));
            commands.runCommands.and.returnValue(of([{ status_code: 200, message: [18.2] }, { status_code: 200, message: [true] }]));
            load(constant(21));

            expect(text('.current')).toBe('18.2 °C');
            expect(text('.sentence')).toBe('Heating to 21 °C');
            expect(text('.state-icon')).toBe('local_fire_department');
        });

        it('does not say heating when the thermostat is not heating', () => {
            devices.getDeviceListByIds.and.returnValue(of([{ id: 'urn:a', device_type_id: 'dt' }] as unknown as DeviceInstanceModel[]));
            deviceTypes.getDeviceTypeListByIds.and.returnValue(of([type('dt', variable(BINARY_STATE_FUNCTION, [HEATING_ASPECT])) as unknown as DeviceTypeModel]));
            commands.runCommands.and.returnValue(of([{ status_code: 200, message: [false] }]));
            load(constant(21));

            expect(fixture.nativeElement.querySelector('.state-heating')).toBeNull();
        });

        it('names a thermostat with a low battery', () => {
            deviceValues(21, 24, 12);
            load(constant(24));

            expect(text('.line-battery')).toContain('Hall battery 12 %');
            expect(text('.line-battery .line-icon')).toBe('battery_alert');
            expect(fixture.nativeElement.querySelector('.line-battery').classList).toContain('warn');
        });

        it('names a manual override without a next switch and sets the common set point as target', () => {
            deviceValues(21, 23, 80);
            load(constant(24));

            expect(text('.line-manual .line-text')).toBe('Set by hand');
            expect(text('.sentence')).toBe('Target 23 °C');
        });

        it('says that the plan is sent again within a minute when the instance enforces it', () => {
            history.stage.and.returnValue(of({ kind: 'enforce' }));
            deviceValues(21, 23, 80);
            load(constant(24));

            expect(text('.line-manual .line-text')).toBe('Set by hand, the plan sets it back within a minute');
            expect(history.setPoints).not.toHaveBeenCalled();
        });

        describe('with a minutes stage', () => {
            const NOW = '2026-11-10T13:00:00Z';

            beforeEach(() => {
                jasmine.clock().install();
                jasmine.clock().mockDate(new Date(NOW));
                history.stage.and.returnValue(of({ kind: 'minutes', minutes: 60 }));
            });
            afterEach(() => jasmine.clock().uninstall());

            it('asks for the history of the set point and names the end of the hold', () => {
                deviceValues(21, 23, 80, 'setpoint');
                history.setPoints.and.returnValue(of([[{ at: Date.parse('2026-11-10T12:35:00Z'), value: 23 }]]));
                load(constant(24));

                expect(history.setPoints).toHaveBeenCalledTimes(1);
                const [sources, minutes] = history.setPoints.calls.mostRecent().args;
                expect(sources.map((source) => [source.deviceId, source.columnName])).toEqual([['urn:a', 'setpoint']]);
                expect(minutes).toBe(75);
                expect(text('.line-manual .line-text')).toBe('Set by hand, back to plan at 14:35');
            });

            it('names the next switch as the latest when the history fails or has no start', () => {
                deviceValues(21, 23, 80, 'setpoint');
                history.setPoints.and.returnValue(of(null));
                load('{"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"00:00","to":"15:00","temperature":24}]}');

                expect(text('.line-manual .line-text')).toBe('Set by hand, back to plan by 15:00 at the latest');
            });

            it('asks nothing when no thermostat is set by hand or the set point has no column', () => {
                deviceValues(21, 24, 80, 'setpoint');
                load(constant(24));
                expect(history.setPoints).not.toHaveBeenCalled();

                deviceValues(21, 23, 80);
                init.next('w1');
                fixture.detectChanges();
                expect(history.setPoints).not.toHaveBeenCalled();
            });
        });

        it('shows the next switch only when nothing was set by hand', () => {
            load('{"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"06:00","to":"07:00","temperature":24}]}');

            expect(text('.line-next')).toContain('from');
            expect(fixture.nativeElement.querySelector('.line-manual')).toBeNull();
        });

        it('lists the details of an open zone and the strip of a closed one', () => {
            deviceValues(20.8, 23, 80);
            load(constant(24));

            const rows = Array.from(fixture.nativeElement.querySelectorAll('.detail-row')).map((row) => [(row as HTMLElement).querySelector('.detail-label')!.textContent, (row as HTMLElement).querySelector('.detail-value')!.textContent]);
            expect(rows).toEqual([['Plan now', '24 °C'], ['Hall', '20.8 °C, set to 23 °C']]);
            expect(fixture.nativeElement.querySelector('.bar-strip')).toBeNull();

            (fixture.nativeElement.querySelector('.zone-row') as HTMLElement).click();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('.detail-row')).toBeNull();
            expect(fixture.nativeElement.querySelectorAll('.bar-strip .now-marker').length).toBe(1);
            expect(fixture.nativeElement.querySelector('.bar-strip').textContent.trim()).toBe('');
        });

        it('opens the details of a single zone and closes them with several, and a click switches them', () => {
            load(constant(21));
            expect(fixture.nativeElement.querySelectorAll('.week .bar').length).toBe(7);
            expect(fixture.nativeElement.querySelector('.zone-row').getAttribute('aria-expanded')).toBe('true');
            expect(fixture.nativeElement.querySelector('.zone-row').getAttribute('aria-label')).toBe('Hide details');
            expect(fixture.nativeElement.querySelectorAll('.week .now-marker').length).toBe(1);
            expect(fixture.nativeElement.querySelectorAll('.bar-today .now-marker').length).toBe(1);

            (fixture.nativeElement.querySelector('.zone-row') as HTMLElement).click();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('.week')).toBeNull();
            expect(fixture.nativeElement.querySelector('.zone-row').getAttribute('aria-expanded')).toBe('false');
            expect(fixture.nativeElement.querySelector('.zone-row').getAttribute('aria-label')).toBe('Show details');
        });

        it('offers the edit action as an icon button in the header', () => {
            load(constant(21));

            const button = fixture.nativeElement.querySelector('.header-row .edit-schedule') as HTMLElement;
            expect(button.getAttribute('aria-label')).toBe('Edit plan');
            expect(button.getAttribute('matTooltip')).toBe('Edit plan');
            expect(text('.instance-name')).toBe('Home');
        });

        it('shows the legend of the colour scale', () => {
            load(constant(21));

            expect(text('.legend')).toContain('16 °C');
            expect(text('.legend')).toContain('22 °C');
        });

        describe('fitting the tile', () => {
            const CLIENT_HEIGHT = 300;
            let observers: Array<{ callback: () => void; disconnect: jasmine.Spy }>;
            let originalObserver: typeof ResizeObserver;

            beforeEach(() => {
                observers = [];
                originalObserver = window.ResizeObserver;
                window.ResizeObserver = class {
                    disconnect = jasmine.createSpy('disconnect');
                    constructor(callback: () => void) {
                        observers.push({ callback, disconnect: this.disconnect });
                    }
                    observe(): void { /* the test fires the callback itself */ }
                    unobserve(): void { /* unused */ }
                } as unknown as typeof ResizeObserver;
            });

            afterEach(() => {
                window.ResizeObserver = originalObserver;
            });

            /** The container is as tall as the tile (300) and its content as tall as the visible parts (week 200, rest 150). */
            function mockSizes(weekHeight: number): void {
                const container: HTMLElement = fixture.nativeElement.querySelector('mat-card-content');
                Object.defineProperty(container, 'clientHeight', { configurable: true, get: () => CLIENT_HEIGHT });
                Object.defineProperty(container, 'scrollHeight', { configurable: true, get: () => 150 + (fixture.nativeElement.querySelector('.week') ? weekHeight : 0) });
            }

            function loadWithSizes(weekHeight: number): void {
                instances.getInstance.and.returnValue(of({ ...instanceWith(constant(21), 17, JSON.stringify([option('urn:a', 'Hall')])), ready: true } as SmartServiceInstanceModel));
                component.widget = configuredWidget;
                fixture.detectChanges();
                mockSizes(weekHeight);
                init.next('w1');
                fixture.detectChanges();
                fixture.detectChanges();
            }

            it('collapses the week of a single zone when it does not fit', () => {
                loadWithSizes(200);

                expect(fixture.nativeElement.querySelector('.week')).toBeNull();
                expect(fixture.nativeElement.querySelector('.zone-row').getAttribute('aria-expanded')).toBe('false');
            });

            it('keeps the week when it fits', () => {
                loadWithSizes(100);

                expect(fixture.nativeElement.querySelectorAll('.week .bar').length).toBe(7);
            });

            it('lets a toggle of the user win over the automatic collapse, also on resize', () => {
                loadWithSizes(100);
                (fixture.nativeElement.querySelector('.zone-row') as HTMLElement).click();
                fixture.detectChanges();
                (fixture.nativeElement.querySelector('.zone-row') as HTMLElement).click();
                fixture.detectChanges();
                expect(fixture.nativeElement.querySelector('.week')).not.toBeNull();

                mockSizes(400);
                observers.forEach((observer) => observer.callback());
                fixture.detectChanges();

                expect(fixture.nativeElement.querySelector('.week')).not.toBeNull();
            });

            it('collapses on resize of the container and stops observing on destroy', () => {
                loadWithSizes(100);
                expect(fixture.nativeElement.querySelector('.week')).not.toBeNull();

                mockSizes(400);
                observers.forEach((observer) => observer.callback());
                fixture.detectChanges();
                expect(fixture.nativeElement.querySelector('.week')).toBeNull();

                fixture.destroy();
                expect(observers.length).toBe(1);
                expect(observers[0].disconnect).toHaveBeenCalled();
            });
        });

        describe('warm-up', () => {
            const config: WarmupConfig = { exportId: 'exp-1', mode: 'plan' };
            const WARMUP_NOW = Date.UTC(2026, 10, 10, 3, 0);

            const row = (values: Partial<Record<typeof WARMUP_COLUMNS[number], unknown>>): ZoneWarmup =>
                parseWarmupRow(['2026-11-10T02:30:00Z', ...WARMUP_COLUMNS.map((name) => values[name] ?? null)]);

            const modelRow = row({
                warmup_minutes: 35, next_start: '2026-11-10T05:00:00Z', next_target: 21, next_lead_minutes: 35,
                windows: JSON.stringify([{ start: '2026-11-10T05:00:00Z', target: 21, outdoor: 3, lead_minutes: 35 }]),
                measure_station: '{"id":"4","name":"Leipzig","distance_km":12.3}', forecast_station: null, a: 1.5, b: 0.1, episodes: 5,
            });

            beforeEach(() => {
                jasmine.clock().install();
                jasmine.clock().mockDate(new Date(WARMUP_NOW));
            });

            afterEach(() => jasmine.clock().uninstall());

            it('shows the warm-up lines, the hatch and the stations when the instance has a warm-up export', () => {
                warmup.config.and.returnValue(of(config));
                warmup.newestRows.and.returnValue(of([modelRow]));
                load(constant(21));

                expect(warmup.newestRows).toHaveBeenCalledWith('exp-1', [0]);
                expect(text('.line-warming .line-text')).toBe('Warming up to 21 °C, about 35 min left');
                expect(text('.line-window .line-text')).toBe('Heats from 05:25 for 21 °C at 06:00');
                expect(fixture.nativeElement.querySelector('.learning')).toBeNull();
                expect(fixture.nativeElement.querySelectorAll('.bar-today .hatch').length).toBe(1);
                expect(fixture.nativeElement.querySelectorAll('.week .hatch').length).toBe(1);
                expect(fixture.nativeElement.querySelector('.stations')).toBeNull();
                expect(infoIcon()?.matTooltip).toBe('Outdoor: Leipzig (12.3 km)');
                expect(infoIcon()?.getAttribute('aria-label')).toBe('Warm-up and weather station details');
            });

            it('lists the learning state per zone and the stations in the tooltip of the info icon', () => {
                const learning = row({ episodes: 2, measure_station: '{"id":"10471","name":null,"distance_km":5}' });
                warmup.config.and.returnValue(of(config));
                warmup.newestRows.and.returnValue(of([learning, null]));
                instances.getInstance.and.returnValue(of({ ...instanceWith(zonesSchedule, 17, thermostats), ready: true } as SmartServiceInstanceModel));
                component.widget = configuredWidget;
                fixture.detectChanges();
                init.next('w1');
                fixture.detectChanges();

                expect(infoIcon()?.matTooltip).toBe('Bath: learning the warm-up time (2 of 3 warm-ups seen)\nRest: learning the warm-up time\nOutdoor: station 10471 (5 km)');
                expect(fixture.nativeElement.querySelector('.learning')).toBeNull();
            });

            it('reads the row of the plan position when an earlier zone has no thermostat left', () => {
                const gone = '{"name":"Gone","devices":["urn:x"],"windows":[]}';
                const bath = '{"name":"Bath","devices":["urn:a"],"windows":[{"weekdays":[0,1,2,3,4,5,6],"from":"00:00","to":"00:00","temperature":21}]}';
                warmup.config.and.returnValue(of(config));
                warmup.newestRows.and.returnValue(of([modelRow]));
                load('{"zones":[' + gone + ',' + bath + ']}');

                expect(warmup.newestRows).toHaveBeenCalledWith('exp-1', [1]);
                expect(fixture.nativeElement.querySelectorAll('.zone').length).toBe(1);
                expect(text('.line-warming .line-text')).toBe('Warming up to 21 °C, about 35 min left');
            });

            it('shows the learning line for a zone without a row and keeps the rest as it was', () => {
                warmup.config.and.returnValue(of(config));
                warmup.newestRows.and.returnValue(of([null]));
                load(constant(21));

                expect(fixture.nativeElement.querySelector('.learning')).toBeNull();
                expect(infoIcon()?.matTooltip).toBe('Learning the warm-up time');
                expect(fixture.nativeElement.querySelector('.line-warming')).toBeNull();
                expect(fixture.nativeElement.querySelector('.hatch')).toBeNull();
            });

            it('shows nothing of it for an instance without a warm-up export', () => {
                load(constant(21));

                expect(warmup.newestRows).not.toHaveBeenCalled();
                for (const selector of ['.line-warming', '.line-window', '.learning', '.hatch', '.stations', '.info-icon']) {
                    expect(fixture.nativeElement.querySelector(selector)).withContext(selector).toBeNull();
                }
            });
        });
    });
});
