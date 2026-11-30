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

import { Injectable, inject } from '@angular/core';
import { catchError, defaultIfEmpty, forkJoin, map, Observable, of, switchMap, throwError } from 'rxjs';
import { PagedSelectConfig } from 'src/app/core/components/paged-select/paged-select.directive';
import { DeviceGroupCriteriaModel, DeviceGroupDisplayModel } from 'src/app/modules/devices/device-groups/shared/device-groups.model';
import { DeviceInstanceModel } from 'src/app/modules/devices/device-instances/shared/device-instances.model';
import { ExportModel, ExportValueModel } from 'src/app/modules/exports/shared/export.model';
import { ConceptsCharacteristicsModel } from 'src/app/modules/metadata/concepts/shared/concepts-characteristics.model';
import { ConceptsService } from 'src/app/modules/metadata/concepts/shared/concepts.service';
import { contentVariableAspectIds, criteriaAspectIds, deprecatedAspectAlias, DeviceTypeAspectModel, DeviceTypeContentVariableModel, DeviceTypeDeviceClassModel, DeviceTypeFunctionModel, DeviceTypeModel } from 'src/app/modules/metadata/device-types-overview/shared/device-type.model';
import { DeviceTypeService } from 'src/app/modules/metadata/device-types-overview/shared/device-type.service';
import { ChartsExportMeasurementDisplayModel, ChartsExportVAxesModel } from '../../export/shared/charts-export-properties.model';
import { ExportService } from 'src/app/modules/exports/shared/export.service';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { DeviceGroupsService } from 'src/app/modules/devices/device-groups/shared/device-groups.service';
import { LocationDisplayModel } from 'src/app/modules/devices/locations/shared/locations.model';
import { LocationsService } from 'src/app/modules/devices/locations/shared/locations.service';
import { FunctionsService } from 'src/app/modules/metadata/functions/shared/functions.service';
import type { DataSourceConfig } from './data-source-selector.component';

export interface ChartsExportVAxesModelWithGroup extends ChartsExportVAxesModel {
    group?: string;
}

type DataSourceItem = ChartsExportMeasurementDisplayModel | DeviceInstanceModel | DeviceGroupDisplayModel | LocationDisplayModel;

/** The data source class an id belongs to. */
export function sourceClassFromId(id: string): string {
    if (id.includes('device-group')) {
        return 'Device Groups';
    } else if (id.includes('device')) {
        return 'Devices';
    } else if (id.includes('location')) {
        return 'Locations';
    }
    return 'Exports';
}

export interface DataSourceFlags {
    showExportsAsSource: boolean;
    showDevicesAsSource: boolean;
    showDeviceGroupsAsSource: boolean;
    showLocationsAsSource: boolean;
}

/** Per-selector state: the offered and selected data sources, their paging and the loaded field options. Provided by the component. */
@Injectable()
export class DataSourceOptionsService {
    private deviceTypeService = inject(DeviceTypeService);
    private conceptsService = inject(ConceptsService);
    private exportService = inject(ExportService);
    private deviceInstancesService = inject(DeviceInstancesService);
    private deviceGroupsService = inject(DeviceGroupsService);
    private locationsService = inject(LocationsService);
    private functionsService = inject(FunctionsService);

    /** Set by the component; read on every export load, so it follows the component's input. */
    dataSourceConfig: () => DataSourceConfig | undefined = () => undefined;

    deviceTypes: Map<string, DeviceTypeModel> = new Map();
    aspects: DeviceTypeAspectModel[] = [];
    functions: DeviceTypeFunctionModel[] = [];
    deviceClasses: DeviceTypeDeviceClassModel[] = [];
    concepts: Map<string, ConceptsCharacteristicsModel | null> = new Map();

    selectedExportsBySource: Map<string, DataSourceItem[]> = new Map();

    /** One config per source class, always the same object: the select reloads when its config changes. */
    private readonly sourceConfigs = new Map<string, PagedSelectConfig<any>>();
    /** Items the selects delivered so far, by class and id; resolves a selected id to its item. */
    private readonly knownBySource = new Map<string, Map<string, DataSourceItem>>();

