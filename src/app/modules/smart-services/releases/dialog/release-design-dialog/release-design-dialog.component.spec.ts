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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, of } from 'rxjs';
import { ReleaseDesignDialogComponent } from './release-design-dialog.component';
import { SmartServiceReleasesService } from '../../shared/release.service';
import { SmartServiceReleaseModel } from '../../shared/release.model';

describe('ReleaseDesignDialogComponent', () => {
    let fixture: ComponentFixture<ReleaseDesignDialogComponent>;
    let close: jasmine.Spy;
    let getReleaseList: jasmine.Spy;

    const release = (id: string, designId: string, creator: string, name: string, description = ''): SmartServiceReleaseModel =>
        ({ id, design_id: designId, creator, name, description, created_at: '' });

    /** Answers like the repository: design-id, own and exclude-design-id filter, then the page is cut. */
    const repository = (all: SmartServiceReleaseModel[]) =>
        (limit: number, offset: number, _search: string, _rights: string, _latest: boolean, own?: boolean, excludeDesignId?: string, designId?: string) => {
            const matching = all.filter((r) => (!own || r.creator === 'alice') && (!excludeDesignId || r.design_id !== excludeDesignId) && (!designId || r.design_id === designId));
            return of({ releases: matching.slice(offset, offset + limit), total: matching.length });
        };

    async function create(releases: SmartServiceReleaseModel[]): Promise<void> {
        close = jasmine.createSpy('close');
        getReleaseList = jasmine.createSpy('getReleaseList').and.callFake(repository(releases));
        await TestBed.configureTestingModule({
            imports: [ReleaseDesignDialogComponent],
            providers: [
                { provide: MatDialogRef, useValue: { close } },
                { provide: MAT_DIALOG_DATA, useValue: { design: { id: 'design-new', name: 'Room info', description: 'rebuilt', bpmn_xml: '', svg_xml: '', user_id: 'alice' } } },
                { provide: SmartServiceReleasesService, useValue: { getReleaseList } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(ReleaseDesignDialogComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    const el = (): HTMLElement => fixture.nativeElement;
    const buttons = (): HTMLButtonElement[] => Array.from(el().querySelectorAll('mat-dialog-actions button'));

    describe('for a design without a release of its own', () => {
        beforeEach(() => create([
            release('r-b', 'design-b', 'alice', 'Heating', 'rooms'),
            release('r-a', 'design-gone', 'alice', 'Alarm'),
            release('r-shared', 'design-c', 'bob', 'Shared with alice'),
        ]));

        it('looks for its own release with one request filtered by the design id', () => {
            expect(getReleaseList).toHaveBeenCalledWith(1, 0, '', 'w', true, undefined, undefined, 'design-new');
        });

        it('asks the server for the releases of the user from other designs and names them', async () => {
            const page = await firstValueFrom(fixture.componentInstance.candidateSource.page('', 100, 0));
            expect(getReleaseList).toHaveBeenCalledWith(100, 0, '', 'w', true, true, 'design-new');
            expect(page.items).toEqual([{ id: 'r-b', label: 'Heating - rooms' }, { id: 'r-a', label: 'Alarm' }]);
            expect(el().textContent).toContain('Update of release');
        });

        it('closes with name and description of the design and no update_of by default', () => {
            buttons()[1].click();
            expect(close).toHaveBeenCalledOnceWith({ design_id: 'design-new', name: 'Room info', description: 'rebuilt' });
        });

        it('closes with the chosen release as update_of', () => {
            fixture.componentInstance.updateOf = 'r-a';
            buttons()[1].click();
            expect(close).toHaveBeenCalledOnceWith({ design_id: 'design-new', name: 'Room info', description: 'rebuilt', update_of: 'r-a' });
        });

        it('closes with null on Cancel', () => {
            buttons()[0].click();
            expect(close).toHaveBeenCalledOnceWith(null);
        });
    });

    describe('for a design that already has a release', () => {
        beforeEach(() => create([release('r-own', 'design-new', 'alice', 'Room info v1'), release('r-a', 'design-gone', 'alice', 'Alarm')]));

        it('names that release and offers no choice, since the new release updates it', () => {
            expect(el().textContent).toContain('This design already has the release "Room info v1"');
            expect(el().textContent).not.toContain('Update of release');
        });

        it('never sends update_of', () => {
            fixture.componentInstance.updateOf = 'r-a';
            buttons()[1].click();
            expect(close).toHaveBeenCalledOnceWith({ design_id: 'design-new', name: 'Room info', description: 'rebuilt' });
        });
    });
});
