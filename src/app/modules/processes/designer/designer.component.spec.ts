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

import { Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { AuthorizationService } from '../../../core/services/authorization.service';
import { MetadataExistenceService } from '../../metadata/shared/metadata-existence.service';
import { ProcessRepoService } from '../process-repo/shared/process-repo.service';
import { DesignerDialogService } from './shared/designer-dialog.service';
import { DesignerHelperService } from './shared/designer-helper.service';
import { ProcessDesignerComponent } from './designer.component';
import { createProcessModeler } from './bpmn-js/bpmn-js';
import { fetchText, importXml, mountModeler, MountedModeler, panelSettled, until } from '../../../../testing/bpmn-modeler';
import { clearEditorDrafts } from '../../../../testing/editor-drafts';
import { DialogsService } from '../../../core/services/dialogs.service';
import { EditorDraft, editorDraftKey } from './bpmn-js/editor-draft';

// Only the services a test passes in are used; the other injected dependencies are empty stubs.
const buildDesigner = (stubs: { designerService?: unknown; processRepoService?: unknown; snackBar?: unknown; location?: unknown; auth?: unknown; dialogs?: unknown }): ProcessDesignerComponent => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: HttpClient, useValue: {} },
            { provide: ActivatedRoute, useValue: {} },
            { provide: AuthorizationService, useValue: stubs.auth ?? {} },
            { provide: DesignerDialogService, useValue: {} },
            { provide: DesignerHelperService, useValue: stubs.designerService ?? {} },
            { provide: ProcessRepoService, useValue: stubs.processRepoService ?? {} },
            { provide: MatSnackBar, useValue: stubs.snackBar ?? {} },
            { provide: MetadataExistenceService, useValue: {} },
            { provide: Location, useValue: stubs.location ?? { replaceState: () => undefined } },
            ...(stubs.dialogs ? [{ provide: DialogsService, useValue: stubs.dialogs }] : []),
        ],
    });
    return TestBed.runInInjectionContext(() => new ProcessDesignerComponent());
};

/*
 * Runs the component's own load and save code against the real modeler: bpmn-js 18 ignores the
 * callbacks bpmn-js 4 took, so a leftover callback call would load or save nothing, silently.
 */
describe('ProcessDesignerComponent load and save', () => {
    let mounted: MountedModeler;
    let component: ProcessDesignerComponent;
    let saveProcess: jasmine.Spy;
    let snackBar: jasmine.SpyObj<any>;
    let replaceState: jasmine.Spy;
    let xml: string;

    beforeEach(async () => {
        xml = await fetchText('/bpmn-fixtures/process/senergy_all_attributes.bpmn');
        mounted = mountModeler(createProcessModeler);
        saveProcess = jasmine.createSpy('saveProcess').and.returnValue(of({}));
        snackBar = jasmine.createSpyObj('MatSnackBar', ['open', 'openFromComponent']);
        const processRepoService = { saveProcess, getProcessModel: () => of({ bpmn_xml: xml }) };
        const designerService = { checkConstraints: () => of([]) };
        replaceState = jasmine.createSpy('replaceState');
        component = buildDesigner({ designerService, processRepoService, snackBar, location: { replaceState } });
        component.modeler = mounted.modeler;
        component.id = 'model-1';
    });

    afterEach(() => mounted.destroy());

    const element = (id: string) => mounted.modeler.get('elementRegistry').get(id);

    it('loads the stored model into the modeler', async () => {
        component.loadProcessDiagram('model-1');
        await until(() => !!element('Task_device'));
        expect(element('Task_device').businessObject.get('senergy:order')).toBe('1');
    });

    it('saves the XML and the SVG preview of the model', async () => {
        component.loadProcessDiagram('model-1');
        await until(() => !!element('Task_device'));

        component.save();
        await until(() => saveProcess.calls.count() > 0);

        const [id, savedXml, svg] = saveProcess.calls.mostRecent().args;
        expect(id).toBe('model-1');
        expect(savedXml).toContain('<bpmn:definitions');
        expect(savedXml).toContain('senergy:aspects="urn:infai:ses:aspect:air,urn:infai:ses:aspect:water"');
        expect(svg).toContain('<svg');
        expect(snackBar.open).toHaveBeenCalledWith('Model saved.', undefined, { duration: 2000 });
    });

    it('sends a model without an id as a new model', async () => {
        component.id = '';
        component.loadProcessDiagram('model-1');
        await until(() => !!element('Task_device'));

        component.save();
        await until(() => saveProcess.calls.count() > 0);

        expect(saveProcess.calls.mostRecent().args[0]).toBe('');
        expect(saveProcess.calls.count()).toBe(1);
    });

    it('takes over the id the repository gave a new model, so a second save updates it', async () => {
        saveProcess.and.returnValue(of({ _id: 'model-new' }));
        component.id = '';
        component.loadProcessDiagram('model-1');
        await until(() => !!element('Task_device'));

        component.save();
        await until(() => saveProcess.calls.count() > 0);

        expect(saveProcess.calls.mostRecent().args[0]).toBe('');
        expect(replaceState).toHaveBeenCalledWith('/processes/designer/model-new');
        expect(component.id).toBe('model-new');

        component.save();
        await until(() => saveProcess.calls.count() > 1);

        expect(saveProcess.calls.mostRecent().args[0]).toBe('model-new');
    });

    it('reports an error and not success when the model could not be saved', async () => {
        saveProcess.and.returnValue(of(null));
        component.loadProcessDiagram('model-1');
        await until(() => !!element('Task_device'));

        component.save();
        await until(() => snackBar.open.calls.count() > 0);

        expect(snackBar.open).toHaveBeenCalledWith('Error while saving the model!', 'close', { panelClass: 'snack-bar-error' });
        expect(snackBar.open).not.toHaveBeenCalledWith('Model saved.', undefined, jasmine.anything());
    });

    it('reports an export error instead of saving', async () => {
        mounted.modeler.saveXML = () => Promise.reject(new Error('broken'));

        component.save();
        await until(() => snackBar.open.calls.count() > 0);

        expect(snackBar.open).toHaveBeenCalledWith('Error XML! Error: broken', 'close', { panelClass: 'snack-bar-error' });
        expect(saveProcess).not.toHaveBeenCalled();
    });
});

