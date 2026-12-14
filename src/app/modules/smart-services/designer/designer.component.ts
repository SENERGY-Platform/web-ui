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

import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SmartServiceDesignsService } from '../designs/shared/designs.service';
import { createSmartServiceModeler } from './smart-service-modeler';
import { exportDiagram } from '../../processes/designer/bpmn-js/bpmn-js';
import { UnsavedChanges } from '../../processes/designer/bpmn-js/unsaved-changes';
import { EditorDraft, editorDraftKey, keepBpmnDraft, offerDraft } from '../../processes/designer/bpmn-js/editor-draft';
import { SmartServiceDesignModel } from '../designs/shared/design.model';
import { DialogsService } from '../../../core/services/dialogs.service';
import {
    SmartServiceInputsDescription, SmartServiceTaskDescription,
    SmartServiceTaskInputOutputDescription
} from './shared/designer.model';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { lastValueFrom } from 'rxjs';
import { EditSmartServiceTaskDialogComponent } from './dialog/edit-smart-service-task-dialog/edit-smart-service-task-dialog.component';
import { BpmnElement } from '../../processes/designer/shared/designer.model';
import { EditSmartServiceInputDialogComponent } from './dialog/edit-smart-service-input-dialog/edit-smart-service-input-dialog.component';
import {
    EditSmartServiceJsonExtractionDialogComponent
} from './dialog/edit-smart-service-json-extraction-dialog/edit-smart-service-json-extraction-dialog.component';
import { SmartServiceReleasesService } from '../releases/shared/release.service';
import { SmartServiceExtendedReleaseModel } from '../releases/shared/release.model';
import { openReleaseDesignDialog } from '../releases/dialog/release-design-dialog/release-design-dialog.component';
import { ScriptEditModel } from '../../processes/designer/shared/designer-dialog.model';
import { DesignerDialogService } from '../../processes/designer/shared/designer-dialog.service';
import { DesignerHelperService } from '../../processes/designer/shared/designer-helper.service';
import { MetadataExistenceService } from '../../metadata/shared/metadata-existence.service';
import { MissingMetadataOverlays } from '../../metadata/shared/missing-metadata-overlays';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { PageHeaderComponent } from '../../../core/components/page-header/page-header.component';
import { SpinnerComponent } from '../../../core/components/spinner/spinner.component';
import { snackError, snackSuccess } from 'src/app/core/services/snack-bar-messages';
import { DialogSize, dialogSize } from '../../../core/dialog-size';

/**
 * Config of the designer's own dialogs. Without a size Material caps a dialog at 560px, narrower than their fields;
 * the task dialog holds forms and code editors side by side and gets the widest size.
 */
export function designerDialogConfig(size: DialogSize, data: unknown): MatDialogConfig {
    const dialogConfig = new MatDialogConfig();
    Object.assign(dialogConfig, dialogSize(size));
    dialogConfig.disableClose = false;
    dialogConfig.data = data;
    return dialogConfig;
}

