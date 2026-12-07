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
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DecimalPipe, DatePipe } from '@angular/common';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NEVER, of } from 'rxjs';
import { DataTableComponent } from './data-table.component';
import { DataTableOrderEnum } from './shared/data-table.model';
import { DashboardService } from '../../modules/dashboard/shared/dashboard.service';
import { WidgetModel } from '../../modules/dashboard/shared/dashboard-widget.model';

describe('DataTableComponent', () => {
    let fixture: ComponentFixture<DataTableComponent>;
    let component: DataTableComponent;
    let updateWidgetProperty: jasmine.Spy;

    const item = (name: string) => ({ name, status: '', value: null, icon: '', color: '', class: '', time: '' });
    const names = () => component.items.map((i) => i.name);

    beforeEach(async () => {
        updateWidgetProperty = jasmine.createSpy('updateWidgetProperty').and.returnValue(of({}));
        await TestBed.configureTestingModule({
            schemas: [NO_ERRORS_SCHEMA],
            imports: [MatDialogModule, MatSnackBarModule, DataTableComponent],
            providers: [
                { provide: DashboardService, useValue: { initWidgetObservable: NEVER, updateWidgetProperty } },
                DecimalPipe,
                DatePipe,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting(),
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(DataTableComponent);
        component = fixture.componentInstance;
        component.dashboardId = 'd1';
        component.widget = { id: 'w1', properties: { dataTable: { elements: [], order: DataTableOrderEnum.Default } } } as unknown as WidgetModel;
        fixture.detectChanges();
        // names that share their first character, the case the old comparison left unsorted
        component.items = ['Strom 10', 'Strom 02', 'Gas 01', 'Strom 9', 'Strom 01'].map(item);
    });

    it('sorts by the whole name, numbers by value', () => {
        component.matSortChange({ active: 'name', direction: 'asc' });
        expect(names()).toEqual(['Gas 01', 'Strom 01', 'Strom 02', 'Strom 9', 'Strom 10']);

        component.matSortChange({ active: 'name', direction: 'desc' });
        expect(names()).toEqual(['Strom 10', 'Strom 9', 'Strom 02', 'Strom 01', 'Gas 01']);
    });

    it('stores the chosen order when the account may change the widget', () => {
        component.userHasUpdatePropertiesAuthorization = true;
        component.matSortChange({ active: 'name', direction: 'asc' });
        expect(updateWidgetProperty).toHaveBeenCalledOnceWith('d1', 'w1', [], component.widget.properties);
    });

    // a read-only account got a 403 and an error message for every click on a column header
    it('sorts without storing for an account that may not change the widget', () => {
        component.userHasUpdatePropertiesAuthorization = false;
        component.matSortChange({ active: 'name', direction: 'asc' });
        expect(updateWidgetProperty).not.toHaveBeenCalled();
        expect(names()[0]).toBe('Gas 01');
    });
});
