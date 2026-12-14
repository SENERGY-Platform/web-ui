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

import { Component, AfterViewInit, OnDestroy, ViewChild, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import {IOModel, OperatorModel} from '../operator-repo/shared/operator.model';
import {FlowRepoService} from '../flow-repo/shared/flow-repo.service';
import {ActivatedRoute, Router} from '@angular/router';
import {OperatorRepoService} from '../operator-repo/shared/operator-repo.service';
import {FlowModel} from '../flow-repo/shared/flow.model';
import {DiagramEditorComponent} from '../diagram-editor/diagram-editor.component';
import {MatSnackBar} from '@angular/material/snack-bar';
import {DialogData, FlowUpdateDialogComponent} from './update-dialog/flow-update-dialog.component';
import {MatDialog} from '@angular/material/dialog';
import {CellModel, DiagramModel} from '../diagram-editor/shared/diagram.model';
import { SpinnerComponent } from '../../../core/components/spinner/spinner.component';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatErrorMessagesDirective } from '../../../core/directives/matError.directive';
import { MatTooltip } from '@angular/material/tooltip';
import { MatButton, MatIconButton } from '@angular/material/button';
import { DatePipe } from '@angular/common';
import { PageHeaderComponent } from '../../../core/components/page-header/page-header.component';
import { FormSectionComponent } from '../../../core/components/form-section/form-section.component';
import { UnsavedChanges } from '../../processes/designer/bpmn-js/unsaved-changes';
import { EditorDraft, editorDraftKey, offerDraft } from '../../processes/designer/bpmn-js/editor-draft';
import { DialogsService } from '../../../core/services/dialogs.service';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { lastValueFrom } from 'rxjs';
import { snackSuccess } from 'src/app/core/services/snack-bar-messages';
import { dialogSize } from '../../../core/dialog-size';
import {newerVersionLabel, portNames, resolveVersionData} from '../operator-repo/shared/operator-version';
import {OperatorVersionDialogComponent, OperatorVersionDialogResult} from './version-dialog/operator-version-dialog.component';

type NodeSource = Pick<OperatorModel, 'image' | 'inputs' | 'outputs' | 'config_values'>;

/** What a draft keeps of a flow: the graph as the editor holds it, and the fields of the form. */
interface FlowDraft {
    name: string;
    description: string | undefined;
    model: DiagramModel;
}