    private updateExportFields(selectedElement: ChartsExportMeasurementDisplayModel) {
        const deviceFields: ChartsExportVAxesModel[] = [];
        selectedElement.values?.forEach((value: ExportValueModel) => {
            const newVAxis: ChartsExportVAxesModel = {
                instanceId: value.InstanceID,
                exportName: selectedElement.name,
                valueName: value.Name,
                valueType: value.Type,
                color: '',
                math: '',
                displayOnSecondVAxis: false,
                tagSelection: [],
            };
            deviceFields.push(newVAxis);
        });
        return of({
            name: selectedElement.name,
            fieldOptions: deviceFields
        });
    }

    private updateGroupFields(deviceGroup: DeviceGroupDisplayModel): Observable<{ name: string; fieldOptions: ChartsExportVAxesModel[] } | null> {
        const observables: Observable<ChartsExportVAxesModel | undefined>[] = [];
        deviceGroup.criteria?.forEach(criteria => {
            const f = this.functions.find(func => func.id === criteria.function_id);
            if (f === undefined || f.concept_id == null || f.concept_id === '') {
                return;
            }
            let conceptSubs: Observable<ConceptsCharacteristicsModel | null | undefined>;
            const conceptTmp = this.concepts.get(f.concept_id);

            if (conceptTmp !== undefined) {
                conceptSubs = of(conceptTmp);
            } else {
                conceptSubs = this.conceptsService.getConceptWithCharacteristics(f.concept_id).pipe(
                    map(c => {
                        if (c !== null) {
                            this.concepts.set(c?.id, c);
                        }
                        return c;
                    })
                );
            }

            observables.push(
                conceptSubs.pipe(
                    map(concept => {
                        if (concept === undefined || concept === null) {
                            return;
                        }
                        const newVAxis: ChartsExportVAxesModel = {
                            exportName: deviceGroup.name,
                            valueName: this.describeCriteria()(criteria),
                            criteria,
                            deviceGroupId: deviceGroup.id,
                            valueType: this.translateTypeDeviceToExport(concept.characteristics.find(char => char.id === concept.base_characteristic_id)?.type || ''),
                            color: '',
                            math: '',
                            displayOnSecondVAxis: false,
                            tagSelection: [],
                        };
                        return newVAxis;
                    })
                ));
        });

        return forkJoin(observables).pipe(
            defaultIfEmpty([]),
            map((fieldOptions) => {
                const filteredFieldOptions: ChartsExportVAxesModel[] = [];
                fieldOptions.forEach(fieldOption => {
                    if (fieldOption != null) {
                        filteredFieldOptions.push(fieldOption);
                    }
                });
                if (filteredFieldOptions.length !== 0) {
                    return {
                        name: deviceGroup.name,
                        fieldOptions: filteredFieldOptions
                    };
                }
                return null;
            })
        );
    }

    private updateLocationFields(location: LocationDisplayModel): Observable<{ name: string; fieldOptions: ChartsExportVAxesModel[] } | null> {
        return this.updateDeviceTypes(location.device_ids).pipe(
            switchMap((results: { device: DeviceInstanceModel, type: DeviceTypeModel }[]) => {
                const observables: Observable<{ name: string; fieldOptions: ChartsExportVAxesModel[] } | null>[] = [];

                results.forEach((r: { device: DeviceInstanceModel, type: DeviceTypeModel }) => {
                    if (!r) {
                        return;
                    }
                    const device = r.device;
                    const deviceType = r.type;
                    if (!deviceType) {
                        return;
                    }
                    const options = this.getFieldsForDeviceType(device, deviceType);
                    options?.fieldOptions.forEach(f => {
                        const service = deviceType.services.find(s => s.id === f.serviceId);
                        const pathParts = (f.valuePath || '').split('.');
                        let contentVariable: DeviceTypeContentVariableModel | undefined = service?.outputs[0].content_variable;
                        for (let i = 0; i < pathParts.length; i++) {
                            contentVariable = contentVariable?.sub_content_variables?.find(s => s.name === pathParts[i]);
                        }
                        // single aspect only: adding aspect_ids here would AND every aspect of the variable
                        // into the query and drop devices carrying only one of them
                        const aspectId = contentVariable?.aspect_id ||
                            deprecatedAspectAlias(contentVariable !== undefined ? contentVariableAspectIds(contentVariable) : []) || '';
                        f.criteria = {
                            aspect_id: aspectId,
                            device_class_id: deviceType.device_class_id,
                            function_id: contentVariable?.function_id || '',
                            interaction: service?.interaction || '',
                        };
                        f.deviceId = undefined;
                        f.serviceId = undefined;
                        f.valuePath = undefined;
                    });

                    observables.push(of(options));
                });

                location.device_group_ids.forEach(deviceGroupId => {
                    observables.push(
                        this.deviceGroupsService.getDeviceGroup(deviceGroupId).pipe(
                            switchMap(deviceGroup => {
                                if (!deviceGroup) {
                                    return of(null);
                                }
                                return this.updateGroupFields(deviceGroup).pipe(
                                    map(options => {
                                        options?.fieldOptions.forEach(o => o.deviceGroupId = undefined);
                                        return options;
                                    })
                                );
                            })
                        ));
                });

                // a location without devices or groups gives no observables; forkJoin([]) completes without a value
                return forkJoin(observables).pipe(
                    defaultIfEmpty([]),
                    map(options => {
                        const res: { name: string; fieldOptions: ChartsExportVAxesModel[] } = {
                            name: location.name,
                            fieldOptions: []
                        };
                        options.forEach(o => {
                            if (o === null) {
                                return;
                            }
                            o.fieldOptions.forEach(f => {
                                f.exportName = location.name;
                                f.locationId = location.id;
                                res.fieldOptions.push(f);
                            });
                        });
                        if (res.fieldOptions.length === 0) {
                            return null;
                        }
                        res.fieldOptions = [...new Set(res.fieldOptions)];
                        return res;
                    })
                );
            })
        );
    }

