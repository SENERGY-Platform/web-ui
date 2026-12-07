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

import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DeviceInstancesService } from '../../../modules/devices/device-instances/shared/device-instances.service';
import { DeviceSelectablesModel } from '../../../modules/devices/device-instances/shared/device-instances.model';
import { DeviceTypeService } from '../../../modules/metadata/device-types-overview/shared/device-type.service';
import { ExportService } from '../../../modules/exports/shared/export.service';
import { PipelineRegistryService } from '../../../modules/data/pipeline-registry/shared/pipeline-registry.service';
import { OperatorRepoService } from '../../../modules/data/operator-repo/shared/operator-repo.service';
import { ImportInstancesService } from '../../../modules/imports/import-instances/shared/import-instances.service';
import { ImportTypesService } from '../../../modules/imports/import-types/shared/import-types.service';
import { DataTableHelperService } from './data-table-helper.service';

describe('DataTableHelperService', () => {
    let service: DataTableHelperService;
    let deviceInstances: jasmine.SpyObj<DeviceInstancesService>;
    let exports: jasmine.SpyObj<ExportService>;
    let pipelines: jasmine.SpyObj<PipelineRegistryService>;
    let operators: jasmine.SpyObj<OperatorRepoService>;
    let importInstances: jasmine.SpyObj<ImportInstancesService>;
    let importTypes: jasmine.SpyObj<ImportTypesService>;

    const selectables = [{ device: { id: 'device-1', name: 'Meter' } }] as DeviceSelectablesModel[];

    beforeEach(() => {
        deviceInstances = jasmine.createSpyObj('DeviceInstancesService', ['getDeviceSelections']);
        deviceInstances.getDeviceSelections.and.returnValue(of(selectables));
        const deviceTypes = jasmine.createSpyObj('DeviceTypeService', ['getAspectsMeasuringFunctions', 'getAspectNodesWithMeasuringFunctionOfDevicesOnly']);
        deviceTypes.getAspectNodesWithMeasuringFunctionOfDevicesOnly.and.returnValue(of([]));
        exports = jasmine.createSpyObj('ExportService', ['getExports', 'userHasReadAuthorization']);
        exports.getExports.and.returnValue(of({ instances: [], total: 0 } as never));
        pipelines = jasmine.createSpyObj('PipelineRegistryService', ['getPipelines', 'userHasReadAuthorization']);
        pipelines.getPipelines.and.returnValue(of([]));
        operators = jasmine.createSpyObj('OperatorRepoService', ['getOperator', 'getAllOperators', 'userHasReadAuthorization']);
        operators.getAllOperators.and.returnValue(of({ operators: [], totalCount: 0 }));
        importInstances = jasmine.createSpyObj('ImportInstancesService', ['listImportInstances', 'userHasReadAuthorization']);
        importInstances.listImportInstances.and.returnValue(of([]));
        importTypes = jasmine.createSpyObj('ImportTypesService', ['getImportType', 'listImportTypes', 'userHasReadAuthorization']);
        importTypes.listImportTypes.and.returnValue(of({ result: [], total: 0 }));

        TestBed.configureTestingModule({
            providers: [
                DataTableHelperService,
                { provide: DeviceInstancesService, useValue: deviceInstances },
                { provide: DeviceTypeService, useValue: deviceTypes },
                { provide: ExportService, useValue: exports },
                { provide: PipelineRegistryService, useValue: pipelines },
                { provide: OperatorRepoService, useValue: operators },
                { provide: ImportInstancesService, useValue: importInstances },
                { provide: ImportTypesService, useValue: importTypes },
            ],
        });
        service = TestBed.inject(DataTableHelperService);
    });

    it('asks the device repository once per aspect and function', (done) => {
        service.preloadDevicesOfFunctionAndAspect('aspect-1', 'function-1').subscribe(() => {
            service.preloadDevicesOfFunctionAndAspect('aspect-1', 'function-1').subscribe((devices) => {
                expect(devices).toEqual(selectables);
                expect(deviceInstances.getDeviceSelections).toHaveBeenCalledTimes(1);
                done();
            });
        });
    });

    it('asks again for another function of the same aspect', (done) => {
        service.preloadDevicesOfFunctionAndAspect('aspect-1', 'function-1').subscribe(() => {
            service.preloadDevicesOfFunctionAndAspect('aspect-1', 'function-2').subscribe(() => {
                expect(deviceInstances.getDeviceSelections).toHaveBeenCalledTimes(2);
                expect(service.getDevicesOfFunctionAndAspect('aspect-1', 'function-2')).toEqual(selectables);
                done();
            });
        });
    });

    const readRights = (allowed: boolean) =>
        [exports, pipelines, operators, importInstances, importTypes].forEach((spy) => (spy.userHasReadAuthorization as jasmine.Spy).and.returnValue(allowed));
    const listCalls = () => [exports.getExports, pipelines.getPipelines, operators.getAllOperators, importInstances.listImportInstances, importTypes.listImportTypes];

    // a read-only dashboard account got one 403 per list each time it opened the dialog
    it('leaves out the lists the account may not read and still initializes', (done) => {
        readRights(false);
        service.initialize().subscribe(() => {
            listCalls().forEach((call) => expect(call).not.toHaveBeenCalled());
            expect(service.getPipelines()).toEqual([]);
            expect(service.getImportTypes()).toEqual([]);
            done();
        });
    });

    it('loads every list the account may read', (done) => {
        readRights(true);
        service.initialize().subscribe(() => {
            listCalls().forEach((call) => expect(call).toHaveBeenCalledTimes(1));
            done();
        });
    });
});
