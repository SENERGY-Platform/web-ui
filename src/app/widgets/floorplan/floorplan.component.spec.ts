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

import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick, waitForAsync } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { of } from 'rxjs';
import { DeviceGroupCriteriaModel } from '../../modules/devices/device-groups/shared/device-groups.model';
import { DeviceTypeFunctionModel } from '../../modules/metadata/device-types-overview/shared/device-type.model';
import { DeviceCommandModel, DeviceCommandService } from '../../core/services/device-command.service';
import { WidgetModel } from '../../modules/dashboard/shared/dashboard-widget.model';
import { DashboardService } from '../../modules/dashboard/shared/dashboard.service';
import { DeviceGroupsService } from '../../modules/devices/device-groups/shared/device-groups.service';
import { DeviceInstancesService } from '../../modules/devices/device-instances/shared/device-instances.service';
import { DeviceClassesService } from '../../modules/metadata/device-classes/shared/device-classes.service';
import { ConceptsService } from '../../modules/metadata/concepts/shared/concepts.service';
import { ExportDataService } from '../shared/export-data.service';
import { ConnectionHistoryDialogComponent } from '../shared/connection-history-dialog/connection-history-dialog.component';
import { FloorplanValueHistoryDialogComponent } from './floorplan-value-history-dialog/floorplan-value-history-dialog.component';
import { FloorplanComponent } from './floorplan.component';
import { provideAppCharts } from '../../core/charts/provide-app-charts';
import {
    characteristicTypeFloat,
    DeviceGroupWithValueModel,
    FloorplanControlInput,
    FloorplanWidgetCapabilityModel,
    fpCriteriaConnectionStatus,
} from './shared/floorplan.model';

const placement = (overwrite: Partial<FloorplanWidgetCapabilityModel>): FloorplanWidgetCapabilityModel => ({
    alias: 'alias',
    deviceGroupId: 'deviceGroupId',
    criteria: { function_id: 'function', aspect_id: '', device_class_id: '', interaction: '' },
    position: { x: 0.5, y: 0.5 },
    coloring: [{ value: 0, icon: 'lightbulb', color: '#ff0000', showValue: false, showValueWhenZoomed: false }],
    valueLow: null,
    valueHigh: null,
    colorLow: null,
    colorHigh: null,
    ...overwrite,
});

/** the dot size normally depends on the rendered widget size, which is 0 in tests */
const DOT_SIZE = 40;