    private updateDeviceFields(selectedElement: DeviceInstanceModel): Observable<{ name: string; fieldOptions: ChartsExportVAxesModel[] } | null> {
        let observableDeviceType: Observable<DeviceTypeModel | undefined>;
        if (this.deviceTypes.has(selectedElement.device_type_id)) {
            observableDeviceType = of(this.deviceTypes.get(selectedElement.device_type_id));
        } else {
            observableDeviceType = this.deviceTypeService.getDeviceType(selectedElement.device_type_id).pipe(map(dt => {
                if (dt === null) {
                    return;
                }
                this.deviceTypes.set((selectedElement as DeviceInstanceModel).device_type_id, dt);
                return dt;
            }));
        }
        return observableDeviceType.pipe(
            map(dt => {
                const deviceFieldOptions: ChartsExportVAxesModel[] = [];
                dt?.services.forEach(service => {
                    service.outputs.forEach(output => {
                        this.deviceTypeService.getValuePathsAndTypes(output.content_variable).forEach(path => {
                            const newVAxis = {
                                exportName: selectedElement.display_name || selectedElement.name,
                                valueName: service.name + ': ' + path.path,
                                valuePath: path.path,
                                serviceId: service.id,
                                deviceId: selectedElement.id,
                                valueType: this.translateTypeDeviceToExport(path.type),
                                color: '',
                                math: '',
                                displayOnSecondVAxis: false,
                                tagSelection: [],
                            };
                            deviceFieldOptions.push(newVAxis);
                        });
                    });
                });
                return {
                    name: selectedElement.display_name || selectedElement.name,
                    fieldOptions: deviceFieldOptions
                };;
            })
        );
    }

    private getFieldsForDeviceType(selectedElement: DeviceInstanceModel, dt: DeviceTypeModel) {
        const deviceFieldOptions: ChartsExportVAxesModel[] = [];
        dt?.services.forEach(service => {
            service.outputs.forEach(output => {
                this.deviceTypeService.getValuePathsAndTypes(output.content_variable).forEach(path => {
                    const newVAxis = {
                        exportName: selectedElement.display_name || selectedElement.name,
                        valueName: service.name + ': ' + path.path,
                        valuePath: path.path,
                        serviceId: service.id,
                        deviceId: selectedElement.id,
                        valueType: this.translateTypeDeviceToExport(path.type),
                        color: '',
                        math: '',
                        displayOnSecondVAxis: false,
                        tagSelection: [],
                    };
                    deviceFieldOptions.push(newVAxis);
                });
            });
        });
        return {
            name: selectedElement.display_name || selectedElement.name,
            fieldOptions: deviceFieldOptions
        };
    }