describe('ProcessDesignerComponent IoT-Info', () => {
    const malicious = '<img src=x onerror="window.__senergyXss = true">';
    let outputs: any[];
    let component: ProcessDesignerComponent;

    beforeEach(() => {
        outputs = [];
        const designerService = { getIncomingOutputs: () => outputs };
        component = buildDesigner({ designerService });
        (window as any).__senergyXss = undefined;
    });

    it('lists the incoming variables as before', () => {
        outputs = [{ name: 'temperature', value: '${result}' }, { name: 'lat' }];
        expect(component.getInfoHtml({} as any)).toBe(
            '<table><tr><th>Variable</th><th>Orig-Ref</th></tr><tr><td>temperature</td><td>${result}</td></tr><tr><td>lat</td><td>undefined</td></tr></table>',
        );
    });

    it('shows markup in a variable name or value as text', async () => {
        outputs = [{ name: malicious, value: malicious }];
        let panel: HTMLElement | undefined;
        const mounted = mountModeler((canvas, panelNode) => {
            panel = panelNode;
            return createProcessModeler(canvas, panelNode);
        });
        try {
            mounted.modeler.designerCallbacks = { getInfoHtml: (element: any) => component.getInfoHtml(element) };
            await importXml(mounted.modeler, await fetchText('/bpmn-fixtures/process/writers.bpmn'));
            mounted.modeler.get('selection').select(mounted.modeler.get('elementRegistry').get('Task_1'));
            await panelSettled();

            const info = panel!.querySelector('[data-entry-id="iot-extern-device-variable-list"]') as HTMLElement;
            expect(info.querySelector('img')).toBeNull();
            expect(info.querySelectorAll('td')[0].textContent).toBe(malicious);
            expect(info.querySelectorAll('td')[1].textContent).toBe(malicious);
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect((window as any).__senergyXss).toBeUndefined();
        } finally {
            mounted.destroy();
        }
    });
});

describe('ProcessDesignerComponent page state', () => {
    it('titles a model without an id as new and one with an id as a process model', () => {
        const component = buildDesigner({});

        expect(component.title).toBe('New process model');
        component.id = 'model-1';
        expect(component.title).toBe('Process model');
    });

    it('is not unsaved before an edit, unsaved with one, and saved again after the save', async () => {
        const xml = await fetchText('/bpmn-fixtures/process/senergy_all_attributes.bpmn');
        const mounted = mountModeler(createProcessModeler);
        try {
            const saveProcess = jasmine.createSpy('saveProcess').and.returnValue(of({}));
            const snackBar = jasmine.createSpyObj('MatSnackBar', ['open']);
            const component = buildDesigner({ designerService: { checkConstraints: () => of([]) }, processRepoService: { saveProcess }, snackBar });
            component.modeler = mounted.modeler;
            component.unsaved.attach(mounted.modeler);
            await importXml(mounted.modeler, xml);
            expect(component.unsaved.dirty).toBeFalse();

            mounted.modeler.get('modeling').updateProperties(mounted.modeler.get('elementRegistry').get('Task_device'), { name: 'renamed' });
            expect(component.unsaved.dirty).toBeTrue();

            saveProcess.and.returnValue(of(null));
            component.save();
            await until(() => snackBar.open.calls.count() > 0);
            expect(component.unsaved.dirty).toBeTrue();

            snackBar.open.calls.reset();
            saveProcess.and.returnValue(of({}));
            component.save();
            await until(() => snackBar.open.calls.count() > 0);
            expect(component.unsaved.dirty).toBeFalse();
        } finally {
            mounted.destroy();
        }
    });
});

