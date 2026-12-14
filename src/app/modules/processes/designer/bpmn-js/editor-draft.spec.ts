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

import { lastValueFrom, of } from 'rxjs';
import { DialogsService } from '../../../../core/services/dialogs.service';
import { fetchText, importXml, mountModeler, MountedModeler, until } from '../../../../../testing/bpmn-modeler';
import { clearEditorDrafts } from '../../../../../testing/editor-drafts';
import { createProcessModeler } from './bpmn-js';
import { DRAFT_TEXT, DRAFT_TITLE, EditorDraft, editorDraftKey, keepBpmnDraft, offerDraft } from './editor-draft';
import { UnsavedChanges } from './unsaved-changes';

describe('EditorDraft', () => {
    beforeEach(clearEditorDrafts);
    afterEach(clearEditorDrafts);

    it('ignores writes until it is told to start, so loading the stored model cannot replace the draft', () => {
        new EditorDraft<string>('k').startWriting();
        const earlier = new EditorDraft<string>('k');
        earlier.startWriting();
        earlier.write('edited');

        const draft = new EditorDraft<string>('k');
        draft.write('loading');
        expect(draft.read()).toBe('edited');

        draft.startWriting();
        draft.write('edited again');
        expect(draft.read()).toBe('edited again');
    });

    it('keeps structured content and is gone after clear', () => {
        const draft = new EditorDraft<{ name: string }>('k');
        draft.startWriting();
        draft.write({ name: 'flow' });
        expect(new EditorDraft('k').read()).toEqual({ name: 'flow' });

        draft.clear();
        expect(new EditorDraft('k').read()).toBeNull();
    });

    it('moves to the id a new model got, and leaves nothing under the old key', () => {
        const draft = new EditorDraft<string>(editorDraftKey('user', 'process', ''));
        draft.startWriting();
        draft.write('new model');

        draft.moveTo(editorDraftKey('user', 'process', 'model-1'));
        draft.write('after the first save');

        expect(new EditorDraft(editorDraftKey('user', 'process', '')).read()).toBeNull();
        expect(new EditorDraft(editorDraftKey('user', 'process', 'model-1')).read()).toBe('after the first save');
    });

    it('separates users, editors and models in the key', () => {
        expect(editorDraftKey('user-1', 'process', 'm')).not.toBe(editorDraftKey('user-2', 'process', 'm'));
        expect(editorDraftKey('user-1', 'process', 'm')).not.toBe(editorDraftKey('user-1', 'flow', 'm'));
        expect(editorDraftKey('user-1', 'process', '')).toBe('user-1:process:new');
        expect(editorDraftKey(new Error('no user'), 'process', 'm')).toBe(':process:m');
    });

    it('treats unreadable storage content as no draft', () => {
        sessionStorage.setItem('editor-draft:k', '{not json');
        expect(new EditorDraft('k').read()).toBeNull();
    });

    it('clears after a save that left nothing unsaved, and rewrites after one that did', () => {
        const unsaved = new UnsavedChanges();
        const draft = new EditorDraft<string>('k');
        draft.startWriting();
        draft.write('edited');
        const rewrite = jasmine.createSpy('rewrite');

        unsaved.markChanged();
        draft.settle(unsaved, rewrite);
        expect(rewrite).toHaveBeenCalledTimes(1);
        expect(draft.read()).toBe('edited');

        unsaved.markClean();
        draft.settle(unsaved, rewrite);
        expect(rewrite).toHaveBeenCalledTimes(1);
        expect(draft.read()).toBeNull();
    });
});

describe('offerDraft', () => {
    beforeEach(clearEditorDrafts);
    afterEach(clearEditorDrafts);

    const dialogsAnswering = (answer: boolean | undefined) => {
        const openConfirmDialog = jasmine.createSpy('openConfirmDialog').and.returnValue({ afterClosed: () => of(answer) });
        return { dialogs: { openConfirmDialog } as unknown as DialogsService, openConfirmDialog };
    };

    it('does not ask without a draft', async () => {
        const { dialogs, openConfirmDialog } = dialogsAnswering(true);

        expect(await lastValueFrom(offerDraft(dialogs, new EditorDraft<string>('k'), null))).toBeNull();
        expect(openConfirmDialog).not.toHaveBeenCalled();
    });

    it('hands the draft back when the user restores it', async () => {
        const { dialogs, openConfirmDialog } = dialogsAnswering(true);
        const draft = new EditorDraft<string>('k');
        draft.startWriting();
        draft.write('edited');

        expect(await lastValueFrom(offerDraft(dialogs, draft, 'edited'))).toBe('edited');
        expect(openConfirmDialog).toHaveBeenCalledWith(DRAFT_TITLE, DRAFT_TEXT);
        expect(draft.read()).toBe('edited');
    });

    for (const answer of [false, undefined]) {
        it(`removes the draft when the dialog closes with ${answer}`, async () => {
            const { dialogs } = dialogsAnswering(answer);
            const draft = new EditorDraft<string>('k');
            draft.startWriting();
            draft.write('edited');

            expect(await lastValueFrom(offerDraft(dialogs, draft, 'edited'))).toBeNull();
            expect(draft.read()).toBeNull();
        });
    }
});

describe('keepBpmnDraft', () => {
    let mounted: MountedModeler;
    let unsaved: UnsavedChanges;
    let draft: EditorDraft<string>;
    let write: () => void;

    beforeEach(async () => {
        clearEditorDrafts();
        mounted = mountModeler(createProcessModeler);
        unsaved = new UnsavedChanges();
        unsaved.attach(mounted.modeler);
        draft = new EditorDraft<string>('k');
        write = keepBpmnDraft(mounted.modeler, unsaved, draft);
        await importXml(mounted.modeler, await fetchText('/bpmn-fixtures/process/senergy_all_attributes.bpmn'));
        draft.startWriting();
    });

    afterEach(() => {
        mounted.destroy();
        clearEditorDrafts();
    });

    const rename = (name: string) =>
        mounted.modeler.get('modeling').updateProperties(mounted.modeler.get('elementRegistry').get('Task_device'), { name });

    it('writes nothing for a model that was only loaded', async () => {
        write();
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(draft.read()).toBeNull();
    });

    it('writes the XML after an edit, with the latest edit winning', async () => {
        rename('first');
        rename('second');
        await until(() => draft.read()?.includes('name="second"') === true);

        expect(draft.read()).not.toContain('name="first"');
    });
});