@Component({
    selector: 'senergy-smart-service-designer',
    templateUrl: './designer.component.html',
    styleUrls: ['./designer.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatButton, MatIcon, PageHeaderComponent, SpinnerComponent]
})
export class SmartServiceDesignerComponent implements OnInit, OnDestroy {
    private http = inject(HttpClient);
    private route = inject(ActivatedRoute);
    protected auth = inject(AuthorizationService);
    protected designsService = inject(SmartServiceDesignsService);
    protected releaseService = inject(SmartServiceReleasesService);
    private snackBar = inject(MatSnackBar);
    private dialogService = inject(DialogsService);
    private router = inject(Router);
    private dialog = inject(MatDialog);
    protected designerService = inject(DesignerHelperService);
    protected designerDialogService = inject(DesignerDialogService);
    private metadataExistenceService = inject(MetadataExistenceService);

    modeler: any;
    id = '';
    releaseId = '';
    ready = false;
    name = '';
    description = '';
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
        setTimeout(() => {
            const dialog = this.dialog;
            const that = this;
            this.id = this.route.snapshot.paramMap.get('id') || '';
            this.releaseId =this.route.snapshot.paramMap.get('releaseId') || '';

            this.modeler = createSmartServiceModeler('#js-canvas', '#js-properties-panel');
            this.unsaved.attach(this.modeler);

            this.modeler.designerCallbacks = {
                openTaskEditDialog(initInfo: SmartServiceTaskDescription, element: BpmnElement, callback: (info: SmartServiceTaskDescription) => void ) {
                    const dialogConfig = designerDialogConfig('xl', { info: initInfo, element });
                    const editDialogRef = dialog.open(EditSmartServiceTaskDialogComponent, dialogConfig);
                    editDialogRef.afterClosed().subscribe((value: SmartServiceTaskDescription) => {
                        if (value) {
                            callback(value);
                        }
                    });
                },

                openExtractJsonFieldsDialog(initInfo: SmartServiceTaskInputOutputDescription, element: BpmnElement, callback: (info: SmartServiceTaskInputOutputDescription) => void ) {
                    const dialogConfig = designerDialogConfig('l', { info: initInfo, element });
                    const editDialogRef = dialog.open(EditSmartServiceJsonExtractionDialogComponent, dialogConfig);
                    editDialogRef.afterClosed().subscribe((value: SmartServiceTaskInputOutputDescription) => {
                        if (value) {
                            callback(value);
                        }
                    });
                },

                /*
                 * Sequence flow conditions and the other camunda script fields, which
                 * decide which way a smart service proceeds. The dialog is the process
                 * designer's -- same panel field, same engine -- and the available
                 * variables come from the same flow walk, which only relies on the
                 * camunda inputOutput shape that both designers use.
                 */
                editScript: (m: ScriptEditModel, element: BpmnElement, callback: (result: ScriptEditModel) => void) => {
                    const variables = that.designerService.getAvailableVariables(element);
                    that.designerDialogService.openScriptEditorDialog(m, variables).subscribe((result: ScriptEditModel | undefined) => {
                        if (result) {
                            callback(result);
                        }
                    });
                },

                openSmartServiceInputsEditDialog(info: SmartServiceInputsDescription, element: BpmnElement, callback: (info2: SmartServiceInputsDescription) => void ) {
                    const dialogConfig = designerDialogConfig('l', { info, element });
                    const editDialogRef = dialog.open(EditSmartServiceInputDialogComponent, dialogConfig);
                    editDialogRef.afterClosed().subscribe((value: SmartServiceInputsDescription) => {
                        if (value) {
                            callback(value);
                        }
                    });
                }
            };

            this.missingMetadataOverlays.attach(this.modeler);

            const pending = this.openDraft();
            let loaded: Promise<void>;
            if (this.releaseId !== '') {
                loaded = this.loadReleaseDiagram(this.releaseId);
            } else if (this.id !== '') {
                loaded = this.loadDesignDiagram(this.id);
            } else {
                loaded = this.newDesignDiagram();
            }
            loaded.then(() => this.restoreDraft(pending));
            this.ready = true;
        }, 1000);
    }

    get title(): string {
        if (this.name) {
            return this.name;
        }
        return this.id === '' && this.releaseId === '' ? 'New smart service' : 'Smart service';
    }

    get backLabel(): string {
        return this.releaseId === '' ? 'Smart service designs' : 'Smart service releases';
    }

    get backLink(): string {
        return this.releaseId === '' ? '/smart-services/designs' : '/smart-services/releases';
    }

    /** Resolves once the stored design is on the canvas, or could not be loaded. */
    loadDesignDiagram(id: string): Promise<void> {
        return new Promise((resolve) => {
            this.designsService.getDesign(id).subscribe((resp: SmartServiceDesignModel | null) => {
                if (resp === null) {
                    resolve();
                    return;
                }
                this.name = resp.name;
                this.description = resp.description;
                this.modeler.importXML(resp.bpmn_xml).catch(this.handleError).then(() => resolve());
            });
        });
    }

    /** Resolves once the release is on the canvas, or could not be loaded. */
    loadReleaseDiagram(id: string): Promise<void> {
        return new Promise((resolve) => {
            this.releaseService.getExtendedRelease(id).subscribe((resp: SmartServiceExtendedReleaseModel | null) => {
                if (resp === null) {
                    resolve();
                    return;
                }
                this.name = resp.name;
                this.description = resp.description;
                this.modeler.importXML(resp.bpmn_xml).catch(this.handleError).then(() => resolve());
            });
        });
    }

    /** Sets up the draft of this design or release and returns what an earlier page load of the tab left. Call before loading. */
    openDraft(): string | null {
        const key = this.releaseId !== ''
            ? editorDraftKey(this.auth.getUserId(), 'smart-service-release', this.releaseId)
            : editorDraftKey(this.auth.getUserId(), 'smart-service', this.id);
        this.draft = new EditorDraft<string>(key);
        this.writeDraft = keepBpmnDraft(this.modeler, this.unsaved, this.draft);
        return this.draft.read();
    }

    /** Offers the edits an earlier page load left on top of the loaded model, and keeps the draft from then on. */
    async restoreDraft(pending: string | null): Promise<void> {
        const draft = this.draft;
        if (draft === undefined) {
            return;
        }
        const restore = await lastValueFrom(offerDraft(this.dialogService, draft, pending));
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

    newDesignDiagram(): Promise<void> {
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

    saveAndRelease(): void {
        this.saveThen((design: SmartServiceDesignModel | null) => {
            if (design) {
                snackSuccess(this.snackBar, 'Model saved.');
                this.releaseDesign(design, ()=>{
                    if(this.id === '') {
                        this.router.navigate(['/smart-services/designer/'+design.id]);
                    }
                });
            }
        });
    }

    save(): void {
        this.saveThen((design: SmartServiceDesignModel | null) => {
            if (design) {
                snackSuccess(this.snackBar, 'Model saved.');
                if(this.id === '') {
                    this.router.navigate(['/smart-services/designer/'+design.id]);
                }
            }
        });
    }

    saveThen(then: ((design: SmartServiceDesignModel | null) => void)): void {
        const snapshot = this.unsaved.snapshot();
        exportDiagram(this.modeler).then(
            ({ xml, svg }) => {
                this.dialogService.openInputDialog('Design Name and Description', {name: this.name, description: this.description}, ['name'])
                    .afterClosed()
                    .subscribe((result: {[key: string]: string} | null | undefined) => {
                        if(result){
                            this.name = result.name;
                            this.description = result.description;
                            const model = { id: this.id, svg_xml: svg, bpmn_xml: xml, name: result.name, description: result.description, user_id: '' };
                            this.designsService.saveDesign(model).subscribe((design) => {
                                if (design) {
                                    this.unsaved.markSaved(snapshot);
                                    this.draft?.settle(this.unsaved, this.writeDraft);
                                }
                                then(design);
                            });
                        }
                    });
            },
            (err: Error) => snackError(this.snackBar, err.message),
        );
    }

    releaseDesign(design: SmartServiceDesignModel, then: () => void): void {
        openReleaseDesignDialog(this.dialog, design)
            .subscribe((result) => {
                if (result) {
                    this.releaseService.createRelease(result).subscribe(value => {
                        if(value) {
                            snackSuccess(this.snackBar, 'Release created.');
                        } else {
                            snackError(this.snackBar, 'Error while creating a release !');
                        }
                        then();
                    });
                } else {
                    then();
                }
            });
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
}
