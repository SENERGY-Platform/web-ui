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

import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { DialogsService } from '../../../core/services/dialogs.service';
import { DesignerDialogService } from '../../processes/designer/shared/designer-dialog.service';
import { DesignerHelperService } from '../../processes/designer/shared/designer-helper.service';
import { MetadataExistenceService } from '../../metadata/shared/metadata-existence.service';
import { SmartServiceDesignsService } from '../designs/shared/designs.service';
import { SmartServiceReleasesService } from '../releases/shared/release.service';
import { SmartServiceDesignerComponent, designerDialogConfig } from './designer.component';
import { ReleaseDesignDialogComponent } from '../releases/dialog/release-design-dialog/release-design-dialog.component';
import { createSmartServiceModeler } from './smart-service-modeler';
import { fetchText, mountModeler, MountedModeler, until } from '../../../../testing/bpmn-modeler';
import { clearEditorDrafts } from '../../../../testing/editor-drafts';
import { EditorDraft, editorDraftKey } from '../../processes/designer/bpmn-js/editor-draft';
import { DIALOG_WIDTHS } from '../../../core/dialog-size';

/* Runs the component's own load and save code against the real modeler, see the process designer spec. */
describe('SmartServiceDesignerComponent load and save', () => {
    let mounted: MountedModeler;
    let component: SmartServiceDesignerComponent;
    let saveDesign: jasmine.Spy;
    let createRelease: jasmine.Spy;
    let navigate: jasmine.Spy;
    let openInputDialog: jasmine.Spy;
    let openDialog: jasmine.Spy;
    let snackBar: jasmine.SpyObj<any>;
    let xml: string;

    beforeEach(async () => {
        xml = await fetchText('/bpmn-fixtures/smart-service/params.bpmn');
        mounted = mountModeler(createSmartServiceModeler);
        saveDesign = jasmine.createSpy('saveDesign').and.returnValue(of({ id: 'design-1' }));
        snackBar = jasmine.createSpyObj('MatSnackBar', ['open']);
        createRelease = jasmine.createSpy('createRelease').and.returnValue(of({}));
        navigate = jasmine.createSpy('navigate');
        openInputDialog = jasmine.createSpy('openInputDialog').and.returnValue({ afterClosed: () => of({ name: 'Params 2', description: 'saved' }) });
        const designsService = { saveDesign, getDesign: () => of({ bpmn_xml: xml, name: 'Params', description: 'all parameters' }) };
        const releaseService = {
            createRelease,
            getExtendedRelease: () => of({ bpmn_xml: xml, name: 'Released', description: 'a release' }),
        };
        const dialogService = { openInputDialog };
        openDialog = jasmine.createSpy('open').and.returnValue({
            afterClosed: () => of({ design_id: 'design-1', name: 'Release 1', description: 'released', update_of: 'release-0' }),
        });
        TestBed.configureTestingModule({
            providers: [
                { provide: HttpClient, useValue: {} },
                { provide: ActivatedRoute, useValue: {} },
                { provide: AuthorizationService, useValue: {} },
                { provide: SmartServiceDesignsService, useValue: designsService },
                { provide: SmartServiceReleasesService, useValue: releaseService },
                { provide: MatSnackBar, useValue: snackBar },
                { provide: DialogsService, useValue: dialogService },
                { provide: Router, useValue: { navigate } },
                { provide: MatDialog, useValue: { open: openDialog } },
                { provide: DesignerHelperService, useValue: {} },
                { provide: DesignerDialogService, useValue: {} },
                { provide: MetadataExistenceService, useValue: {} },
            ],
        });
        component = TestBed.runInInjectionContext(() => new SmartServiceDesignerComponent());
        component.modeler = mounted.modeler;
        component.unsaved.attach(mounted.modeler);
        component.id = 'design-1';
    });

    afterEach(() => mounted.destroy());

    const element = (id: string) => mounted.modeler.get('elementRegistry').get(id);

    it('loads the stored design into the modeler', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));
        expect(component.name).toBe('Params');
    });

    it('saves the XML and the SVG preview of the design', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));
        const then = jasmine.createSpy('then');

        component.saveThen(then);
        await until(() => saveDesign.calls.count() > 0);

        const model = saveDesign.calls.mostRecent().args[0];
        expect(model.id).toBe('design-1');
        expect(model.name).toBe('Params 2');
        expect(model.bpmn_xml).toContain('<camunda:formField id="device"');
        expect(model.svg_xml).toContain('<svg');
        expect(then).toHaveBeenCalledWith({ id: 'design-1' });
    });

    it('sends the design with exactly these fields', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));

        component.save();
        await until(() => saveDesign.calls.count() > 0);

        const model = saveDesign.calls.mostRecent().args[0];
        expect(Object.keys(model).sort()).toEqual(['bpmn_xml', 'description', 'id', 'name', 'svg_xml', 'user_id']);
        expect(model.description).toBe('saved');
        expect(model.user_id).toBe('');
        expect(openInputDialog).toHaveBeenCalledWith('Design Name and Description', { name: 'Params', description: 'all parameters' }, ['name']);
        expect(navigate).not.toHaveBeenCalled();
    });

    it('saves a design without an id as a new one and opens it', async () => {
        component.id = '';
        saveDesign.and.returnValue(of({ id: 'new-1' }));
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));

        component.save();
        await until(() => navigate.calls.count() > 0);

        expect(saveDesign.calls.mostRecent().args[0].id).toBe('');
        expect(navigate).toHaveBeenCalledWith(['/smart-services/designer/new-1']);
    });

    it('releases the saved design with the name and description from the release dialog', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));

        component.saveAndRelease();
        await until(() => createRelease.calls.count() > 0);

        expect(saveDesign.calls.count()).toBe(1);
        expect(openDialog).toHaveBeenCalledOnceWith(ReleaseDesignDialogComponent, jasmine.objectContaining({ data: { design: { id: 'design-1' } } }));
        expect(createRelease).toHaveBeenCalledOnceWith({ design_id: 'design-1', name: 'Release 1', description: 'released', update_of: 'release-0' });
        expect(navigate).not.toHaveBeenCalled();
    });

    it('opens a newly saved design after the release dialog, also when no release is created', async () => {
        component.id = '';
        saveDesign.and.returnValue(of({ id: 'new-1', name: 'Params 2', description: 'saved' }));
        openDialog.and.returnValue({ afterClosed: () => of(null) });
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));

        component.saveAndRelease();
        await until(() => navigate.calls.count() > 0);

        expect(createRelease).not.toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith(['/smart-services/designer/new-1']);
    });

    it('saves a release opened in the designer as a new design', async () => {
        component.id = '';
        component.releaseId = 'release-1';
        component.loadReleaseDiagram('release-1');
        await until(() => !!element('StartEvent_1'));
        expect(component.name).toBe('Released');

        component.save();
        await until(() => saveDesign.calls.count() > 0);

        const model = saveDesign.calls.mostRecent().args[0];
        expect(model.id).toBe('');
        expect(model.name).toBe('Params 2');
    });

    it('titles an unnamed design as new, a loaded one by its name, and links back to the list it belongs to', async () => {
        component.id = '';
        expect(component.title).toBe('New smart service');
        expect(component.backLink).toBe('/smart-services/designs');

        component.id = 'design-1';
        expect(component.title).toBe('Smart service');
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));
        expect(component.title).toBe('Params');

        component.releaseId = 'release-1';
        expect(component.backLink).toBe('/smart-services/releases');
    });

    it('is unsaved after an edit and saved again once the design is stored, not when storing failed', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));
        expect(component.unsaved.dirty).toBeFalse();
        mounted.modeler.get('modeling').updateProperties(element('StartEvent_1'), { name: 'renamed' });
        expect(component.unsaved.dirty).toBeTrue();

        saveDesign.and.returnValue(of(null));
        component.save();
        await until(() => saveDesign.calls.count() > 0);
        expect(component.unsaved.dirty).toBeTrue();

        saveDesign.and.returnValue(of({ id: 'design-1' }));
        component.save();
        await until(() => saveDesign.calls.count() > 1);
        expect(component.unsaved.dirty).toBeFalse();
    });

    it('reports an export error instead of saving', async () => {
        component.loadDesignDiagram('design-1');
        await until(() => !!element('StartEvent_1'));
        mounted.modeler.saveSVG = () => Promise.reject(new Error('broken'));

        component.saveThen(() => {});
        await until(() => snackBar.open.calls.count() > 0);

        expect(snackBar.open).toHaveBeenCalledWith('Error SVG! Error: broken', 'close', { panelClass: 'snack-bar-error' });
        expect(saveDesign).not.toHaveBeenCalled();
    });
});

