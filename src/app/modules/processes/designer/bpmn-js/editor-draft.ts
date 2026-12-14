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

import { map, Observable, of } from 'rxjs';
import { DialogsService } from '../../../../core/services/dialogs.service';
import { UnsavedChanges } from './unsaved-changes';

const STORAGE_PREFIX = 'editor-draft:';

export const DRAFT_TITLE = 'Unsaved changes found';
export const DRAFT_TEXT = 'This tab still holds changes that were not saved, for example because the login had to be renewed. Restore them?';

/**
 * Keeps what an editor holds beyond its last save in the sessionStorage of the tab (SNRGY-3355).
 *
 * The editors send no request while one edits, so the refresh token can expire meanwhile. The first request after
 * that, usually the save, makes keycloak-js send the whole page to the login, and the app starts anew with the stored
 * model. sessionStorage survives that round trip and a reload, but not the tab. A full or blocked storage only loses
 * the draft; the editor works as before.
 */
export class EditorDraft<T> {
    private key: string;
    private writing = false;

    constructor(key: string) {
        this.key = STORAGE_PREFIX + key;
    }

    /** What an earlier page load of this tab left. Read it before the editor loads, since loading changes the content. */
    read(): T | null {
        try {
            const stored = sessionStorage.getItem(this.key);
            return stored === null ? null : (JSON.parse(stored) as T);
        } catch {
            return null;
        }
    }

    /** Writes are ignored until the editor shows its content and it is settled whether a draft was restored. */
    startWriting(): void {
        this.writing = true;
    }

    write(content: T): void {
        if (!this.writing) {
            return;
        }
        try {
            sessionStorage.setItem(this.key, JSON.stringify(content));
        } catch {
            // full or blocked storage: the draft is a safety net, not a requirement
        }
    }

    clear(): void {
        try {
            sessionStorage.removeItem(this.key);
        } catch {
            // nothing to remove from a storage that cannot be reached
        }
    }

    /** A new model got its id with the first save; what follows belongs to that id. */
    moveTo(key: string): void {
        this.clear();
        this.key = STORAGE_PREFIX + key;
    }

    /** After a save: the draft goes when nothing is left unsaved, and is rewritten with the edits made during the save otherwise. */
    settle(unsaved: UnsavedChanges, rewrite: () => void): void {
        if (unsaved.dirty) {
            rewrite();
        } else {
            this.clear();
        }
    }
}

/**
 * The storage key of one model in one editor. The user is part of it, so a draft does not reach another account that
 * logs in in the same tab.
 */
export function editorDraftKey(userId: string | Error, editor: string, id: string): string {
    const user = userId instanceof Error ? '' : userId;
    return `${user}:${editor}:${id === '' ? 'new' : id}`;
}

/** Asks whether to restore a draft; a declined one is removed. Emits the draft to restore, or null. */
export function offerDraft<T>(dialogs: DialogsService, draft: EditorDraft<T>, pending: T | null): Observable<T | null> {
    if (pending === null) {
        return of(null);
    }
    return dialogs
        .openConfirmDialog(DRAFT_TITLE, DRAFT_TEXT)
        .afterClosed()
        .pipe(
            map((restore) => {
                if (restore === true) {
                    return pending;
                }
                draft.clear();
                return null;
            }),
        );
}

/**
 * Writes the XML of a bpmn-js modeler to the draft after every edit while there are unsaved ones. Returns a function
 * that writes it right away, for content that arrives without an edit, such as an uploaded file.
 */
export function keepBpmnDraft(modeler: any, unsaved: UnsavedChanges, draft: EditorDraft<string>): () => void {
    let latest = 0;
    const write = () => {
        const run = ++latest;
        modeler
            .saveXML()
            .then(({ xml }: { xml: string }) => {
                // an older export finishing late must not overwrite a newer one
                if (run === latest && unsaved.dirty) {
                    draft.write(xml);
                }
            })
            .catch(() => undefined);
    };
    modeler.on('commandStack.changed', write);
    return write;
}
