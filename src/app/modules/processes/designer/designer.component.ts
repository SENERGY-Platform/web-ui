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

import { Component, OnDestroy, OnInit, ChangeDetectionStrategy, inject } from '@angular/core';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { createProcessModeler, exportDiagram } from './bpmn-js/bpmn-js';
import { UnsavedChanges } from './bpmn-js/unsaved-changes';
import { EditorDraft, editorDraftKey, keepBpmnDraft, offerDraft } from './bpmn-js/editor-draft';
import { DialogsService } from '../../../core/services/dialogs.service';
import { HttpClient } from '@angular/common/http';
import { BpmnElement, HistoricDataConfig, DurationResult, BpmnParameter, DesignerProcessModel } from './shared/designer.model';
import {
    DeviceTypeSelectionRefModel,
    DeviceTypeSelectionResultModel,
} from '../../metadata/device-types-overview/shared/device-type-selection.model';
import { DesignerDialogService } from './shared/designer-dialog.service';
import { DesignerHelperService } from './shared/designer-helper.service';
import { ProcessRepoService } from '../process-repo/shared/process-repo.service';
import { Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DesignerErrorModel } from './shared/designer-error.model';
import { DesignerSnackBarComponent } from './snack-bar/designer-snack-bar.component';
import { defaultIfEmpty } from 'rxjs/operators';
import { lastValueFrom } from 'rxjs';
import { ConditionalEventEditModel, ScriptEditModel } from './shared/designer-dialog.model';
import { defaultProcessIoDesignerConfig, ProcessIoDesignerConfig, ProcessIoDesignerInfo } from '../process-io/shared/process-io.model';
import { ProcessIncidentsConfig } from '../incidents/shared/process-incidents.model';
import { MetadataExistenceService } from '../../metadata/shared/metadata-existence.service';
import { MissingMetadataOverlays } from '../../metadata/shared/missing-metadata-overlays';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { PageHeaderComponent } from '../../../core/components/page-header/page-header.component';
import { SpinnerComponent } from '../../../core/components/spinner/spinner.component';
import { snackError, snackSuccess } from 'src/app/core/services/snack-bar-messages';

/** Model text shown in the IoT-Info table; parameter names and values come from the user's model. */
const escapeHtml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