describe('FloorplanComponent', () => {
    let component: FloorplanComponent;
    let fixture: ComponentFixture<FloorplanComponent>;
    const dialogSpy: Spy<MatDialog> = createSpyFromClass<MatDialog>(MatDialog);
    const commandSpy: Spy<DeviceCommandService> = createSpyFromClass<DeviceCommandService>(DeviceCommandService);
    const deviceGroupsSpy: Spy<DeviceGroupsService> = createSpyFromClass<DeviceGroupsService>(DeviceGroupsService);
    const conceptsSpy: Spy<ConceptsService> = createSpyFromClass<ConceptsService>(ConceptsService);

    beforeEach(waitForAsync(() => {
        TestBed.configureTestingModule({
            imports: [FloorplanComponent],
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                provideAppCharts(),
                { provide: MatDialog, useValue: dialogSpy },
                { provide: DashboardService, useValue: createSpyFromClass<DashboardService>(DashboardService) },
                { provide: DeviceCommandService, useValue: commandSpy },
                { provide: DeviceGroupsService, useValue: deviceGroupsSpy },
                { provide: ConceptsService, useValue: conceptsSpy },
                { provide: DeviceClassesService, useValue: createSpyFromClass<DeviceClassesService>(DeviceClassesService) },
                { provide: DeviceInstancesService, useValue: createSpyFromClass<DeviceInstancesService>(DeviceInstancesService) },
                { provide: ExportDataService, useValue: createSpyFromClass<ExportDataService>(ExportDataService) },
            ],
        }).compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(FloorplanComponent);
        component = fixture.componentInstance;
        // no detectChanges(): ngOnInit would load the widget data, these tests drive draw() directly
        spyOnProperty(FloorplanComponent.prototype, 'dotSize', 'get').and.returnValue(DOT_SIZE);
    });

    /** prepares the component as if the image was loaded and draws the given placements */
    const drawPlacements = (placements: FloorplanWidgetCapabilityModel[], showUnplacedTable = false) => {
        fixture.componentRef.setInput('widget', {
            id: 'widgetId',
            name: 'widget',
            type: 'floorplan',
            properties: { floorplan: { image: null, dotSize: 10, placements, showUnplacedTable } },
        } as WidgetModel);
        component.img = { naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement;
        component.drawShift = { centerShiftX: 0, centerShiftY: 0, ratio: 1 };
        component.draw();
    };

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    describe('a zone on the map', () => {
        it('is drawn where the image is, not shifted by the chart area', () => {
            drawPlacements([placement({ zone: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.5 }] })]);
            const ctx = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
            const moveTo = spyOn(ctx, 'moveTo').and.callThrough();
            const lineTo = spyOn(ctx, 'lineTo').and.callThrough();
            const chart = {
                ctx,
                data: component.chartjs.data,
                chartArea: { left: 30, top: 20, right: 130, bottom: 120, width: 100, height: 100 },
                isDatasetVisible: () => true,
                getDatasetMeta: () => ({ data: [{ x: 0, y: 0 }] }),
            };

            const plugin = component.chartjs.plugins.find(p => p.id === 'floorplanMarkers') as any;
            plugin.afterDatasetsDraw(chart);

            // the image is drawn at canvas pixels, the corners are fractions of it plus the chart area's offset
            expect(moveTo).toHaveBeenCalledWith(40, 30);
            expect(lineTo).toHaveBeenCalledWith(80, 30);
            expect(lineTo).toHaveBeenCalledWith(80, 70);
        });
    });

    describe('a moment of the replay', () => {
        const measured = (message: unknown) => placement({
            criteria: { function_id: 'function', aspect_id: '', device_class_id: '', interaction: '', value: { status_code: 200, message } },
            coloring: [{ value: 100, icon: 'thermostat', color: '#ff0000', showValue: true, showValueWhenZoomed: true }],
        });

        it('is drawn with the value of that moment instead of the current one', () => {
            const p = measured(21);
            drawPlacements([p]);
            expect(component.chartjs.data?.datasets[0].label).toBe('21');

            component.frames.set([{ time: new Date(), values: [18.5] }]);
            component.frameIndex.set(0);
            component.draw();

            expect(component.chartjs.data?.datasets[0].label).toBe('18.5');
            // the widget's own model keeps the present, which is what makes leaving the replay a redraw
            expect(p.criteria.value?.message).toBe(21);
        });

        it('shows no value for a placement the replay knows nothing about', () => {
            drawPlacements([measured(21)]);

            component.frames.set([{ time: new Date(), values: [undefined] }]);
            component.frameIndex.set(0);
            component.draw();

            expect(component.chartjs.data?.datasets[0].label).toBe('');
        });

        it('offers no controls, since nothing can be switched in the past', () => {
            drawPlacements([measured(true)]);
            component.controls.set([[{ label: 'On', input: FloorplanControlInput.Action } as any]]);
            expect(component.compactControls(0).length).toBe(1);

            component.frames.set([{ time: new Date(), values: [false] }]);
            component.frameIndex.set(0);

            expect(component.compactControls(0)).toEqual([]);
            expect(component.needsControlDialog(0)).toBeFalse();
        });
    });

    describe('placements without a position', () => {
        it('are not drawn on the map', () => {
            drawPlacements([placement({ alias: 'placed' }), placement({ alias: 'unplaced', position: { x: null, y: null } })]);

            const datasets = component.chartjs.data?.datasets || [];
            expect(datasets[0].data.length).toBe(1);
            expect(datasets[1].data.length).toBe(0);
        });

        it('keep their dataset, so the indices stay aligned with the placements', () => {
            // the tooltip and the actions look up placements by dataset index
            drawPlacements([
                placement({ alias: 'unplaced', position: { x: null, y: null } }),
                placement({ alias: 'placed' }),
            ]);

            expect(component.chartjs.data?.datasets.length).toBe(2);
            expect(component.chartjs.icons.length).toBe(2);
        });

        it('are listed in the table when the option is enabled', () => {
            drawPlacements(
                [placement({ alias: 'placed' }), placement({ alias: 'unplaced', position: { x: null, y: null } })],
                true,
            );

            expect(component.unplacedRows().length).toBe(1);
            expect(component.unplacedRows()[0].alias).toBe('unplaced');
            expect(component.unplacedRows()[0].index).toBe(1);
            expect(component.unplacedRows()[0].icon).toBe('lightbulb');
            expect(component.unplacedRows()[0].color).toBe('#ff0000');
        });

        it('are not listed when the option is disabled', () => {
            drawPlacements([placement({ alias: 'unplaced', position: { x: null, y: null } })], false);

            expect(component.unplacedRows()).toEqual([]);
        });

        it('show their value including the unit', () => {
            component.functionIdToUnit.set('function', '°C');
            drawPlacements(
                [
                    placement({
                        alias: 'unplaced',
                        position: { x: null, y: null },
                        criteria: {
                            function_id: 'function',
                            aspect_id: '',
                            device_class_id: '',
                            interaction: '',
                            value: { status_code: 200, message: 21 },
                        },
                    }),
                ],
                true,
            );

            expect(component.unplacedRows()[0].value).toBe('21 °C');
        });

        it('show no value while the criteria has none', () => {
            drawPlacements([placement({ alias: 'unplaced', position: { x: null, y: null } })], true);

            expect(component.unplacedRows()[0].value).toBe('');
        });
    });

    describe('the tooltip', () => {
        it('closes a little after the pointer left both the chart and the tooltip', fakeAsync(() => {
            component.chartjs.tooltipDisplay = 'initial';
            component.scheduleTooltipClose();
            expect(component.chartjs.tooltipDisplay).toBe('initial');

            tick(500);
            expect(component.chartjs.tooltipDisplay).toBe('none');
        }));

        it('stays while the pointer travels onto it, which is what the delay is for', fakeAsync(() => {
            component.chartjs.tooltipDisplay = 'initial';
            component.scheduleTooltipClose();
            component.cancelTooltipClose();

            tick(500);
            expect(component.chartjs.tooltipDisplay).toBe('initial');
        }));

        const move = (onMarker: boolean) => (component.chartjs.options as any).onHover({}, onMarker ? [{ datasetIndex: 0 }] : [], { canvas: null });

        it('closes while the pointer keeps moving over the map beside the marker', fakeAsync(() => {
            component.chartjs.tooltipDisplay = 'initial';
            for (let i = 0; i < 10; i++) {
                move(false);
                tick(50);
            }

            expect(component.chartjs.tooltipDisplay).toBe('none');
        }));

        it('stays while the pointer moves on the marker', fakeAsync(() => {
            component.chartjs.tooltipDisplay = 'initial';
            move(false);
            tick(50);
            move(true);

            tick(500);
            expect(component.chartjs.tooltipDisplay).toBe('initial');
        }));

        it('drops a pending close when it is closed by hand', fakeAsync(() => {
            component.chartjs.tooltipDisplay = 'initial';
            component.scheduleTooltipClose();
            component.closeChartjsTooltip();
            component.chartjs.tooltipDisplay = 'initial';

            tick(500);
            expect(component.chartjs.tooltipDisplay).toBe('initial');
        }));
    });

    describe('the point behind a marker', () => {
        it('is drawn by nothing, the marker comes from the floorplanMarkers plugin', () => {
            drawPlacements([placement({ alias: 'Kitchen', showAlias: true })]);

            const dataset = component.chartjs.data?.datasets[0] as any;
            expect(dataset.pointBackgroundColor).toBe('transparent');
            expect(dataset.pointBorderColor).toBe('transparent');
        });

        it('keeps its radius, which is the hit area the tooltip and the drill open from', () => {
            drawPlacements([placement({})]);

            expect(component.chartjs.options?.elements?.point?.radius).toBe(DOT_SIZE);
            expect(component.chartjs.options?.elements?.point?.hoverRadius).toBe(DOT_SIZE);
        });

        it('keeps the marker colour on the dataset, which the legend and the plugin read', () => {
            drawPlacements([placement({ coloring: [{ value: 100, color: '#ff0000', icon: 'thermostat', showValue: true, showValueWhenZoomed: true }] })]);

            expect(component.chartjs.data?.datasets[0].backgroundColor).toBe('#ff0000');
            expect(component.markerColor(0)).toBe('#ff0000');
        });
    });

    describe('actions', () => {
        const connectionStatus = placement({
            alias: 'unplaced',
            position: { x: null, y: null },
            criteria: { function_id: fpCriteriaConnectionStatus, aspect_id: '', device_class_id: '', interaction: '' },
        });

        beforeEach(() => {
            dialogSpy.open.calls.reset();
            component.deviceGroups = [{ id: 'deviceGroupId', criteria: [] } as unknown as DeviceGroupWithValueModel];
        });

        it('are offered for a controllable placement', () => {
            drawPlacements([connectionStatus], true);

            expect(component.hasAction(0)).toBeTrue();
        });

        it('are not offered without a device group, which has neither controls nor a history', () => {
            drawPlacements([placement({ alias: 'unplaced', position: { x: null, y: null }, deviceGroupId: null })], true);

            expect(component.hasAction(0)).toBeFalse();
        });

        it('are performed for the placement behind the table row', () => {
            drawPlacements([connectionStatus], true);

            component.performRowAction(component.unplacedRows()[0].index);

            expect(dialogSpy.open).toHaveBeenCalled();
        });

        it('show the history of the value rather than the connection alone', () => {
            drawPlacements([placement({ alias: 'Kitchen', tooltipCriteria: [connectionStatus.criteria] })]);

            component.performRowAction(0);

            const [dialog, config] = dialogSpy.open.calls.mostRecent().args as any[];
            expect(dialog).toBe(FloorplanValueHistoryDialogComponent);
            expect(config.data.alias).toBe('Kitchen');
            expect(config.data.target.deviceGroupId).toBe('deviceGroupId');
            expect(config.data.target.criteria.function_id).toBe('function');
        });

        it('show the connection of a placement that displays nothing else', () => {
            drawPlacements([connectionStatus], true);

            component.performRowAction(0);

            expect(dialogSpy.open.calls.mostRecent().args[0]).toBe(ConnectionHistoryDialogComponent as any);
        });

        it('do nothing for a placement without an action', () => {
            drawPlacements([placement({ alias: 'unplaced', position: { x: null, y: null }, deviceGroupId: null })], true);

            component.performRowAction(0);

            expect(dialogSpy.open).not.toHaveBeenCalled();
        });
    });

    describe('tooltip', () => {
        const external = (context: any) => {
            const handler = component.chartjs.options?.plugins?.tooltip?.external as unknown as (c: any) => void;
            handler(context);
        };

        const hovering = (datasetIndex: number) => ({
            chart: { canvas: { offsetTop: 0, offsetLeft: 0, offsetHeight: 300 }, width: 300 },
            tooltip: { dataPoints: [{ datasetIndex }], title: [], caretX: 50, caretY: 50, labelColors: [{}], opacity: 1 },
        });

        /** chart.js reports an empty tooltip once the pointer is no longer on a dot */
        const cleared = () => ({
            chart: { canvas: { offsetTop: 0, offsetLeft: 0, offsetHeight: 300 }, width: 300 },
            tooltip: { dataPoints: [], title: [], caretX: 0, caretY: 0, labelColors: [], opacity: 0 },
        });

        beforeEach(() => drawPlacements([placement({ alias: 'Kitchen' })]));

        it('names the hovered placement', () => {
            external(hovering(0));

            expect(component.chartjs.tooltipContext?.tooltip.title).toEqual(['Kitchen']);
        });

        it('keeps the tooltip once the pointer moves onto it, instead of flickering', () => {
            // taking over the cleared tooltip would empty it, give the pointer back to the dot below and
            // show it again, over and over
            external(hovering(0));
            const shown = component.chartjs.tooltipContext;

            external(cleared());

            expect(component.chartjs.tooltipContext).toBe(shown);
            expect(component.chartjs.tooltipContext?.tooltip.title).toEqual(['Kitchen']);
            expect(component.chartjs.tooltipDisplay).toBe('initial');
        });

        it('is hidden when the pointer leaves the widget', () => {
            external(hovering(0));

            component.forbidChartjsTooltip();

            expect(component.chartjs.tooltipDisplay).toBe('none');
        });
    });

    describe('function info', () => {
        const getTemperature = 'urn:infai:ses:measuring-function:get-temperature';
        const setTemperature = 'urn:infai:ses:controlling-function:set-temperature';

        const withPlacements = (placements: FloorplanWidgetCapabilityModel[]) => {
            fixture.componentRef.setInput('widget', {
                id: 'widgetId', name: 'widget', type: 'floorplan',
                properties: { floorplan: { image: null, dotSize: 10, placements } },
            } as WidgetModel);
            component.deviceGroups = [];
        };

        beforeEach(() => {
            component.functionIdToUnit.clear();
            component.functionIdToCharacteristic.clear();
            deviceGroupsSpy.getFunctionListByIds.calls.reset();
            deviceGroupsSpy.getFunctionListByIds.and.returnValue(of([
                { id: getTemperature, name: 'Get Temperature', display_name: '', description: '', rdf_type: '', concept_id: 'temperature' },
            ]));
            conceptsSpy.getConceptsWithCharacteristics.and.returnValue(of({
                result: [{
                    id: 'temperature', name: 'Temperature', base_characteristic_id: 'celsius', characteristics: [
                        { id: 'celsius', name: 'Celsius', display_unit: '°C', type: characteristicTypeFloat, min_value: 5, max_value: 30 },
                    ],
                }],
                total: 1,
            }));
        });

        it('does not ask the repository for the connection status, which is no real function', () => {
            // a rejected query would leave every function unresolved and show raw ids everywhere
            withPlacements([placement({
                criteria: { function_id: fpCriteriaConnectionStatus, aspect_id: '', device_class_id: '', interaction: '' },
                tooltipCriteria: [{ function_id: getTemperature, aspect_id: '', device_class_id: '', interaction: '' }],
            })]);

            component.loadMissingFunctionInfo().subscribe();

            expect(deviceGroupsSpy.getFunctionListByIds.calls.first().args[0]).toEqual([getTemperature]);
        });

        it('asks for the controlling criteria selected for a placement', () => {
            withPlacements([placement({
                tooltipCriteria: [{ function_id: setTemperature, aspect_id: '', device_class_id: '', interaction: '' }],
            })]);

            component.loadMissingFunctionInfo().subscribe();

            expect(deviceGroupsSpy.getFunctionListByIds.calls.first().args[0]).toContain(setTemperature);
        });

        it('asks for every function only once', () => {
            withPlacements([placement({
                criteria: { function_id: getTemperature, aspect_id: '', device_class_id: '', interaction: '' },
                tooltipCriteria: [{ function_id: getTemperature, aspect_id: 'air', device_class_id: '', interaction: '' }],
            })]);

            component.loadMissingFunctionInfo().subscribe();

            expect(deviceGroupsSpy.getFunctionListByIds.calls.first().args[0]).toEqual([getTemperature]);
        });

        it('does not ask again for a function the repository does not know', () => {
            withPlacements([placement({
                criteria: { function_id: setTemperature, aspect_id: '', device_class_id: '', interaction: '' },
            })]);

            component.loadMissingFunctionInfo().subscribe();
            component.loadMissingFunctionInfo().subscribe();

            expect(deviceGroupsSpy.getFunctionListByIds.calls.count()).toBe(1);
        });

        it('caches the base characteristic of the concept, which describes the input', () => {
            withPlacements([placement({
                criteria: { function_id: getTemperature, aspect_id: '', device_class_id: '', interaction: '' },
            })]);

            component.loadMissingFunctionInfo().subscribe();

            expect(component.functionIdToCharacteristic.get(getTemperature)?.max_value).toBe(30);
            expect(component.functionIdToUnit.get(getTemperature)).toBe('°C');
        });
    });

    describe('describeCriteria', () => {
        const named = (id: string, name: string, displayName: string): DeviceTypeFunctionModel =>
            ({ id, name, display_name: displayName, description: '', rdf_type: '', concept_id: '' });

        const forFunction = (functionId: string): DeviceGroupCriteriaModel =>
            ({ function_id: functionId, aspect_id: '', device_class_id: '', interaction: '' });

        it('prefers the display name of the function', () => {
            component.functions = [named('f', 'setTemperature', 'Set Temperature')];

            expect(component.describeCriteria(forFunction('f'))).toBe('Set Temperature');
        });

        it('falls back to the name when the function has no display name', () => {
            // controlling functions are not guaranteed to carry a display name
            component.functions = [named('f', 'setTemperature', '')];

            expect(component.describeCriteria(forFunction('f'))).toBe('setTemperature');
        });

        it('shows the id only when the function is unknown', () => {
            component.functions = [];

            expect(component.describeCriteria(forFunction('f'))).toBe('f');
        });
    });

    describe('controls', () => {
        const setOn = 'urn:infai:ses:controlling-function:set-on';
        const setOff = 'urn:infai:ses:controlling-function:set-off';
        const setTargetTemperature = 'urn:infai:ses:controlling-function:set-target-temperature';
        const getOnOff = 'urn:infai:ses:measuring-function:get-on-off';
        const getTargetTemperature = 'urn:infai:ses:measuring-function:get-target-temperature';

        const criteria = (functionId: string): DeviceGroupCriteriaModel =>
            ({ function_id: functionId, aspect_id: '', device_class_id: '', interaction: '' });

        const fn = (id: string, conceptId: string): DeviceTypeFunctionModel =>
            ({ id, name: id, display_name: id, description: '', rdf_type: '', concept_id: conceptId });

        /** the values a refresh read land on the criteria of the device group */
        const groupReads = (values: { functionId: string; value: any }[]) =>
            component.deviceGroups[0].criteria?.forEach(c => {
                const read = values.find(v => v.functionId === c.function_id);
                if (read !== undefined) {
                    c.value = { status_code: 200, message: read.value };
                }
            });

        beforeEach(() => {
            dialogSpy.open.calls.reset();
            commandSpy.runCommands.calls.reset();
            // one answer per command, as the backend gives
            commandSpy.runCommands.and.callFake(commands => of(commands.map(() => ({ status_code: 200, message: false }))));
            component.deviceGroups = [{
                id: 'deviceGroupId',
                device_ids: [],
                criteria: [criteria(getOnOff), criteria(getTargetTemperature), criteria(setOn), criteria(setOff), criteria(setTargetTemperature)],
            } as unknown as DeviceGroupWithValueModel];
            component.functions = [
                fn(getOnOff, ''),
                fn(setOn, ''),
                fn(setOff, ''),
                fn(getTargetTemperature, 'temperature'),
                fn(setTargetTemperature, 'temperature'),
            ];
            // the real ids come from the environment, which only holds placeholders outside a deployment
            component.voidTogglePairs = [{ state: getOnOff, on: setOn, off: setOff }];
            component.functionIdToCharacteristic.set(setOn, undefined);
            component.functionIdToCharacteristic.set(setOff, undefined);
            component.functionIdToCharacteristic.set(setTargetTemperature, {
                name: 'Celsius', display_unit: '°C', type: characteristicTypeFloat, min_value: 5, max_value: 30,
            });
            // keeps refresh() from reloading the function info
            [getOnOff, setOn, setOff, getTargetTemperature, setTargetTemperature, 'function']
                .forEach(id => component.functionIdToUnit.set(id, ''));
        });

        it('offers a slider for a clamped controlling criteria selected for the placement', () => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setTargetTemperature)] })]);

            expect(component.controls()[0].length).toBe(1);
            expect(component.controls()[0][0].input).toBe(FloorplanControlInput.Slider);
            expect(component.controls()[0][0].characteristic?.max_value).toBe(30);
        });

        it('offers a plain button for a controlling criteria without an input', () => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn)] })]);

            expect(component.controls()[0][0].input).toBe(FloorplanControlInput.Action);
        });

        it('merges a selected set on and set off into a single switch', () => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn), criteria(setOff)] })]);

            expect(component.controls()[0].length).toBe(1);
            expect(component.controls()[0][0].input).toBe(FloorplanControlInput.Toggle);
            expect(component.controls()[0][0].offCriteria?.function_id).toBe(setOff);
        });

        it('takes the state of the switch from the on off function of the group', () => {
            groupReads([{ functionId: getOnOff, value: [true, true] }]);

            drawPlacements([placement({ tooltipCriteria: [criteria(setOn), criteria(setOff)] })]);

            expect(component.controls()[0][0].state).toBeTrue();
        });

        it('takes the state of a slider from the measuring function of the same concept', () => {
            // a curtain set to 22% shows 22% on its control, without that function being configured
            groupReads([{ functionId: getTargetTemperature, value: 21.5 }]);

            drawPlacements([placement({ tooltipCriteria: [criteria(setTargetTemperature)] })]);

            expect(component.controls()[0][0].state).toBe(21.5);
        });

        it('has no state while the value could not be read', () => {
            component.deviceGroups[0].criteria?.forEach(c => {
                if (c.function_id === getTargetTemperature) {
                    c.value = { status_code: 500 };
                }
            });

            drawPlacements([placement({ tooltipCriteria: [criteria(setTargetTemperature)] })]);

            expect(component.controls()[0][0].state).toBeUndefined();
        });

        it('takes the state of a control from the measurement it is reached through', () => {
            // the value in the tooltip and the value on the control have to be the same number
            drawPlacements([placement({
                criteria: { ...criteria(getTargetTemperature), value: { status_code: 200, message: [100] } },
            })]);

            const control = component.controls()[0][0];
            expect(control.criteria.function_id).toBe(setTargetTemperature);
            expect(control.via?.function_id).toBe(getTargetTemperature);
            expect(control.state).toBe(100);
        });

        it('operates the control of a displayed measurement through its value, not through a row of its own', () => {
            drawPlacements([placement({
                criteria: { ...criteria(getTargetTemperature), value: { status_code: 200, message: [100] } },
            })], true);

            expect(component.standaloneControls(0)).toEqual([]);
            expect(component.compactControls(0)).toEqual([]);
            expect(component.linkedControl(0, criteria(getTargetTemperature))?.criteria.function_id).toBe(setTargetTemperature);
        });

        it('does not offer a control twice when it is also selected on its own', () => {
            drawPlacements([placement({
                criteria: { ...criteria(getTargetTemperature), value: { status_code: 200, message: [100] } },
                tooltipCriteria: [criteria(setTargetTemperature)],
            })]);

            expect(component.controls()[0].length).toBe(1);
        });

        it('turns an on off measurement into a toggle reached through its value', () => {
            drawPlacements([placement({
                criteria: { ...criteria(getOnOff), value: { status_code: 200, message: [true] } },
            })]);

            const control = component.controls()[0][0];
            expect(control.input).toBe(FloorplanControlInput.Toggle);
            expect(control.offCriteria?.function_id).toBe(setOff);
            expect(control.state).toBeTrue();
            expect(control.via?.function_id).toBe(getOnOff);
        });

        it('flips the toggle a measurement is linked to when its value is clicked', fakeAsync(() => {
            drawPlacements([placement({
                criteria: { ...criteria(getOnOff), value: { status_code: 200, message: [true] } },
            })], true);

            component.clickValue(0, criteria(getOnOff));
            tick(750);

            expect(commandSpy.runCommands.calls.first().args[0][0].function_id).toBe(setOff);
        }));

        it('asks for the value in the dialog when a linked control takes one', () => {
            drawPlacements([placement({
                criteria: { ...criteria(getTargetTemperature), value: { status_code: 200, message: [100] } },
            })], true);

            component.clickValue(0, criteria(getTargetTemperature));

            expect(dialogSpy.open).toHaveBeenCalled();
            expect(commandSpy.runCommands).not.toHaveBeenCalled();
        });

        it('shows the history when a measurement without a control is clicked', () => {
            drawPlacements([placement({})], true);

            component.clickValue(0, criteria('function'));

            expect(dialogSpy.open.calls.mostRecent().args[0]).toBe(FloorplanValueHistoryDialogComponent as any);
            expect(commandSpy.runCommands).not.toHaveBeenCalled();
            expect(component.needsHistoryButton(0, criteria('function'))).toBeFalse();
        });

        it('offers the history next to a value whose click operates a control', () => {
            drawPlacements([placement({ criteria: { ...criteria(getOnOff), value: { status_code: 200, message: [true] } } })], true);

            expect(component.needsHistoryButton(0, criteria(getOnOff))).toBeTrue();
        });

        it('keeps offering the related controlling function for placements configured without controls', () => {
            // placements saved before controlling criteria could be selected must keep working
            drawPlacements([placement({
                criteria: { ...criteria(getTargetTemperature), value: { status_code: 200, message: 21.5 } },
            })]);

            expect(component.controls()[0].length).toBe(1);
            expect(component.controls()[0][0].criteria.function_id).toBe(setTargetTemperature);
        });

        it('opens the dialog when a value has to be entered first', () => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setTargetTemperature)] })], true);

            component.performRowAction(0);

            expect(dialogSpy.open).toHaveBeenCalled();
            expect(commandSpy.runCommands).not.toHaveBeenCalled();
        });

        it('hands the dialog what is only measured apart from the controls', () => {
            component.functionIdToUnit.set('function', '°C');
            const measured = { ...criteria('function'), value: { status_code: 200, message: 18.7 } };
            drawPlacements([placement({
                criteria: measured,
                tooltipCriteria: [{ ...criteria(getTargetTemperature), value: { status_code: 200, message: 19 } }],
            })], true);

            component.openControlDialog(0);

            const data = (dialogSpy.open.calls.mostRecent().args[1] as any).data;
            expect(data.values()).toEqual([{ label: 'function', value: '18.7 °C', criteria: measured }]);
            expect(data.controls.map((c: any) => c.criteria.function_id)).toEqual([setTargetTemperature]);
        });

        it('opens the dialog when more than one control is configured', () => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn), criteria(setTargetTemperature)] })], true);

            component.performRowAction(0);

            expect(dialogSpy.open).toHaveBeenCalled();
        });

        it('runs the only control of a placement without asking', fakeAsync(() => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn)] })], true);

            component.performRowAction(0);
            tick(750);

            expect(dialogSpy.open).not.toHaveBeenCalled();
            expect(commandSpy.runCommands.calls.first().args[0]).toEqual([{
                function_id: setOn, group_id: 'deviceGroupId', device_class_id: '', aspect_id: '', input: undefined,
            }]);
        }));

        it('sends the value of a control as the input of the command', fakeAsync(() => {
            drawPlacements([placement({ tooltipCriteria: [criteria(setTargetTemperature)] })], true);

            component.performControl(0, { criteria: criteria(setTargetTemperature), value: 23.5 });
            tick(750);

            expect(commandSpy.runCommands.calls.first().args[0]).toEqual([{
                function_id: setTargetTemperature, group_id: 'deviceGroupId', device_class_id: '', aspect_id: '', input: 23.5,
            }]);
        }));

        it('switches off when the merged toggle is on', fakeAsync(() => {
            groupReads([{ functionId: getOnOff, value: true }]);
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn), criteria(setOff)] })], true);

            component.performRowAction(0);
            tick(750);

            expect(commandSpy.runCommands.calls.first().args[0][0].function_id).toBe(setOff);
        }));

        it('reads the measuring function a control needs, even when it is not configured', fakeAsync(() => {
            // performing a control refreshes afterwards, which is where the read commands are built
            drawPlacements([placement({ tooltipCriteria: [criteria(setOn), criteria(setOff)] })], true);

            component.performRowAction(0);
            tick(750);

            const read = commandSpy.runCommands.calls.all()[1].args[0] as DeviceCommandModel[];
            expect(read.map(c => c.function_id)).toEqual(['function', getOnOff]);
        }));

        it('never reads a controlling criteria while refreshing', fakeAsync(() => {
            drawPlacements([placement({
                criteria: criteria(getOnOff),
                tooltipCriteria: [criteria(setOn), criteria(setOff)],
            })], true);

            component.performRowAction(0);
            tick(750);

            const read = commandSpy.runCommands.calls.all()[1].args[0] as DeviceCommandModel[];
            expect(read.map(c => c.function_id)).toEqual([getOnOff]);
        }));

        describe('when the command request fails', () => {
            let snackOpen: jasmine.Spy;
            const errorSnack = (text: string) => expect(snackOpen).toHaveBeenCalledOnceWith(text, 'close', { panelClass: 'snack-bar-error' });

            beforeEach(() => {
                snackOpen = spyOn(TestBed.inject(MatSnackBar), 'open');
            });

            it('names the action and does not read the state again when a control answers []', fakeAsync(() => {
                commandSpy.runCommands.and.returnValue(of([]));
                drawPlacements([placement({ tooltipCriteria: [criteria(setOn)] })], true);

                component.performControl(0, { criteria: criteria(setOn), value: undefined });
                tick(750);

                errorSnack('The command could not be sent to the device');
                expect(commandSpy.runCommands).toHaveBeenCalledTimes(1);
            }));

            it('names the action when the device answers a status other than 200', fakeAsync(() => {
                commandSpy.runCommands.and.returnValue(of([{ status_code: 500, message: 'no' }]));
                drawPlacements([placement({ tooltipCriteria: [criteria(setOn)] })], true);

                component.performControl(0, { criteria: criteria(setOn), value: undefined });
                tick(750);

                errorSnack('The command could not be sent to the device');
                expect(commandSpy.runCommands).toHaveBeenCalledTimes(1);
            }));

            it('does not report an error when the command ran', fakeAsync(() => {
                drawPlacements([placement({ tooltipCriteria: [criteria(setOn)] })], true);

                component.performControl(0, { criteria: criteria(setOn), value: undefined });
                tick(750);

                expect(snackOpen).not.toHaveBeenCalled();
            }));

            it('keeps the values shown and names the action when a refresh read answers []', fakeAsync(() => {
                commandSpy.runCommands.and.returnValue(of([]));
                const shown = { status_code: 200, message: [21] };
                drawPlacements([placement({ criteria: { ...criteria(getTargetTemperature), value: shown } })], true);

                (component as unknown as { refresh: () => any }).refresh().subscribe();
                tick(750);

                expect(component.widget().properties.floorplan?.placements[0].criteria.value).toBe(shown);
                errorSnack('The floorplan values could not be read');
            }));
        });
    });

    describe('edit', () => {
        it('hands the dialog the input values, not the signals', () => {
            // a signal stringified into the URL made the dashboard service reject the dashboard id
            dialogSpy.open.calls.reset();
            dialogSpy.open.and.returnValue({ afterClosed: () => of(undefined) } as any);
            fixture.componentRef.setInput('dashboardId', '0123456789abcdef01234567');
            fixture.componentRef.setInput('userHasUpdateNameAuthorization', true);
            fixture.componentRef.setInput('widget', { id: 'widgetId', name: 'widget', type: 'floorplan', properties: {} } as WidgetModel);

            component.edit();

            const data = dialogSpy.open.calls.mostRecent().args[1]?.data;
            expect(data.dashboardId).toBe('0123456789abcdef01234567');
            expect(data.widgetId).toBe('widgetId');
            expect(data.userHasUpdateNameAuthorization).toBeTrue();
            expect(data.userHasUpdatePropertiesAuthorization).toBeFalse();
        });
    });
});
