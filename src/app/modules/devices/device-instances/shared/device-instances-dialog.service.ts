/*
 * Copyright 2020 InfAI (CC SES)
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
import { DeviceInstanceModel, DeviceInstanceWithDeviceTypeModel } from './device-instances.model';
import { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { DeviceInstancesServiceDialogComponent, ValueConversion, ValueMeta } from '../dialogs/device-instances-service-dialog.component';
import {
    contentVariableAspectIds,
    DeviceTypeAspectNodeModel, DeviceTypeCharacteristicsModel,
    DeviceTypeFunctionModel,
    DeviceTypeModel,
    DeviceTypeProtocolModel
} from '../../../metadata/device-types-overview/shared/device-type.model';
import { DeviceTypeService } from '../../../metadata/device-types-overview/shared/device-type.service';
import { ConceptsService } from '../../../metadata/concepts/shared/concepts.service';
import { ConceptsCharacteristicsModel } from '../../../metadata/concepts/shared/concepts-characteristics.model';
import { DeviceInstancesEditDialogComponent } from '../dialogs/device-instances-edit-dialog.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DeviceInstancesService } from './device-instances.service';
import { DeviceInstancesSelectDialogComponent } from '../dialogs/device-instances-select-dialog.component';
import { forkJoin, Observable, of } from 'rxjs';
import { LastValuesRequestElementTimescaleModel } from '../../../../widgets/shared/export-data.model';
import { map, concatMap, switchMap } from 'rxjs/operators';
import { DeviceInstancesReplaceDialogComponent } from '../dialogs/device-instances-replace-dialog/device-instances-replace-dialog.component';
import { snackError, snackSuccess } from 'src/app/core/services/snack-bar-messages';
import { dialogSize } from '../../../../core/dialog-size';
import { environment } from '../../../../../environments/environment';
import { ResponsiveService } from '../../../../core/services/responsive.service';
import { DeviceInstancesMeterReadingDialogComponent, MeterReadingDialogData } from '../dialogs/device-instances-meter-reading-dialog.component';
import { MeterReadingService } from './meter-reading.service';

@Injectable({
    providedIn: 'root',
})
export class DeviceInstancesDialogService {
    private dialog = inject(MatDialog);
    private deviceTypeService = inject(DeviceTypeService);
    private snackBar = inject(MatSnackBar);
    private deviceInstancesService = inject(DeviceInstancesService);
    private conceptsService = inject(ConceptsService);
    private meterReadingService = inject(MeterReadingService);
    private responsiveService = inject(ResponsiveService);


    openDeviceSelectDialog(): Observable<string[] | null | undefined> {
        const dialogConfig = new MatDialogConfig();
        Object.assign(dialogConfig, dialogSize('m'));
        dialogConfig.disableClose = false;
        const editDialogRef = this.dialog.open(DeviceInstancesSelectDialogComponent, dialogConfig);
        return editDialogRef.afterClosed();
    }

    /** `onEdit` runs when the user chooses Edit in the dialog; the Edit action exists only when it is given. */
    openDeviceServiceDialog(device: DeviceInstanceModel, onEdit?: () => void): void {
        const obs: Observable<any>[] = [];
        const deviceTypeId = device.device_type_id;
        const deviceId = device.id;
        obs.push(this.deviceTypeService.getMeasuringFunctions());
        obs.push(this.deviceTypeService.getAspectNodesWithMeasuringFunction());
        obs.push(this.deviceTypeService.getLeafCharacteristics());
        obs.push(this.deviceTypeService.getDeviceType(deviceTypeId));
        // the protocols name the segments of a live event; without a broker URL nothing decodes events, so none are loaded
        obs.push(environment.deviceEventsMqttUrl ? this.deviceTypeService.getProtocols(1000, 0, 'name', 'asc') : of([]));

        forkJoin(obs).subscribe((results) => {
            const functions: DeviceTypeFunctionModel[] = results[0]; // forkJoin preserves order
            const aspects: DeviceTypeAspectNodeModel[] = results[1];
            const characteristics: DeviceTypeCharacteristicsModel[] = results[2];
            const deviceType: DeviceTypeModel | null = results[3];
            const protocols: DeviceTypeProtocolModel[] = results[4];

            const lastValueElements: LastValuesRequestElementTimescaleModel[] = [];
            const serviceOutputCounts: number[] = [];
            const descriptions: string[][] = [];
            const units: string[][] = [];
            const valueMeta: ValueMeta[][] = [];
            const conversionSources: (ConversionSource | undefined)[][] = [];
            const outputPaths: string[][][] = [];
            deviceType?.services.forEach((service, serviceIndex) => {
                serviceOutputCounts[serviceIndex] = 0;
                const serviceDescriptions: string[] = [];
                const serviceUnits: string[] = [];
                const serviceMeta: ValueMeta[] = [];
                const serviceSources: (ConversionSource | undefined)[] = [];
                const serviceOutputPaths: string[][] = [];
                service.outputs?.forEach(output => {
                    const paths = this.deviceTypeService.getValuePathsAndContentVariables(output.content_variable);
                    serviceOutputPaths.push(paths.map(p => p.path));
                    paths.forEach((path) => {
                        lastValueElements.push({
                            deviceId,
                            serviceId: service.id,
                            columnName: path.path,
                        });
                        let description = '';
                        const aspectIds = contentVariableAspectIds(path.contentVariable);
                        if (aspectIds.length > 0 && paths.filter(p => p.contentVariable.function_id === path.contentVariable.function_id).length > 1) {
                            description += aspectIds.map(id => aspects.find(a => a.id === id)?.name).join(', ');
                        }
                        if (path.contentVariable.function_id !== undefined && path.contentVariable.function_id.length > 0) {
                            if (description.length > 0) {
                                description += ', ';
                            }
                            description += functions.find(a => a.id === path.contentVariable.function_id)?.display_name;
                        }
                        if (path.contentVariable.characteristic_id !== undefined && path.contentVariable.characteristic_id.length > 0) {
                            if (description.length > 0) {
                                description += ', ';
                            }
                            description += characteristics.find(a => a.id === path.contentVariable.characteristic_id)?.name;
                        }
                        serviceDescriptions.push(description);
                        const fn = functions.find(f => f.id === path.contentVariable.function_id && !!f.id);
                        const characteristicName = characteristics.find(a => a.id === path.contentVariable.characteristic_id && !!a.id)?.name ?? '';
                        serviceMeta.push({
                            hasAspect: aspectIds.length > 0,
                            aspectName: aspectIds.map(id => aspects.find(a => a.id === id)?.name).filter(n => !!n).join(', '),
                            characteristicName,
                            functionName: (fn?.display_name || fn?.name || '').replace(/^Get-/, ''),
                            isTimestamp: characteristicName.startsWith('Timestamp'),
                        });
                        serviceUnits.push(characteristics.find(a => a.id === path.contentVariable.characteristic_id && !!a.id)?.display_unit ?? '');
                        const characteristicId = path.contentVariable.characteristic_id;
                        serviceSources.push(characteristicId && fn?.concept_id ? { from: characteristicId, conceptId: fn.concept_id } : undefined);
                        if (serviceOutputCounts.length <= serviceIndex) {
                            serviceOutputCounts.push(0);
                        }
                        serviceOutputCounts[serviceIndex]++;
                    });
                });
                descriptions.push(serviceDescriptions);
                units.push(serviceUnits);
                valueMeta.push(serviceMeta);
                conversionSources.push(serviceSources);
                outputPaths.push(serviceOutputPaths);
            });
            // forkJoin([]) never emits, so the concepts are asked for only when a function has one
            const conceptIds = [...new Set(conversionSources.flat().map(s => s?.conceptId).filter((id): id is string => !!id))];
            const concepts$: Observable<ConceptsCharacteristicsModel[]> = conceptIds.length > 0
                ? this.conceptsService.getConceptsWithCharacteristics({ ids: conceptIds, limit: conceptIds.length }).pipe(map(res => res.result))
                : of([]);
            concepts$.subscribe(concepts => {
                const dialogConfig = new MatDialogConfig();
                dialogConfig.disableClose = false;
                Object.assign(dialogConfig, dialogSize('xl'));
                if (deviceType) {
                    dialogConfig.data = {
                        device,
                        services: deviceType.services,
                        lastValueElements,
                        deviceType,
                        serviceOutputCounts,
                        descriptions,
                        units,
                        valueMeta,
                        conversions: valueConversions(conversionSources, concepts),
                        protocols: protocols.filter(p => deviceType.services.some(service => service.protocol_id === p.id)),
                        outputPaths,
                        canEdit: onEdit !== undefined,
                    };
                }
                this.dialog.open(DeviceInstancesServiceDialogComponent, dialogConfig).afterClosed().subscribe(result => {
                    if (result === 'edit') {
                        onEdit?.();
                    }
                });
            });
        });
    }

    /**
     * Opens the dialog that sets the reading of a meter. Emits true once that dialog was closed, false when none was
     * opened because the device has no settable reading or the user may not send it commands; both tell the user.
     */
    openMeterReadingDialog(device: DeviceInstanceModel): Observable<boolean> {
        if (!device.permissions?.execute) {
            snackError(this.snackBar, 'You may not send commands to this device.');
            return of(false);
        }
        return this.meterReadingService.settersOfType(device.device_type_id).pipe(
            switchMap(setters => {
                if (setters.length === 0) {
                    snackError(this.snackBar, 'This device has no meter reading that can be set.');
                    return of(false);
                }
                const dialogConfig = new MatDialogConfig<MeterReadingDialogData>();
                dialogConfig.disableClose = false;
                dialogConfig.data = { device, setters };
                if (this.responsiveService.getActiveMqAlias() === 'xs') {
                    Object.assign(dialogConfig, { width: '100vw', maxWidth: '100vw', height: '100%', maxHeight: '100vh' });
                } else {
                    Object.assign(dialogConfig, dialogSize('s'));
                }
                return this.dialog.open(DeviceInstancesMeterReadingDialogComponent, dialogConfig).afterClosed().pipe(map(() => true));
            }),
        );
    }

    openDeviceEditDialog(device: DeviceInstanceModel, userHasUpdateAuthorization: boolean, userHasUpdateDisplayNameAuthorization: boolean, userHasUpdateAttributesAuthorization: boolean, setSpinnerState?: (state: boolean) => void) {
        const dialogConfig = new MatDialogConfig();
        dialogConfig.minWidth = '80vw';
        dialogConfig.disableClose = false;
        dialogConfig.data = {
            device: JSON.parse(JSON.stringify(device)), // create copy of object
            userHasUpdateAttributesAuthorization,
            userHasUpdateDisplayNameAuthorization,
            localIdIsEditable: true,
            readOnly: !userHasUpdateDisplayNameAuthorization && !userHasUpdateAttributesAuthorization,
        };

        const editDialogRef = this.dialog.open(DeviceInstancesEditDialogComponent, dialogConfig);

        return editDialogRef.afterClosed().pipe(
            concatMap((newDevice: DeviceInstanceModel) => {
                const obs: Observable<any> [] = [];
                // Display Name is an attribute, so if someone got attribute authorization, display name is also allowed
                if (newDevice !== undefined && userHasUpdateAuthorization) {
                    if (setSpinnerState) {
                        setSpinnerState(true);
                    }
                    obs.push(this.deviceInstancesService.updateDeviceInstance(newDevice));
                }else {
                    if (newDevice !== undefined && newDevice.attributes !== undefined && userHasUpdateAttributesAuthorization) {
                        if (setSpinnerState) {
                            setSpinnerState(true);
                        }
                        obs.push(this.deviceInstancesService.updateDeviceInstanceAttributes(device.id, newDevice.attributes));
                    }

                    if (newDevice !== undefined && newDevice.display_name != null && userHasUpdateDisplayNameAuthorization && !userHasUpdateAttributesAuthorization) {
                        if (setSpinnerState) {
                            setSpinnerState(true);
                        }
                        obs.push(this.deviceInstancesService.updateDeviceInstanceDisplayName(device.id, newDevice.display_name));
                    }
                }
                return forkJoin(obs).pipe(
                    map((resp) => {
                        const errorOccured =resp.some(item=> item === null);

                        if(setSpinnerState) {
                            setSpinnerState(false);
                        }
                        if(errorOccured) {
                            snackError(this.snackBar, 'Error while updating the device instance!');
                            return device;
                        }
                        snackSuccess(this.snackBar, 'Device instance updated successfully.');
                        return newDevice;
                    })
                );
            })
        );
    }

    openDeviceCreateDialog(deviceType?: DeviceTypeModel, device?: DeviceInstanceModel): void {
        const dialogConfig = new MatDialogConfig();
        dialogConfig.disableClose = false;
        dialogConfig.minWidth = '80vw';
        if (device === undefined) {
            device = {device_type: JSON.parse(JSON.stringify(deviceType))} as DeviceInstanceWithDeviceTypeModel;
        } else {
            device = JSON.parse(JSON.stringify(device)) as DeviceInstanceModel;
            device.id = '';
        }
        dialogConfig.data = {
            device,
            userHasUpdateAttributesAuthorization: true,
            userHasUpdateDisplayNameAuthorization: true,
            action: 'Create',
            localIdIsEditable: true
        };

        const editDialogRef = this.dialog.open(DeviceInstancesEditDialogComponent, dialogConfig);

        editDialogRef.afterClosed().subscribe((deviceOut: DeviceInstanceWithDeviceTypeModel) => {
            if (deviceOut !== undefined) {
                deviceOut.device_type_id = deviceType?.id || device.device_type_id;
                this.deviceInstancesService
                    .saveDeviceInstance(deviceOut)
                    .subscribe((deviceResp: DeviceInstanceModel | null) => {
                        if (deviceResp === null) {
                            snackError(this.snackBar, 'Error while saving the device instance!');
                        } else {
                            snackSuccess(this.snackBar, 'Device instance saved successfully.');
                        }
                    });
            }
        });
    }

    openDeviceReplaceDialog(device: DeviceInstanceModel): MatDialogRef<DeviceInstancesReplaceDialogComponent> {
        const dialogConfig = new MatDialogConfig();
        dialogConfig.disableClose = false;
        dialogConfig.data = {
            device,
        };

        return this.dialog.open(DeviceInstancesReplaceDialogComponent, dialogConfig);
    }
}

/** The characteristic a value arrives in and the concept of its function, which says what the value is measured as. */
export interface ConversionSource {
    from: string;
    conceptId: string;
}

/**
 * Per output path, the conversion to the base characteristic of its function's concept; undefined where the value
 * already has that characteristic or the concept is unknown.
 */
export function valueConversions(sources: (ConversionSource | undefined)[][], concepts: ConceptsCharacteristicsModel[]): (ValueConversion | undefined)[][] {
    return sources.map(service => service.map(source => {
        const concept = concepts.find(c => c.id === source?.conceptId);
        if (source === undefined || !concept?.base_characteristic_id || concept.base_characteristic_id === source.from) {
            return undefined;
        }
        return {
            from: source.from,
            to: concept.base_characteristic_id,
            extensions: concept.conversions ?? [],
            unit: concept.characteristics.find(c => c.id === concept.base_characteristic_id)?.display_unit ?? '',
        };
    }));
}