    private translateTypeDeviceToExport(type: string): string {
        const typeString = 'https://schema.org/Text';
        const typeInteger = 'https://schema.org/Integer';
        const typeFloat = 'https://schema.org/Float';
        const typeBoolean = 'https://schema.org/Boolean';
        const typeStructure = 'https://schema.org/StructuredValue';
        const typeList = 'https://schema.org/ItemList';

        switch (type) {
            case typeString:
                return 'string';
            case typeFloat:
                return 'float';
            case typeInteger:
                return 'int';
            case typeBoolean:
                return 'bool';
            case typeList:
            case typeStructure:
                return 'string_json';
        }
        console.error('unknown type ' + type);
        return '';
    }

    describeCriteria(): (criteria: DeviceGroupCriteriaModel) => string {
        return criteria => {
            const func = this.functions.find(f => f.id === criteria.function_id);
            return (func?.display_name || func?.name || criteria.function_id) + ' ' +
                (criteria.device_class_id !== '' ? this.deviceClasses.find(dc => dc.id === criteria.device_class_id)?.name || '' : '') + ' ' +
                (criteria.aspect_id !== '' ? this.aspects.find(a => a.id === criteria.aspect_id)?.name || '' : '');
        };
    }

    /** Page source of the select of a data source class. */
    sourceConfig(sourceClass: string): PagedSelectConfig<any> {
        let config = this.sourceConfigs.get(sourceClass);
        if (config === undefined) {
            config = this.createSourceConfig(sourceClass);
            this.sourceConfigs.set(sourceClass, config);
        }
        return config;
    }

    private createSourceConfig(sourceClass: string): PagedSelectConfig<any> {
        switch (sourceClass) {
            case 'Exports':
                return {
                    page: (search, limit, offset) => this.getExports(search, limit, offset),
                    byIds: ids => this.getExportsByIds(ids),
                };
            case 'Devices':
                return {
                    page: (search, limit, offset) => this.getDevices(search, limit, offset),
                    byIds: ids => this.deviceInstancesService.getDeviceListByIds(ids).pipe(
                        map(devices => this.remember(sourceClass, devices))),
                };
            case 'Device Groups':
                return {
                    page: (search, limit, offset) => this.getDeviceGroups(search, limit, offset),
                    byIds: ids => this.deviceGroupsService.getDeviceGroupListByIds(ids, false).pipe(
                        map(groups => this.remember(sourceClass, this.prepareDeviceGroups(groups)))),
                };
            case 'Locations':
                return {
                    page: (search, limit, offset) => this.getLocations(search, limit, offset),
                    byIds: ids => this.locationsService.getLocations({ ids, limit: ids.length, offset: 0 }).pipe(
                        map(locations => this.remember(sourceClass, locations.result))),
                };
        }
        return { page: () => throwError(() => new Error('No valid DataSourceClass')) };
    }

    /** Gives the items a display name and keeps them for getExportById. */
    private remember<T extends DataSourceItem>(sourceClass: string, items: T[]): T[] {
        let known = this.knownBySource.get(sourceClass);
        if (known === undefined) {
            known = new Map();
            this.knownBySource.set(sourceClass, known);
        }
        items.forEach(item => {
            this.setDisplayName(item);
            if (!known.has(item.id)) {
                known.set(item.id, item);
            }
        });
        return items;
    }

    private toExportDisplayModels(exports: ExportModel[]): ChartsExportMeasurementDisplayModel[] {
        const exportList: ChartsExportMeasurementDisplayModel[] = [];
        exports.forEach((exportModel: ExportModel) => {
            if (exportModel.ID !== undefined && exportModel.Name !== undefined) {
                exportList.push({
                    id: exportModel.ID,
                    name: exportModel.Name,
                    values: exportModel.Values,
                    exportDatabaseId: exportModel.ExportDatabaseID,
                    display_name: exportModel.Name
                });
            }
        });
        // exports values or names might have changed
        this.dataSourceConfig()?.exports?.forEach((selected) => {
            const latestExisting = exports.find((existing) => existing.ID === (selected as ChartsExportMeasurementDisplayModel).id);
            if (latestExisting !== undefined && latestExisting.Name !== undefined && latestExisting.ID !== undefined) {
                // the display name comes from the name the config carried, as when the config's objects were the select's options
                this.setDisplayName(selected);
                (selected as ChartsExportMeasurementDisplayModel).values = latestExisting.Values;
                (selected as ChartsExportMeasurementDisplayModel).name = latestExisting.Name;
                selected.display_name = selected.display_name ? selected.display_name : (selected as ChartsExportMeasurementDisplayModel).name;
            }
        });
        return this.remember('Exports', exportList);
    }

