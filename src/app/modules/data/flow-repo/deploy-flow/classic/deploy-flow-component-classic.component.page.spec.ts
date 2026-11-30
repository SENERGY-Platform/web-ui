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
import { ActivatedRoute, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, Subject } from 'rxjs';
import { By } from '@angular/platform-browser';
import { MtxSelect } from '@ng-matero/extensions/select';
import { DeployFlowClassicComponent } from './deploy-flow-component-classic.component';
import { ParserService } from '../../shared/parser.service';
import { FlowEngineService } from '../../shared/flow-engine.service';
import { ParseModel } from '../../shared/parse.model';
import { DeviceInstancesService } from '../../../../devices/device-instances/shared/device-instances.service';
import { DeviceInstanceModel } from '../../../../devices/device-instances/shared/device-instances.model';
import { DeviceTypeService } from '../../../../metadata/device-types-overview/shared/device-type.service';

describe('DeployFlowClassicComponent page while the devices load', () => {
    const inputs = [
        { id: 'op1', name: 'Operator 1', inPorts: ['in1', 'in2'], deploymentType: 'cloud', operatorId: 'operator-1', config: [] },
        { id: 'op2', name: 'Operator 2', inPorts: ['x'], deploymentType: 'local', operatorId: 'operator-2', config: [] },
        { id: 'op3', name: 'Operator 3', inPorts: ['y', 'z'], deploymentType: 'cloud', operatorId: 'operator-3', config: [] },
    ] as unknown as ParseModel[];
    const devices = [{ id: 'd1', display_name: 'Device 1' }] as DeviceInstanceModel[];

    let fixture: ComponentFixture<DeployFlowClassicComponent>;
    let deviceList: Subject<{ result: DeviceInstanceModel[]; total: number }>;
    let deviceInstances: { getDeviceInstances: jasmine.Spy };

    beforeEach(() => {
        deviceList = new Subject();
        deviceInstances = { getDeviceInstances: jasmine.createSpy('getDeviceInstances').and.returnValue(deviceList) };
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                provideRouter([]),
                { provide: FlowEngineService, useValue: { startPipeline: () => of({}) } },
                { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
                { provide: ParserService, useValue: { getInputs: () => of(inputs) } },
                { provide: DeviceInstancesService, useValue: deviceInstances },
                { provide: DeviceTypeService, useValue: {} },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'flow' } } } },
            ],
        });
        fixture = TestBed.createComponent(DeployFlowClassicComponent);
    });

    const titles = () => Array.from(fixture.nativeElement.querySelectorAll('senergy-form-section h3') as NodeListOf<HTMLElement>)
        .map((h) => h.textContent);

    it('renders every operator and the save bar before the first page of devices arrives, and offers that page once it does', () => {
        expect(() => fixture.detectChanges()).not.toThrow();

        expect(titles()).toEqual(['General', 'Operator 1', 'Operator 2', 'Operator 3', 'Global settings']);
        expect(fixture.nativeElement.querySelector('senergy-save-bar button.save')).not.toBeNull();
        expect(fixture.componentInstance.deviceSources.map((ports) => ports.length)).toEqual([2, 1, 2]);
        expect(deviceInstances.getDeviceInstances).toHaveBeenCalledWith(jasmine.objectContaining({ limit: 100, offset: 0, searchText: '' }));

        deviceList.next({ result: devices, total: 1 });
        deviceList.complete();
        expect(() => fixture.detectChanges()).not.toThrow();

        const select = fixture.debugElement.query(By.directive(MtxSelect)).componentInstance as MtxSelect;
        expect((select.items as DeviceInstanceModel[]).map((d) => d.id)).toEqual(['d1']);
    });
});