@Component({
    selector: 'senergy-process-designer',
    templateUrl: './designer.component.html',
    styleUrls: ['./designer.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatButton, MatIcon, PageHeaderComponent, SpinnerComponent]
})
export class ProcessDesignerComponent implements OnInit, OnDestroy {
    private http = inject(HttpClient);
    private route = inject(ActivatedRoute);
    protected auth = inject(AuthorizationService);
    protected designerDialogService = inject(DesignerDialogService);
    protected designerService = inject(DesignerHelperService);
    protected processRepoService = inject(ProcessRepoService);
    private snackBar = inject(MatSnackBar);
    private location = inject(Location);
    private metadataExistenceService = inject(MetadataExistenceService);
    private dialogs = inject(DialogsService);

    modeler: any;
    id = '';
    ready = false;
    readonly unsaved = new UnsavedChanges();
    private draft?: EditorDraft<string>;
    private writeDraft: () => void = () => undefined;

    private missingMetadataOverlays: MissingMetadataOverlays;

    constructor() {
        this.missingMetadataOverlays = new MissingMetadataOverlays(this.metadataExistenceService);
    }

    ngOnDestroy() {
        this.missingMetadataOverlays.detach();
        // leaving inside the app means saved, or discarded after the guard asked
        this.draft?.clear();
    }

    ngOnInit() {
        // TODO: find better solution for appear / fade-in problem
        setTimeout(() => {
            const that = this;
            this.id = this.route.snapshot.paramMap.get('id') || '';

            this.modeler = createProcessModeler('#js-canvas', '#js-properties-panel');
            this.unsaved.attach(this.modeler);

            this.modeler.designerCallbacks = {
                getProcessIoConfigs: (callback: (config: ProcessIoDesignerConfig) => void) => {
                    callback(defaultProcessIoDesignerConfig);
                },
                openProcessIoDialog: (initialInfo: ProcessIoDesignerInfo, callback: (resultInfo: ProcessIoDesignerInfo,) => void) => {
                    that.designerDialogService
                        .openProcessIoDialog(initialInfo)
                        .subscribe((result: ProcessIoDesignerInfo | null) => {
                            if (result) {
                                callback(result);
                            }
                        });
                },
                editScript: (m: ScriptEditModel, element: BpmnElement, callback: (result: ScriptEditModel) => void) => {
                    const variables = that.designerService.getAvailableVariables(element);
                    that.designerDialogService.openScriptEditorDialog(m, variables).subscribe((result: ScriptEditModel | undefined) => {
                        if (result) {
                            callback(result);
                        }
                    });
                },
                editConditionalEvent: (m: ConditionalEventEditModel, callback: (result: ConditionalEventEditModel) => void) => {
                    that.designerDialogService
                        .openConditionalEventDialog(m)
                        .subscribe((result: ConditionalEventEditModel) => {
                            if (result) {
                                callback(result);
                            }
                        });
                },
                durationDialog: (initial: string): Promise<DurationResult> =>
                    new Promise((resolve, reject) => {
                        that.designerDialogService
                            .openDurationDialog(initial)
                            .toPromise()
                            .then((value) => {
                                if (value) {
                                    resolve(value);
                                } else {
                                    reject();
                                }
                            });
                    }),
                dateDialog: (initial: string): Promise<{ iso: string; text: string }> =>
                    new Promise((resolve, reject) => {
                        that.designerDialogService
                            .openDateTimeDialog(initial)
                            .toPromise()
                            .then((value) => {
                                if (value) {
                                    resolve(value);
                                } else {
                                    reject();
                                }
                            });
                    }),
                cycleDialog: (initial: string): Promise<{ cron: string; text: string }> =>
                    new Promise((resolve, reject) => {
                        that.designerDialogService
                            .openCycleDialog(initial)
                            .toPromise()
                            .then((value) => {
                                if (value) {
                                    resolve(value);
                                } else {
                                    reject();
                                }
                            });
                    }),
                editHistoricDataConfig(existingConfig: HistoricDataConfig, callback: (result: HistoricDataConfig) => void) {
                    that.designerDialogService.openHistoricDataConfigDialog(existingConfig, callback);
                },
                registerOutputs(outputs: any) {
                    console.log('WARNING: deprecated call to registerOutputs()', outputs);
                },
                getInfoHtml: (element: BpmnElement): string => that.getInfoHtml(element),
                editInput: (element: BpmnElement, callback: () => void) => {
                    that.designerDialogService.openEditInputDialog(element, callback);
                },
                editOutput: (outputs: BpmnParameter[], callback: () => void) => {
                    that.designerDialogService.openEditOutputDialog(outputs, callback);
                },
                findIotDeviceType: (
                    devicetypeService: DeviceTypeSelectionRefModel,
                    callback: (connectorInfo: DeviceTypeSelectionResultModel) => void,
                ) => {
                    that.designerDialogService
                        .openTaskConfigDialog(devicetypeService)
                        .subscribe((result: DeviceTypeSelectionResultModel) => {
                            if (result) {
                                callback(result);
                            }
                            this.designerService
                                .checkConstraints(this.modeler)
                                .pipe(defaultIfEmpty([]))
                                .subscribe((responses: DesignerErrorModel[][]) => {
                                    if (this.countErrors(responses) > 0) {
                                        this.showDeviceClassError(responses);
                                    }
                                });
                        });
                },
                configEmail: (to: string, subj: string, content: string, callback: (to_: string, subj_: string, content_: string) => void) => {
                    that.designerDialogService.openEmailConfigDialog(to, subj, content, callback);
                },
                configNotification: (
                    subj: string,
                    content: string,
                    duplicateWindow: number | null,
                    callback: (subj_: string, content_: string, duplicateWindow_: number | null) => void,
                ) => {
                    that.designerDialogService.openNotificationConfigDialog(subj, content, duplicateWindow, callback);
                },
                processIncident: (config: ProcessIncidentsConfig, callback: (result_: any) => void) => {
                    that.designerDialogService.openIncidentConfigDialog(config).subscribe((result: DeviceTypeSelectionResultModel) => {
                        if (result != null) {
                            callback(result);
                        }
                    });
                }
            };

            this.missingMetadataOverlays.attach(this.modeler);

            const pending = this.openDraft();
            const loaded = this.id === '' ? this.newProcessDiagram() : this.loadProcessDiagram(this.id);
            loaded.then(() => this.restoreDraft(pending));
            this.ready = true;
        }, 1000);
    }

    /** Resolves once the stored model is on the canvas, or could not be loaded. */
    loadProcessDiagram(id: string): Promise<void> {
        return new Promise((resolve) => {
            this.processRepoService.getProcessModel(id).subscribe((resp: DesignerProcessModel | null) => {
                if (resp === null) {
                    resolve();
                    return;
                }
                this.modeler.importXML(resp.bpmn_xml).catch(this.handleError).then(() => resolve());
            });
        });
    }

    /** Sets up the draft of this model and returns what an earlier page load of the tab left. Call before loading. */
    openDraft(): string | null {
        this.draft = new EditorDraft<string>(editorDraftKey(this.auth.getUserId(), 'process', this.id));
        this.writeDraft = keepBpmnDraft(this.modeler, this.unsaved, this.draft);
        return this.draft.read();
    }

    /** Offers the edits an earlier page load left on top of the loaded model, and keeps the draft from then on. */
    async restoreDraft(pending: string | null): Promise<void> {
        const draft = this.draft;
        if (draft === undefined) {
            return;
        }
        const restore = await lastValueFrom(offerDraft(this.dialogs, draft, pending));
        if (restore !== null) {
            await this.modeler.importXML(restore).catch(this.handleError);
            this.unsaved.markChanged();
        }
        draft.startWriting();
        if (restore !== null) {
            this.writeDraft();
        }
    }

    handleError(err: any) {
        if (err) {
            console.warn('Ups, error: ', err);
        }
    }

    newProcessDiagram(): Promise<void> {
        const url = '/assets/bpmn/initial.bpmn';
        return new Promise((resolve) => {
            this.http
                .get(url, {
                    headers: { observe: 'response' },
                    responseType: 'text',
                })
                .subscribe((x: any) => {
                    this.modeler.importXML(x).catch(this.handleError).then(() => resolve());
                }, (err: unknown) => {
                    this.handleError(err);
                    resolve();
                });
        });
    }

    getInfoHtml(element: BpmnElement): string {
        const outputs = this.designerService.getIncomingOutputs(element);
        const outputsInfo = this.getInfoHtmlTableRows(outputs);
        return `<table><tr><th>Variable</th><th>Orig-Ref</th></tr>${outputsInfo}</table>`;
    }

    /** The repository stores no name for a process model. */
    get title(): string {
        return this.id === '' ? 'New process model' : 'Process model';
    }

    save(): void {
        this.designerService
            .checkConstraints(this.modeler)
            .pipe(defaultIfEmpty([]))
            .subscribe((responses: DesignerErrorModel[][]) => {
                if (this.countErrors(responses) > 0) {
                    this.showDeviceClassError(responses);
                } else {
                    const snapshot = this.unsaved.snapshot();
                    exportDiagram(this.modeler).then(
                        ({ xml, svg }) => {
                            this.processRepoService.saveProcess(this.id, xml, svg).subscribe((saved) => {
                                if (saved === null) {
                                    snackError(this.snackBar, 'Error while saving the model!');
                                    return;
                                }
                                this.takeOverId(saved._id);
                                this.unsaved.markSaved(snapshot);
                                this.draft?.settle(this.unsaved, this.writeDraft);
                                snackSuccess(this.snackBar, 'Model saved.');
                            });
                        },
                        (err: Error) => snackError(this.snackBar, err.message),
                    );
                }
            });
    }

    /**
     * The repository assigns the id of a new model. Without taking it over, the page stays on the route for a
     * new model and every further save writes another one, instead of updating the one just created. The URL
     * is replaced rather than navigated to, so the diagram on the canvas stays as it is.
     */
    private takeOverId(savedId: string | undefined) {
        if (this.id !== '' || !savedId) {
            return;
        }
        this.id = savedId;
        this.draft?.moveTo(editorDraftKey(this.auth.getUserId(), 'process', savedId));
        this.location.replaceState('/processes/designer/' + savedId);
    }

    importBPMN(event: any): void {
        const file = event.target.files[0];
        if (file) {
            const fileReader = new FileReader();
            fileReader.onload = () => {
                this.modeler.importXML(fileReader.result).then(() => {
                    this.unsaved.markChanged();
                    this.writeDraft();
                }).catch(this.handleError);
                snackSuccess(this.snackBar, 'Import finished.');
            };
            fileReader.readAsText(file);
        } else {
            snackSuccess(this.snackBar, 'Failed to load file!');
        }
    }

    private getInfoHtmlTableRows(outputs: BpmnParameter[], index: number = 0): string {
        if (outputs.length > index) {
            const element: BpmnParameter = outputs[index];
            const rest: string = this.getInfoHtmlTableRows(outputs, index + 1);
            const name: string = escapeHtml(`${element.name}`);
            const value: string = escapeHtml(`${element.value}`);
            return `<tr><td>${name}</td><td>${value}</td></tr>${rest}`;
        } else {
            return '';
        }
    }

    private showDeviceClassError(errors: DesignerErrorModel[][]): void {
        this.snackBar.openFromComponent(DesignerSnackBarComponent, { duration: 5000, data: errors });
    }

    private countErrors(errors: DesignerErrorModel[][]): number {
        let errorCount = 0;
        errors.forEach((poolError: DesignerErrorModel[]) => {
            poolError.forEach((laneError: DesignerErrorModel) => {
                if (laneError.error) {
                    errorCount++;
                }
            });
        });
        return errorCount;
    }
}