    getExports(search: string, limit: number, offset: number) {
        return this.exportService.getExports(
            true, search || undefined, limit, offset, 'name', 'asc', undefined, undefined).pipe(
                map((exports) => {
                    const instances = exports?.instances || [];
                    return { items: this.toExportDisplayModels(instances), received: instances.length };
                }),
                catchError(err => {
                    console.log('could not get exports');
                    console.log(err);
                    return throwError(() => err);
                })
            );
    }

    /** The export service has no list by ids: one request per export, failed ones are left out. */
    getExportsByIds(ids: string[]): Observable<ChartsExportMeasurementDisplayModel[]> {
        const known = this.knownBySource.get('Exports');
        const cached = ids.map(id => known?.get(id)).filter((e): e is ChartsExportMeasurementDisplayModel => e !== undefined);
        const missing = ids.filter(id => !known?.has(id));
        if (missing.length === 0) {
            return of(cached);
        }
        return forkJoin(missing.map(id => this.exportService.getExport(id).pipe(catchError(() => of(null))))).pipe(
            map(exports => [...cached, ...this.toExportDisplayModels(exports.filter((e): e is ExportModel => !!e && !Array.isArray(e)))])
        );
    }

    getDevices(search: string, limit: number, offset: number) {
        return this.deviceInstancesService.getDeviceInstances({ limit, offset, searchText: search || undefined }).pipe(
            map(devices => ({ items: this.remember('Devices', devices.result), total: devices.total })),
            catchError(err => {
                console.log('could not get devices');
                console.log(err);
                return throwError(() => err);
            })
        );
    }

    getDeviceGroups(search: string, limit: number, offset: number) {
        return this.deviceGroupsService.getDeviceGroups(search, limit, offset, 'name', 'asc', false).pipe(
            map(deviceGroupsResult => ({
                items: this.remember('Device Groups', this.prepareDeviceGroups(deviceGroupsResult.result)),
                total: deviceGroupsResult.total,
            })),
            catchError(err => {
                console.log('could not get device group');
                console.log(err);
                return throwError(() => err);
            })
        );
    }

    private prepareDeviceGroups(deviceGroups: DeviceGroupDisplayModel[]): DeviceGroupDisplayModel[] {
        deviceGroups.forEach(dg => {
            const criteria: DeviceGroupCriteriaModel[] = [];
            dg.criteria
                // this widget offers single-aspect choices only; the backend also generates one
                // criterion per single aspect (with ancestors), so no aspect is lost by dropping these
                ?.filter(c => criteriaAspectIds(c).length <= 1)
                .forEach(c => {
                    if (criteria.findIndex(c2 => c.aspect_id === c2.aspect_id && c.function_id === c2.function_id) === -1) {
                        // filters interaction and device class, irrelevant for widget
                        c.interaction = '';
                        c.device_class_id = '';
                        criteria.push(c);
                    }
                });
            dg.criteria = criteria;
        });
        return deviceGroups;
    }

    getLocations(search: string, limit: number, offset: number) {
        return this.locationsService.getLocations({ search: search || undefined, limit, offset }).pipe(
            map(locations => ({ items: this.remember('Locations', locations.result), total: locations.total })));
    }

    setupDataSources(flags: DataSourceFlags): Observable<any> {
        const obs: Observable<any>[] = [];

        if (flags.showExportsAsSource) {
            // the selects load their pages themselves; the configured exports are refreshed here, because the
            // field options are built from them before the form is shown
            const configured = (this.dataSourceConfig()?.exports || []).map(e => e.id).filter(id => sourceClassFromId(id) === 'Exports');
            if (configured.length > 0) {
                obs.push(this.getExportsByIds(configured).pipe(catchError(() => of([]))));
            }
        }

        obs.push(this.functionsService.getFunctions('', 9999, 0, 'name', 'asc').pipe(map(functions => this.functions = functions.result)));

        return forkJoin(obs).pipe(defaultIfEmpty(true));
    }