describe('DeployFlowClassicComponent device select of a port', () => {
    const inputs = [
        { id: 'op1', name: 'Operator 1', inPorts: ['in1'], deploymentType: 'cloud', operatorId: 'operator-1', config: [] },
    ] as unknown as ParseModel[];
    const devices = [{ id: 'd1', display_name: 'Device 1', device_type_id: 'dt-1' }] as DeviceInstanceModel[];

    let fixture: ComponentFixture<DeployFlowClassicComponent>;
    let deviceInstances: { getDeviceInstances: jasmine.Spy };
    let deviceTypes: { getDeviceType: jasmine.Spy };

    beforeEach(() => {
        deviceInstances = { getDeviceInstances: jasmine.createSpy('getDeviceInstances').and.returnValue(of({ result: devices, total: 1 })) };
        deviceTypes = { getDeviceType: jasmine.createSpy('getDeviceType').and.returnValue(of({ id: 'dt-1', services: [] })) };
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                provideRouter([]),
                { provide: FlowEngineService, useValue: { startPipeline: () => of({}) } },
                { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
                { provide: ParserService, useValue: { getInputs: () => of(inputs) } },
                { provide: DeviceInstancesService, useValue: deviceInstances },
                { provide: DeviceTypeService, useValue: deviceTypes },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'flow' } } } },
            ],
        });
        fixture = TestBed.createComponent(DeployFlowClassicComponent);
        fixture.detectChanges();
    });

    it('narrows the port to the device type of the selected device and resets it to all devices when cleared', () => {
        const component = fixture.componentInstance;
        const all = component.deviceSources[0][0];

        component.deviceChanged([devices[0]], 'op1', 'in1', 0, 0);
        const narrowed = component.deviceSources[0][0];
        expect(narrowed).not.toBe(all);
        narrowed.page('', 100, 0).subscribe();
        expect(deviceInstances.getDeviceInstances).toHaveBeenCalledWith(jasmine.objectContaining({ limit: 100, offset: 0, deviceTypeIds: ['dt-1'] }));

        component.deviceChanged([devices[0]], 'op1', 'in1', 0, 0);
        expect(component.deviceSources[0][0]).toBe(narrowed);

        component.deviceChanged([], 'op1', 'in1', 0, 0);
        expect(component.deviceSources[0][0]).toBe(all);
    });
});

describe('DeployFlowClassicComponent save bar', () => {
    const inputs = [
        { id: 'op1', name: 'Operator 1', inPorts: ['in1'], deploymentType: 'cloud', operatorId: 'operator-1', config: [] },
    ] as unknown as ParseModel[];
    const devices = [{ id: 'd1', display_name: 'Device 1' }] as DeviceInstanceModel[];

    let fixture: ComponentFixture<DeployFlowClassicComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                provideRouter([]),
                { provide: FlowEngineService, useValue: { startPipeline: () => of({}) } },
                { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
                { provide: ParserService, useValue: { getInputs: () => of(inputs) } },
                { provide: DeviceInstancesService, useValue: { getDeviceInstances: () => of({ result: devices, total: 1 }) } },
                { provide: DeviceTypeService, useValue: {} },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'flow' } } } },
            ],
        });
        fixture = TestBed.createComponent(DeployFlowClassicComponent);
        fixture.detectChanges();
    });

    const status = () => (fixture.nativeElement.querySelector('senergy-save-bar .status') as HTMLElement).textContent;

    it('asks for the required fields while the pipeline has no name', () => {
        expect(status()).toBe('Fill in the required fields to deploy the flow');
    });

    it('treats a name of blanks as no name, because the pipeline would be nameless in the list', () => {
        fixture.componentInstance.name = '   ';
        fixture.detectChanges();

        expect(status()).toBe('Fill in the required fields to deploy the flow');
    });

    it('is ready once the pipeline has a name', () => {
        fixture.componentInstance.name = 'A pipeline';
        fixture.detectChanges();

        expect(status()).toBe('Ready to deploy');
    });

    it('leaves Deploy enabled either way, so the classic form still submits what it always did', () => {
        expect((fixture.nativeElement.querySelector('senergy-save-bar button.save') as HTMLButtonElement).disabled).toBeFalse();
    });
});