@Component({
    selector: 'senergy-flow-designer',
    templateUrl: './flow-designer.component.html',
    styleUrls: ['./flow-designer.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [SpinnerComponent, MatIcon, MatFormField, MatLabel, MatInput, FormsModule, MatError, MatErrorMessagesDirective, DiagramEditorComponent, MatTooltip, MatButton, MatIconButton, DatePipe, PageHeaderComponent, FormSectionComponent]
})
export class FlowDesignerComponent implements AfterViewInit, OnDestroy {
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private operatorRepoService = inject(OperatorRepoService);
    private flowRepoService = inject(FlowRepoService);
    snackBar = inject(MatSnackBar);
    dialog = inject(MatDialog);
    private changeDetectorRef = inject(ChangeDetectorRef);
    private dialogs = inject(DialogsService);
    private auth = inject(AuthorizationService);


    @ViewChild(DiagramEditorComponent, {static: false}) diagram!: DiagramEditorComponent;

    operators: OperatorModel[] = [];
    ready = false;
    // The diagram editor measures its wrapper in its own ngAfterViewInit, so the page may only be hidden after that.
    viewInitialized = false;
    flow = {} as FlowModel;
    readonly unsaved = new UnsavedChanges();
    private draft?: EditorDraft<FlowDraft>;

    get title(): string {
        if (this.flow._id === undefined && this.route.snapshot.paramMap.get('id') === null) {
            return 'New flow';
        }
        return this.flow.name || 'Flow';
    }

    ngAfterViewInit() {
        this.operatorRepoService.getAllOperators().subscribe((ops: {
            operators: OperatorModel[]
        }) => {
            this.operators = ops.operators;
            const id = this.route.snapshot.paramMap.get('id');
            const pending = this.openDraft(id ?? '');
            if (id !== null) {
                this.flowRepoService.getFlow(id).subscribe((resp: FlowModel | null) => {
                    if (resp === null) {
                        this.restoreDraft(pending);
                        return;
                    }
                    this.flow = resp;
                    this.showFlow(resp.model).then(() => this.restoreDraft(pending));
                });
            } else {
                this.restoreDraft(pending);
            }
            this.ready = true;
        });
        this.viewInitialized = true;
        this.changeDetectorRef.detectChanges();
    }

    ngOnDestroy() {
        // leaving inside the app means saved, or discarded after the guard asked
        this.draft?.clear();
    }

    /** Puts the cells of a stored flow or a draft on the canvas, refreshing nodes whose operator changed meanwhile. */
    private showFlow(model: DiagramModel): Promise<void> {
        const elements = [] as any [];
        const dialogPromises: Promise<any>[] = [];
        for (const cell of model.cells) {
            if (cell.type === 'link') {
                elements.push(this.diagram.prepareLink(cell.source, cell.target));
            } else if (cell.type === 'senergy.NodeElement') {
                const operator = this.getOperator(cell.operatorId);
                if (!operator) {
                    console.error(`Operator mit ID ${cell.operatorId} nicht gefunden.`);
                    continue;
                }
                const pin = cell.operatorVersion || undefined;
                // A pinned node is refreshed from its pinned version, an unpinned one from the operator itself.
                let source: NodeSource | undefined = operator;
                if (pin !== undefined) {
                    source = resolveVersionData(operator, pin);
                    if (source === undefined) {
                        // Saving a pin the operator no longer lists is rejected by the flow repo.
                        this.snackBar.open(
                            `Version ${pin} of operator "${cell.name}" no longer exists, the node was left unchanged; saving will fail until another version is chosen`,
                            'OK',
                        );
                        this.addNodeToElements(cell, elements);
                        continue;
                    }
                }
                if (cell.version !== operator?.version && (pin === undefined || this.nodeDiffers(cell, source))) {
                    const operatorsUpdated = {} as DialogData;
                    console.log('operator version changed:' + cell.version + '!==' + operator?.version);
                    operatorsUpdated.oldOperator = cell;
                    operatorsUpdated.newOperator = {
                        type: 'senergy.NodeElement',
                        inPorts: this.getPortNames(source.inputs),
                        outPorts: this.getPortNames(source.outputs),
                        config: source.config_values,
                        name: operator.name,
                        image: source.image,
                        operatorId: operator._id,
                        deploymentType: operator.deploymentType,
                        version: operator.version,
                    } as CellModel;
                    const dialogPromise = new Promise<void>((resolve) => {
                        const dialogRef = this.dialog.open(FlowUpdateDialogComponent, {
                            ...dialogSize('l'),
                            data: operatorsUpdated
                        });

                        dialogRef.afterClosed().subscribe(_ => {
                            cell.inPorts = this.getPortNames(source.inputs);
                            cell.outPorts = this.getPortNames(source.outputs);
                            cell.config = source.config_values;
                            cell.version = operator.version;
                            this.addNodeToElements(cell, elements);
                            resolve();
                        });
                    });
                    dialogPromises.push(dialogPromise);
                } else {
                    if (pin !== undefined) {
                        // The revision moved but the pinned version did not change: nothing to confirm.
                        cell.version = operator.version;
                    }
                    this.addNodeToElements(cell, elements);
                }
            }
        }
        return Promise.all(dialogPromises).then(() => {
            this.diagram.addElementsToGraph(elements);
            this.unsaved.markClean();
            // Nodes refreshed from a newer operator version differ from what the repository holds.
            if (dialogPromises.length > 0) {
                this.unsaved.markChanged();
            }
        });
    }

    /** An edit of the graph or of the form. */
    changed() {
        this.unsaved.markChanged();
        this.writeDraft();
    }

    /** Sets up the draft of this flow and returns what an earlier page load of the tab left. Call before loading. */
    openDraft(id: string): FlowDraft | null {
        this.draft = new EditorDraft<FlowDraft>(editorDraftKey(this.auth.getUserId(), 'flow', id));
        return this.draft.read();
    }

    /** Offers the edits an earlier page load left in place of the loaded flow, and keeps the draft from then on. */
    async restoreDraft(pending: FlowDraft | null): Promise<void> {
        const draft = this.draft;
        if (draft === undefined) {
            return;
        }
        const restore = await lastValueFrom(offerDraft(this.dialogs, draft, pending));
        if (restore !== null) {
            this.flow.name = restore.name;
            this.flow.description = restore.description;
            this.diagram.clearGraph();
            await this.showFlow(restore.model);
            this.unsaved.markChanged();
        }
        draft.startWriting();
        if (restore !== null) {
            this.writeDraft();
        }
    }

    private writeDraft() {
        if (this.unsaved.dirty) {
            this.draft?.write({ name: this.flow.name, description: this.flow.description, model: this.diagram.getGraph() });
        }
    }

    private addNodeToElements(cell: any, elements: any[]) {
        if (cell.deploymentType === 'local') {
            elements.push(this.createNode('local', cell));
        } else {
            elements.push(this.createNode('cloud', cell));
        }
    }

    public addNode(operator: OperatorModel) {
        if (operator.inputs == null) {
            operator.inputs = [] as IOModel[];
        }
        if (operator.outputs == null) {
            operator.outputs = [] as IOModel[];
        }
        if (operator.config_values == null) {
            operator.config_values = [] as IOModel[];
        }
        if (
            operator.name !== undefined &&
            operator.image !== undefined &&
            operator._id !== undefined
        ) {
            switch (operator.deploymentType) {
                case 'local':
                    this.diagram.addNode(
                        'local',
                        operator.name,
                        operator.image,
                        this.getPortNames(operator.inputs),
                        this.getPortNames(operator.outputs),
                        operator.config_values,
                        operator._id,
                        operator.version
                    );
                    break;
                default:
                    this.diagram.addNode(
                        'cloud',
                        operator.name,
                        operator.image,
                        this.getPortNames(operator.inputs),
                        this.getPortNames(operator.outputs),
                        operator.config_values,
                        operator._id,
                        operator.version
                    );
                    break;
            }
        } else {
            snackSuccess(this.snackBar, 'Could not add operator');
        }
    }

    private getPortNames(inputs: IOModel[] | undefined): string[] {
        return portNames(inputs);
    }

    private nodeDiffers(cell: CellModel, source: NodeSource): boolean {
        // The flow repo omits empty ports and the type of a config entry, so both sides are normalised before comparing.
        const normalised = (inPorts: string[] | undefined, outPorts: string[] | undefined, config: IOModel[] | undefined) =>
            JSON.stringify([inPorts ?? [], outPorts ?? [], (config ?? []).map(entry => ({name: entry.name, type: entry.type ?? ''}))]);
        return normalised(cell.inPorts, cell.outPorts, cell.config) !==
            normalised(this.getPortNames(source.inputs), this.getPortNames(source.outputs), source.config_values);
    }

    private createNode(type: 'local' | 'cloud' | '', cell: CellModel) {
        const operator = this.getOperator(cell.operatorId);
        return this.diagram.createNode(
            type,
            cell.name,
            cell.image,
            cell.inPorts,
            cell.outPorts,
            cell.config,
            cell.operatorId,
            cell.version,
            cell.position,
            cell.id,
            cell.operatorVersion || undefined,
            operator === null ? undefined : newerVersionLabel(operator, cell.operatorVersion),
        );
    }

    /** A second click of a double click on the Version button lands on the backdrop of the dialog the first one opened. */
    private static readonly BACKDROP_GRACE_MS = 500;
    private versionDialogOpen = false;

    public openVersionDialog(nodeId: string) {
        if (this.versionDialogOpen) {
            return;
        }
        const node = this.diagram.getNodeInfo(nodeId);
        const operator = node === undefined ? null : this.getOperator(node.operatorId);
        if (node === undefined || operator === null) {
            return;
        }
        if (operator.versions === undefined || operator.versions.length === 0) {
            snackSuccess(this.snackBar, 'This operator has no versions');
            return;
        }
        this.versionDialogOpen = true;
        const openedAt = Date.now();
        const dialogRef = this.dialog.open(OperatorVersionDialogComponent, {
            data: {node, operator},
            minWidth: '700px',
            disableClose: true,
        });
        dialogRef.backdropClick().subscribe(() => {
            if (Date.now() - openedAt >= FlowDesignerComponent.BACKDROP_GRACE_MS) {
                dialogRef.close();
            }
        });
        dialogRef.keydownEvents().subscribe((event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                dialogRef.close();
            }
        });
        dialogRef.afterClosed().subscribe((result: OperatorVersionDialogResult | undefined) => {
            this.versionDialogOpen = false;
            if (result === undefined) {
                return;
            }
            this.diagram.applyNodeVersion(nodeId, {
                ...result,
                newerVersion: newerVersionLabel(operator, result.operatorVersion),
                version: operator.version,
            });
        });
    }

    public saveModel() {
        const svg = this.diagram.paperService.getPaper().svg.cloneNode(true) as SVGElement;
        this.flow.image = this.createSVGFromModel(svg);
        this.flow.model = this.diagram.getGraph();
        const isNewFlow = this.flow._id === undefined;
        const flow = Object.assign({}, this.flow);
        const snapshot = this.unsaved.snapshot();
        this.flowRepoService.saveFlow(flow).subscribe(resp => {
            if (resp == null) {
                return;
            }
            this.unsaved.markSaved(snapshot);
            this.draft?.settle(this.unsaved, () => this.writeDraft());
            snackSuccess(this.snackBar, 'Flow saved');
            // Only the create response carries the id of the new flow. Keeping it
            // makes every following save update that flow instead of creating another one.
            const id = resp.body?._id;
            if (isNewFlow && id !== undefined) {
                this.flow._id = id;
                this.router.navigate(['/data/designer', id]);
            }
        });
    }

    createSVGFromModel(svg: SVGElement): string {
        let source = '';
        const serializer = new XMLSerializer();

        // Get minimal coordinates to include everything + some space at the sides
        const box = (document.getElementsByClassName('joint-cells-layer')[0] as any).getBBox();
        const viewbox = [box.x - 10, box.y, box.width + 20, box.height];

        const tags = ['text', 'g', 'circle', 'rect', 'tspan', 'path'];
        const classes = [
            'link-tools',
            'marker-vertices',
            'marker-arrowhead',
            'marker-arrowhead-group-target',
            'marker-arrowhead-group',
            'marker-arrowheads',
        ];
        // @joint/core draws the grid, its stylesheet and hovered link tools into the paper SVG and positions it absolutely; the image never had any of that
        svg.querySelectorAll('style, .joint-grid-layer, .joint-tools').forEach((node) => node.remove());
        svg.querySelectorAll('.joint-vertices-path').forEach((node) => node.classList.remove('joint-vertices-path'));
        svg.style.removeProperty('position');
        svg.style.removeProperty('inset');
        this.removeSVGNodesByClassNames(svg, tags, classes);
        this.removeSVGAttributesByTagNames(svg, tags);
        source = serializer.serializeToString(svg);
        if (!source.match(/^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/)) {
            source = source.replace(
                /^<svg/,
                '<svg xmlns="http://www.w3.org/2000/svg" viewbox="' +
                viewbox[0] +
                ' ' +
                viewbox[1] +
                ' ' +
                viewbox[2] +
                ' ' +
                viewbox[3] +
                '"',
            );
        } else {
            source = source.replace(
                /^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/,
                '<svg xmlns="http://www.w3.org/2000/svg" viewbox="' +
                viewbox[0] +
                ' ' +
                viewbox[1] +
                ' ' +
                viewbox[2] +
                ' ' +
                viewbox[3] +
                '"',
            );
        }

        source = source.replace('joint-element', '');
        source = source.replace(/class="joint-layers" transform=".*?"/, 'class="joint-layers"');

        source = '<?xml version="1.0" standalone="no"?>\r\n' + source;
        return source;
    }

    scaleContentToFit() {
        this.diagram.paperService.getPaper().transformToFitContent();
    }

    private removeSVGNodesByClassNames(svg: SVGElement, tags: string[], classes: string[]) {
        tags.forEach((tag) => {
            const elements = svg.getElementsByTagName(tag) as any;
            for (const element of elements) {
                classes.forEach((cl: string) => {
                    if (element.classList.contains(cl)) {
                        element.remove();
                    }
                });
            }
        });
    }

    private removeSVGAttributesByTagNames(svg: SVGElement, tags: string[]) {
        tags.forEach((tag) => {
            const elements = svg.getElementsByTagName(tag) as HTMLCollectionOf<any> as any;
            for (const element of elements) {
                element.removeAttribute('magnet');
                element.removeAttribute('cursor');
                element.removeAttribute('event');
                element.removeAttribute('pointer-events');
                element.removeAttribute('port');
                element.removeAttribute('port-group');
                element.removeAttribute('joint-selector');
            }
        });
    }

    private getOperator(id: string): OperatorModel | null {
        return this.operators.find(op => op._id === id) ?? null;
    }
}
