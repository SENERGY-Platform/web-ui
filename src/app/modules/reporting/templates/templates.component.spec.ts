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

import { ComponentFixture, TestBed, fakeAsync, tick, waitForAsync } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of } from 'rxjs';
import { HttpResponse } from '@angular/common/http';

import { TemplatesComponent } from './templates.component';
import { ReportingService } from '../shared/reporting.service';
import { TemplateModel } from '../shared/reporting.model';
import { CoreModule } from '../../../core/core.module';
import { SearchbarService } from '../../../core/components/searchbar/shared/searchbar.service';
import { DialogsService } from '../../../core/services/dialogs.service';
import { provideRouter } from '@angular/router';
import { PermissionsDialogService } from '../../permissions/shared/permissions-dialog.service';

const templates = [
    { id: 't1', name: 'Energy Template', type: 'pdf' },
    { id: 't2', name: 'Water Template', type: 'docx', own: true },
] as TemplateModel[];

class MockReportingService {
    previewResponse: Observable<Blob | null> = of(null);

    getTemplates(): Observable<{ data: TemplateModel[] } | null> {
        return of({ data: templates });
    }

    getTemplatePreviewFile(_id: string): Observable<Blob | null> {
        return this.previewResponse;
    }

    userHasCreateReportAuthorization(): boolean {
        return true;
    }

    userHasDeleteTemplateAuthorization(): boolean {
        return true;
    }

    deleteTemplate(_id: string): Observable<HttpResponse<string> | null> {
        return of({} as HttpResponse<string>);
    }
}

class MockDialogsService {
    confirmed = true;

    openDeleteDialog(_text: string): any {
        return { afterClosed: () => of(this.confirmed) };
    }
}