// Without a size Material caps a dialog at 560px, which left the task dialog small and let the fields of the
// json extraction and input dialogs stick out of it
describe('SmartServiceDesignerComponent dialogs', () => {
    it('open with the given width, within narrow screens', () => {
        const config = designerDialogConfig('xl', { info: 'x' });
        expect(config.width).toBe(DIALOG_WIDTHS.xl);
        expect(config.maxWidth).toBe('95vw');
        expect(config.data).toEqual({ info: 'x' });
    });
});

/* SNRGY-3355, see the process designer spec: a second component stands for the page after the login redirect. */
describe('SmartServiceDesignerComponent draft across a page load', () => {
    let xml: string;
    let mounts: MountedModeler[];

    beforeEach(async () => {
        clearEditorDrafts();
        xml = await fetchText('/bpmn-fixtures/smart-service/params.bpmn');
        mounts = [];
    });

    afterEach(() => {
        mounts.forEach((mounted) => mounted.destroy());
        clearEditorDrafts();
    });

    function openPage(ids: { id?: string; releaseId?: string }, restore?: boolean) {
        const mounted = mountModeler(createSmartServiceModeler);
        mounts.push(mounted);
        const saveDesign = jasmine.createSpy('saveDesign').and.returnValue(of({ id: 'design-1' }));
        const openConfirmDialog = jasmine.createSpy('openConfirmDialog').and.returnValue({ afterClosed: () => of(restore) });
        const openInputDialog = jasmine.createSpy('openInputDialog').and.returnValue({ afterClosed: () => of({ name: 'Params', description: '' }) });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: HttpClient, useValue: {} },
                { provide: ActivatedRoute, useValue: {} },
                { provide: AuthorizationService, useValue: { getUserId: () => 'user-1' } },
                { provide: SmartServiceDesignsService, useValue: { saveDesign, getDesign: () => of({ bpmn_xml: xml, name: 'Params', description: '' }) } },
                { provide: SmartServiceReleasesService, useValue: { getExtendedRelease: () => of({ bpmn_xml: xml, name: 'Released', description: '' }) } },
                { provide: MatSnackBar, useValue: jasmine.createSpyObj('MatSnackBar', ['open']) },
                { provide: DialogsService, useValue: { openInputDialog, openConfirmDialog } },
                { provide: Router, useValue: { navigate: jasmine.createSpy('navigate') } },
                { provide: MatDialog, useValue: {} },
                { provide: DesignerHelperService, useValue: {} },
                { provide: DesignerDialogService, useValue: {} },
                { provide: MetadataExistenceService, useValue: {} },
            ],
        });
        const component = TestBed.runInInjectionContext(() => new SmartServiceDesignerComponent());
        component.modeler = mounted.modeler;
        component.unsaved.attach(mounted.modeler);
        component.id = ids.id ?? '';
        component.releaseId = ids.releaseId ?? '';
        return { component, mounted, saveDesign, openConfirmDialog };
    }

    /** The order ngOnInit follows: read the draft, load the stored design or release, then offer the draft. */
    async function load(page: ReturnType<typeof openPage>) {
        const pending = page.component.openDraft();
        await (page.component.releaseId !== ''
            ? page.component.loadReleaseDiagram(page.component.releaseId)
            : page.component.loadDesignDiagram(page.component.id));
        await page.component.restoreDraft(pending);
    }

    const start = (mounted: MountedModeler) => mounted.modeler.get('elementRegistry').get('StartEvent_1');
    const rename = (mounted: MountedModeler, name: string) => mounted.modeler.get('modeling').updateProperties(start(mounted), { name });

    it('offers the edits of a design after the page was loaded anew, and saves them', async () => {
        const stored = () => new EditorDraft<string>(editorDraftKey('user-1', 'smart-service', 'design-1')).read();
        const before = openPage({ id: 'design-1' });
        await load(before);
        rename(before.mounted, 'edited before the login');
        await until(() => stored()?.includes('name="edited before the login"') === true);

        const after = openPage({ id: 'design-1' }, true);
        await load(after);

        expect(after.openConfirmDialog).toHaveBeenCalledTimes(1);
        expect(start(after.mounted).businessObject.name).toBe('edited before the login');

        after.component.save();
        await until(() => after.saveDesign.calls.count() > 0);
        expect(after.saveDesign.calls.mostRecent().args[0].bpmn_xml).toContain('name="edited before the login"');
        expect(stored()).toBeNull();
    });

    it('keeps the draft of a release apart from the design of the same id', async () => {
        const before = openPage({ releaseId: 'design-1' });
        await load(before);
        rename(before.mounted, 'edited release');
        await until(() => new EditorDraft<string>(editorDraftKey('user-1', 'smart-service-release', 'design-1')).read() !== null);

        const design = openPage({ id: 'design-1' }, true);
        await load(design);

        expect(design.openConfirmDialog).not.toHaveBeenCalled();
        expect(start(design.mounted).businessObject.name).not.toBe('edited release');
    });
});