/*
 * SNRGY-3355: the designer sends no request while one edits, so the refresh token can expire meanwhile. On the save,
 * keycloak-js then sends the whole page to the login and the app starts anew with the stored model. A second
 * component on a second modeler stands for the page after that round trip; the first one is not destroyed, as the
 * redirect gives Angular no chance to.
 */
describe('ProcessDesignerComponent draft across a page load', () => {
    const storedDraft = () => new EditorDraft<string>(editorDraftKey('user-1', 'process', 'model-1')).read();
    let xml: string;
    let mounts: MountedModeler[];

    beforeEach(async () => {
        clearEditorDrafts();
        xml = await fetchText('/bpmn-fixtures/process/senergy_all_attributes.bpmn');
        mounts = [];
    });

    afterEach(() => {
        mounts.forEach((mounted) => mounted.destroy());
        clearEditorDrafts();
    });

    function openPage(restore?: boolean) {
        const mounted = mountModeler(createProcessModeler);
        mounts.push(mounted);
        const openConfirmDialog = jasmine.createSpy('openConfirmDialog').and.returnValue({ afterClosed: () => of(restore) });
        const saveProcess = jasmine.createSpy('saveProcess').and.returnValue(of({}));
        const component = buildDesigner({
            designerService: { checkConstraints: () => of([]) },
            processRepoService: { saveProcess, getProcessModel: () => of({ bpmn_xml: xml }) },
            snackBar: jasmine.createSpyObj('MatSnackBar', ['open']),
            auth: { getUserId: () => 'user-1' },
            dialogs: { openConfirmDialog },
        });
        component.modeler = mounted.modeler;
        component.id = 'model-1';
        component.unsaved.attach(mounted.modeler);
        return { component, mounted, openConfirmDialog, saveProcess };
    }

    /** The order ngOnInit follows: read the draft, load the stored model, then offer the draft. */
    async function load(page: ReturnType<typeof openPage>) {
        const pending = page.component.openDraft();
        await page.component.loadProcessDiagram('model-1');
        await page.component.restoreDraft(pending);
    }

    const task = (mounted: MountedModeler) => mounted.modeler.get('elementRegistry').get('Task_device');
    const rename = (mounted: MountedModeler, name: string) => mounted.modeler.get('modeling').updateProperties(task(mounted), { name });

    async function editAndLoseThePage() {
        const before = openPage();
        await load(before);
        expect(before.openConfirmDialog).not.toHaveBeenCalled();
        rename(before.mounted, 'edited before the login');
        await until(() => storedDraft()?.includes('name="edited before the login"') === true);
    }

    it('offers the edits after the page was loaded anew, and saves them', async () => {
        await editAndLoseThePage();

        const after = openPage(true);
        await load(after);

        expect(after.openConfirmDialog).toHaveBeenCalledTimes(1);
        expect(task(after.mounted).businessObject.name).toBe('edited before the login');
        expect(after.component.unsaved.dirty).toBeTrue();

        after.component.save();
        await until(() => after.saveProcess.calls.count() > 0);
        expect(after.saveProcess.calls.mostRecent().args[1]).toContain('name="edited before the login"');
        expect(after.component.unsaved.dirty).toBeFalse();
        expect(storedDraft()).toBeNull();
    });

    it('shows the stored model and drops the edits when they are not restored', async () => {
        await editAndLoseThePage();

        const after = openPage(false);
        await load(after);

        expect(task(after.mounted).businessObject.name).not.toBe('edited before the login');
        expect(after.component.unsaved.dirty).toBeFalse();
        expect(storedDraft()).toBeNull();
    });

    it('keeps the draft up to date with edits made after the restore', async () => {
        await editAndLoseThePage();

        const after = openPage(true);
        await load(after);
        rename(after.mounted, 'edited after the login');

        await until(() => storedDraft()?.includes('name="edited after the login"') === true);
    });

    it('leaves no draft when the page is left inside the app', async () => {
        const page = openPage();
        await load(page);
        rename(page.mounted, 'discarded');
        await until(() => storedDraft() !== null);

        page.component.ngOnDestroy();

        expect(storedDraft()).toBeNull();
    });
});