    loadFieldOptions(selectedExports: (ChartsExportMeasurementDisplayModel | DeviceInstanceModel | DeviceGroupDisplayModel | LocationDisplayModel)[]) {
        /* Load available fields based on the choosen data source and set as options in the select-search */
        const observables: Observable<any>[] = [of(null)];
        (selectedExports || []).forEach((selectedElement: ChartsExportMeasurementDisplayModel | DeviceInstanceModel | DeviceGroupDisplayModel | LocationDisplayModel) => {
            if ((selectedElement as ChartsExportMeasurementDisplayModel).values !== undefined) { // is export
                observables.push(this.updateExportFields(selectedElement as ChartsExportMeasurementDisplayModel));
            } else if ((selectedElement as DeviceGroupDisplayModel)?.criteria !== undefined) { // is device group
                observables.push(this.updateGroupFields(selectedElement as DeviceGroupDisplayModel));
            } else if (selectedElement.id.startsWith('urn:infai:ses:location:')) {
                observables.push(this.updateLocationFields(selectedElement as LocationDisplayModel));
            } else {
                observables.push(this.updateDeviceFields(selectedElement as DeviceInstanceModel));
            }
        });

        return forkJoin(observables).pipe(
            map((results: any) => {
                const options: Map<string, ChartsExportVAxesModel[]> = new Map();
                results.forEach((result: any) => {
                    if (result != null) {
                        options.set(result.name, result.fieldOptions);
                    }
                });
                return options;
            }),
            catchError(err => {
                console.log('could not load field options');
                console.log(err);
                return throwError(() => err);
            })
        );
    }

    setDisplayName(dataSource: ChartsExportMeasurementDisplayModel | DeviceInstanceModel | LocationDisplayModel | DeviceGroupDisplayModel) {
        if (dataSource.display_name === undefined && 'name' in dataSource) {
            dataSource.display_name = dataSource?.name;
        }
        return dataSource;
    }

    /** The item of a selected id: the current selection first (its objects are the ones of the config), then what the selects delivered. */
    getExportById(id: string, sourceClass: string): DataSourceItem | null {
        return this.selectedExportsBySource.get(sourceClass)?.find(exp => exp.id === id)
            ?? this.knownBySource.get(sourceClass)?.get(id)
            ?? null;
    }

    updateCriteriaAndAspects(sourceClass: string) {
        const selectedDeviceGroups = this.selectedExportsBySource.get('Device Groups') as DeviceGroupDisplayModel[];
        if (sourceClass === 'Device Groups') {
            const aspectIds: string[] = [];
            const deviceClassIds: string[] = [];
            selectedDeviceGroups.forEach((deviceGroup: DeviceGroupDisplayModel) => {
                deviceGroup.criteria?.forEach(criteria => {
                    aspectIds.push(...criteriaAspectIds(criteria));
                    if (criteria.device_class_id !== '') deviceClassIds.push(criteria.device_class_id);
                });
            });
            this.deviceGroupsService.getAspectListByIds(aspectIds).subscribe(aspects => this.aspects = this.aspects.concat(aspects));
            this.deviceGroupsService.getDeviceClassListByIds(deviceClassIds).subscribe(deviceClasses => this.deviceClasses = this.deviceClasses.concat(deviceClasses));
        }
    }

    private updateDeviceTypes(deviceIds: string[]): Observable<{ device: DeviceInstanceModel, type: DeviceTypeModel }[]> {
        const obs: Observable<any>[] = [];
        deviceIds.forEach(deviceId => {
            obs.push(this.deviceInstancesService.getDeviceInstance(deviceId).pipe(switchMap(
                (device: any) => {
                    if (device !== null) {
                        if (!this.deviceTypes.has((device as DeviceInstanceModel).device_type_id)) {
                            return this.deviceTypeService.getDeviceType(device.device_type_id).pipe(map(dType => {
                                if (dType !== null) {
                                    this.deviceTypes.set((device as DeviceInstanceModel).device_type_id, dType);
                                    return { device: device, type: dType };
                                }
                                return null;
                            }));
                        } else {
                            return of({ device: device, type: this.deviceTypes.get((device as DeviceInstanceModel).device_type_id) });
                        }
                    } else {
                        return of(null);
                    }
                }
            )));
        });
        return forkJoin(obs).pipe(defaultIfEmpty([]));
    }
}