describe('TemplatesComponent', () => {
    let component: TemplatesComponent;
    let fixture: ComponentFixture<TemplatesComponent>;
    let reportingService: MockReportingService;
    let dialogsService: MockDialogsService;
    let searchbarService: SearchbarService;
    const permissionsDialogService = jasmine.createSpyObj<PermissionsDialogService>('PermissionsDialogService', ['openPermissionV2Dialog']);

    beforeEach(waitForAsync(() => {
        TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            imports: [
                CommonModule,
                CoreModule,
                NoopAnimationsModule,
                MatTableModule,
                MatSortModule,
                MatPaginatorModule,
                MatIconModule,
                MatTooltipModule,
                MatDialogModule,
                MatSnackBarModule,
                TemplatesComponent,
            ],
            providers: [
                provideRouter([]),
                { provide: ReportingService, useClass: MockReportingService },
                { provide: DialogsService, useClass: MockDialogsService },
                { provide: PermissionsDialogService, useValue: permissionsDialogService },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(TemplatesComponent);
        component = fixture.componentInstance;
        reportingService = TestBed.inject(ReportingService) as unknown as MockReportingService;
        dialogsService = TestBed.inject(DialogsService) as unknown as MockDialogsService;
        searchbarService = TestBed.inject(SearchbarService);
    }));

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('should load the templates and connect sort and paginator', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);

        expect(component.ready).toBe(true);
        expect(component.templatesDataSource.data.length).toBe(2);
        expect(component.templatesDataSource.sort).toBeTruthy();
        expect(component.templatesDataSource.paginator).toBeTruthy();
        fixture.destroy();
    }));

    it('should filter the templates by the search text', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);

        searchbarService.changeMessage('docx');
        tick(300);

        expect(component.templatesDataSource.data.length).toBe(1);
        expect(component.templatesDataSource.data[0].id).toBe('t2');
        fixture.destroy();
    }));

    it('should stop the download indicator if the preview is unavailable', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);

        component.downloadPreview(new MouseEvent('click'), templates[0]);
        tick();

        expect(component.downloading).toBe(false);
        expect(component.ready).toBe(true);
        fixture.destroy();
    }));

    it('should show the origin of a list that holds standard templates only', fakeAsync(() => {
        spyOn(reportingService, 'getTemplates').and.returnValue(of({ data: [{ id: 't1', name: 'Energy Template', type: 'pdf' }] as TemplateModel[] }));
        fixture.detectChanges();
        tick(300);

        expect(component.displayedColumns).toContain('own');
        fixture.destroy();
    }));

    it('should show the description only where a template has one', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);
        expect(component.displayedColumns).not.toContain('description');

        spyOn(reportingService, 'getTemplates').and.returnValue(of({ data: [{ id: 't1', name: 'Energy Template', type: 'pdf', description: 'Monthly energy use per site.' }] as TemplateModel[] }));
        component.refresh();
        tick(300);

        expect(component.displayedColumns).toEqual(['name', 'description', 'type', 'own', 'actions']);
        fixture.destroy();
    }));

    it('should find a template by its title', fakeAsync(() => {
        spyOn(reportingService, 'getTemplates').and.returnValue(of({ data: [
            { id: 't1', name: 'device_state', title: 'Geraetestatus', type: 'pdf' },
            { id: 't2', name: 'energy_consumption', type: 'xlsx' },
        ] as TemplateModel[] }));
        fixture.detectChanges();
        tick(300);

        searchbarService.changeMessage('geraete');
        tick(300);

        expect(component.templatesDataSource.data.map((t: TemplateModel) => t.id)).toEqual(['t1']);
        fixture.destroy();
    }));

    it('should find a template by a word of its description', fakeAsync(() => {
        spyOn(reportingService, 'getTemplates').and.returnValue(of({ data: [
            { id: 't1', name: 'Energy Template', type: 'pdf', description: 'Monthly consumption per site.' },
            { id: 't2', name: 'Water Template', type: 'docx' },
        ] as TemplateModel[] }));
        fixture.detectChanges();
        tick(300);

        searchbarService.changeMessage('consumption');
        tick(300);

        expect(component.templatesDataSource.data.map((t: TemplateModel) => t.id)).toEqual(['t1']);
        fixture.destroy();
    }));

    it('should remove a deleted template from the list', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);

        component.deleteTemplate(new MouseEvent('click'), templates[1]);
        tick(300);

        expect(component.templatesDataSource.data.map((t: TemplateModel) => t.id)).toEqual(['t1']);
        fixture.destroy();
    }));

    it('should keep a template that the user did not confirm deleting', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);
        dialogsService.confirmed = false;
        const deleteSpy = spyOn(reportingService, 'deleteTemplate').and.callThrough();

        component.deleteTemplate(new MouseEvent('click'), templates[1]);
        tick(300);

        expect(deleteSpy).not.toHaveBeenCalled();
        expect(component.templatesDataSource.data.length).toBe(2);
        fixture.destroy();
    }));

    it('falls back to own while the service sends no mayAdministrate', fakeAsync(() => {
        fixture.detectChanges();
        tick(300);

        expect(component.canDelete({ id: 't1', name: 'own one', own: true } as TemplateModel)).toBe(true);
        expect(component.canDelete({ id: 't2', name: 'standard one' } as TemplateModel)).toBe(false);
        // the share dialog needs a permission the old service cannot report
        expect(component.canShare({ id: 't1', name: 'own one', own: true } as TemplateModel)).toBe(false);
        fixture.destroy();
    }));

    it('should keep the table usable if loading the templates fails', fakeAsync(() => {
        spyOn(reportingService, 'getTemplates').and.returnValue(of(null));
        fixture.detectChanges();
        tick(300);

        expect(component.ready).toBe(true);
        expect(component.templatesDataSource.data.length).toBe(0);
        fixture.destroy();
    }));

    it('should offer delete and share only for a template the user may administrate', () => {
        fixture.detectChanges();
        const administrated = { id: 't3', name: 'Shared Template', type: 'pdf', own: true, mayAdministrate: true } as TemplateModel;
        const sharedWithMe = { id: 't4', name: 'Read-only Template', type: 'pdf', own: true, mayAdministrate: false } as TemplateModel;
        const standard = templates[0];

        expect(component.canDelete(administrated)).toBe(true);
        expect(component.canShare(administrated)).toBe(true);
        // an own template the user may not administrate is no longer deletable
        expect(component.canDelete(sharedWithMe)).toBe(false);
        expect(component.canShare(sharedWithMe)).toBe(false);
        expect(component.canDelete(standard)).toBe(false);
        expect(component.canShare(standard)).toBe(false);
    });

    it('should not offer delete without the delete right even with mayAdministrate', () => {
        spyOn(reportingService, 'userHasDeleteTemplateAuthorization').and.returnValue(false);
        fixture.detectChanges();

        expect(component.canDelete({ id: 't3', name: 'x', type: 'pdf', mayAdministrate: true } as TemplateModel)).toBe(false);
    });

    it('should show the actions column for a template the user may administrate without the create right', fakeAsync(() => {
        spyOn(reportingService, 'userHasCreateReportAuthorization').and.returnValue(false);
        spyOn(reportingService, 'userHasDeleteTemplateAuthorization').and.returnValue(false);
        spyOn(reportingService, 'getTemplates').and.returnValue(of({ data: [{ id: 't3', name: 'Shared Template', type: 'pdf', own: true, mayAdministrate: true }] as TemplateModel[] }));
        fixture.detectChanges();
        tick(300);

        expect(component.displayedColumns).toContain('actions');
        fixture.destroy();
    }));

    it('should open the permissions dialog of the report-templates topic', () => {
        component.share({ id: 't3', name: 'Shared Template', type: 'pdf' } as TemplateModel);

        expect(permissionsDialogService.openPermissionV2Dialog).toHaveBeenCalledWith('report-templates', 't3', 'Shared Template');
    });
});
