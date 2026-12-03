/*
 * Copyright 2024 InfAI (CC SES)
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

import { AfterViewInit, Component, OnInit, ViewChild, ChangeDetectionStrategy, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSort, MatSortHeader, Sort, SortDirection } from '@angular/material/sort';
import { MatPaginator } from '@angular/material/paginator';
import { UtilService } from 'src/app/core/services/util.service';
import {
    ReportListResponseModel,
    ReportModel,
} from '../shared/reporting.model';
import { ReportingService } from '../shared/reporting.service';
import { MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow } from '@angular/material/table';
import { Observable, concatMap, map, tap } from 'rxjs';
import { SearchbarService } from '../../../core/components/searchbar/shared/searchbar.service';
import { DialogsService } from '../../../core/services/dialogs.service';
import { PreferencesService } from '../../../core/services/preferences.service';
import { UrlStateService } from '../../../core/services/url-state.service';
import { PageHeaderComponent } from '../../../core/components/page-header/page-header.component';
import { ListToolbarComponent } from '../../../core/components/list-toolbar/list-toolbar.component';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';
import { LIST_DATE_FORMAT } from '../../../core/classes/list-date-format';
import { SpinnerComponent } from '../../../core/components/spinner/spinner.component';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { Router, RouterLink } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { PermissionsDialogService } from '../../permissions/shared/permissions-dialog.service';

@Component({
    selector: 'senergy-reporting-reports',
    templateUrl: './reports.component.html',
    styleUrls: ['./reports.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [PageHeaderComponent, ListToolbarComponent, EmptyStateComponent, SpinnerComponent, MatTable, MatSort, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatSortHeader, MatCellDef, MatCell, MatButton, MatIconButton, MatMenu, MatMenuItem, MatMenuTrigger, RouterLink, MatIcon, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatPaginator, DatePipe]
})
export class ReportsComponent implements OnInit, AfterViewInit {
    snackBar = inject(MatSnackBar);
    private destroyRef = inject(DestroyRef);
    utilsService = inject(UtilService);
    private reportingService = inject(ReportingService);
    private searchbarService = inject(SearchbarService);
    private dialogsService = inject(DialogsService);
    private preferencesService = inject(PreferencesService);
    private router = inject(Router);
    private urlState = inject(UrlStateService);
    private permissionsDialogService = inject(PermissionsDialogService);

    @ViewChild('paginator', { static: false }) paginator!: MatPaginator;
    @ViewChild(MatSort, { static: false }) sort?: MatSort;

    reports: ReportModel[] = [];
    reportsDataSource = new MatTableDataSource<ReportModel>();
    displayedColumns: string[] = ['name', 'templateName', 'files', 'createdAt', 'updatedAt'];
    readonly dateFormat = LIST_DATE_FORMAT;
    searchText = '';
    userMayCreate = false;
    userMayReadFiles = false;
    userMayUpdate = false;
    userMayDelete = false;
    pageSize = this.preferencesService.pageSize;
    pageIndex = 0;
    sortBy = 'name';
    sortDirection: SortDirection = 'asc';
    ready = false;

    ngOnInit() {
        const sort = this.urlState.getSort('name', 'asc');
        // the header cannot be cleared, so a sort without a direction is the default sort
        if (sort.direction !== '') {
            this.sortBy = sort.active;
            this.sortDirection = sort.direction;
        }
        this.pageIndex = this.urlState.getPage();
        this.userMayCreate = this.reportingService.userHasCreateReportAuthorization();
        this.userMayReadFiles = this.reportingService.userHasReadReportFileAuthorization();
        this.userMayUpdate = this.reportingService.userHasUpdateReportAuthorization();
        this.userMayDelete = this.reportingService.userHasDeleteReportAuthorization();
        this.initSearch();
    }

    ngAfterViewInit() {
        if (this.sort !== undefined) {
            this.reportsDataSource.sort = this.sort;
        }
        if (this.paginator === undefined) {
            return;
        }
        this.paginator.pageIndex = this.pageIndex;
        this.reportsDataSource.paginator = this.paginator;
        this.paginator.page.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
            this.preferencesService.pageSize = event.pageSize;
            this.pageSize = event.pageSize;
            this.pageIndex = event.pageIndex;
            this.urlState.setPage(event.pageIndex);
        });
    }

    matSortChange($event: Sort) {
        this.sortBy = $event.active;
        this.sortDirection = $event.direction || 'asc';
        this.urlState.setSort($event, 'name', 'asc');
        this.paginator.firstPage();
    }

    hasFiles(report: ReportModel): boolean {
        return !!report.reportFiles && report.reportFiles.length > 0;
    }

    /** The row opens the report for editing, or its files without the update right. */
    canOpen(report: ReportModel): boolean {
        return this.userMayUpdate || (this.userMayReadFiles && this.hasFiles(report));
    }

    open(report: ReportModel) {
        if (this.userMayUpdate) {
            this.edit(report);
        } else if (this.userMayReadFiles && this.hasFiles(report)) {
            this.openFiles(report);
        }
    }

    edit(report: ReportModel) {
        this.router.navigateByUrl('/reporting/edit/' + report.id);
    }

    openFiles(report: ReportModel) {
        this.router.navigateByUrl('/reporting/files/' + report.id);
    }

    /** The refresh button of the toolbar: loads the reports again and keeps the search. */
    refresh() {
        this.reload().subscribe(() => this.filter(this.searchText));
    }

    /**
     * A service that does not send mayAdministrate yet lists only the caller's own reports, so
     * every listed one is theirs to delete. The fallback keeps the action there until the new
     * service is rolled out.
     */
    canDelete(report: ReportModel): boolean {
        return this.userMayDelete && (report.mayAdministrate ?? true);
    }

    canShare(report: ReportModel): boolean {
        return report.id !== undefined && !!report.mayAdministrate;
    }

    share(report: ReportModel) {
        if (report.id !== undefined) {
            this.permissionsDialogService.openPermissionV2Dialog('reports', report.id, report.name || '');
        }
    }

    deleteReport(report: ReportModel) {
        if (report.id === undefined) {
            return;
        }
        const id = report.id;
        this.dialogsService
            .openDeleteDialog('report ' + report.name)
            .afterClosed()
            .subscribe((deleteReport: boolean | undefined) => {
                if (!deleteReport) {
                    return;
                }
                this.reportingService.deleteReport(id).subscribe((resp) => {
                    if (resp === null) {
                        return;
                    }
                    this.snackBar.open('Report deleted', 'ReportDelete', {
                        duration: 3000,
                    });
                    this.reports = this.reports.filter((r: ReportModel) => r.id !== id);
                    // through the filter, so the shortened list keeps the search as it does on a load
                    this.filter(this.searchText);
                });
            });
    }

    private initSearch() {
        // the first search is the one the page was opened with, so it keeps the page from the URL
        let opening = true;
        this.searchbarService.currentSearchText.pipe(
            tap((searchText: string) => this.searchText = searchText),
            concatMap((searchText: string) => this.reload().pipe(map(() => searchText))),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe((searchText: string) => {
            if (!opening) {
                this.pageIndex = 0;
                this.urlState.setPage(0);
            }
            opening = false;
            this.filter(searchText);
        });
    }

    private reload(): Observable<unknown> {
        this.ready = false;
        return this.reportingService.getReports().pipe(map((resp: ReportListResponseModel | null) => {
            this.reports = resp?.data || [];
            this.setColumns();
            this.ready = true;
        }));
    }

    /** The menu holds an entry for the rights of the user and for the reports they administrate. */
    private setColumns() {
        const columns = ['name', 'templateName', 'files', 'createdAt', 'updatedAt'];
        if (this.userMayReadFiles || this.userMayUpdate || this.reports.some((report: ReportModel) => this.canDelete(report) || this.canShare(report))) {
            columns.push('actions');
        }
        this.displayedColumns = columns;
    }

    private filter(searchText: string) {
        const search = searchText.toLowerCase();
        this.showRows(this.reports.filter((report: ReportModel) =>
            search === ''
            || (report.name || '').toLowerCase().indexOf(search) !== -1
            || (report.id || '').toLowerCase().indexOf(search) !== -1
            || (report.templateName || '').toLowerCase().indexOf(search) !== -1
        ));
    }

    /**
     * Shows the rows on the page the paginator is on. The data source moves a page beyond the end back without a page
     * event, so it is corrected here, with the URL.
     */
    private showRows(rows: ReportModel[]) {
        if (this.paginator !== undefined) {
            const lastPage = Math.max(0, Math.ceil(rows.length / this.paginator.pageSize) - 1);
            this.paginator.pageIndex = Math.min(this.pageIndex, lastPage);
            if (this.paginator.pageIndex !== this.pageIndex) {
                this.pageIndex = this.paginator.pageIndex;
                this.urlState.setPage(this.pageIndex);
            }
        }
        this.reportsDataSource.data = rows;
    }

}
