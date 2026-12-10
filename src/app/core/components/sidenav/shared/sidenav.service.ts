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

import { EventEmitter, Injectable, OnDestroy, Output, inject } from '@angular/core';

import { SidenavSectionModel } from './sidenav-section.model';
import { SidenavPageModel } from './sidenav-page.model';
import { WaitingRoomService } from '../../../../modules/devices/waiting-room/shared/waiting-room.service';
import { debounceTime } from 'rxjs/operators';
import { WaitingRoomEventTypeAuthOk } from '../../../../modules/devices/waiting-room/shared/waiting-room.model';
import { environment } from '../../../../../environments/environment';
import { AuthorizationService } from 'src/app/core/services/authorization.service';
import { SwaggerService } from 'src/app/modules/api-doc/shared/swagger/swagger.service';
import { Subject, Subscription } from 'rxjs';
import { FlowRepoService } from 'src/app/modules/data/flow-repo/shared/flow-repo.service';
import { OperatorRepoService } from 'src/app/modules/data/operator-repo/shared/operator-repo.service';
import { PipelineRegistryService } from 'src/app/modules/data/pipeline-registry/shared/pipeline-registry.service';
import { ProcessRepoService } from 'src/app/modules/processes/process-repo/shared/process-repo.service';
import { DeploymentsService } from 'src/app/modules/processes/deployments/shared/deployments.service';
import { MonitorService } from 'src/app/modules/processes/monitor/shared/monitor.service';
import { SmartServiceDesignsService } from 'src/app/modules/smart-services/designs/shared/designs.service';
import { ExportService } from 'src/app/modules/exports/shared/export.service';
import { BrokerExportService } from 'src/app/modules/exports/shared/broker-export.service';
import { ImportTypesService } from 'src/app/modules/imports/import-types/shared/import-types.service';
import { ImportInstancesService } from 'src/app/modules/imports/import-instances/shared/import-instances.service';
import { FunctionsService } from 'src/app/modules/metadata/functions/shared/functions.service';
import { AspectsService } from 'src/app/modules/metadata/aspects/shared/aspects.service';
import { ConceptsService } from 'src/app/modules/metadata/concepts/shared/concepts.service';
import { CharacteristicsService } from 'src/app/modules/metadata/characteristics/shared/characteristics.service';
import { DeviceTypeService } from 'src/app/modules/metadata/device-types-overview/shared/device-type.service';
import { DeviceClassesService } from 'src/app/modules/metadata/device-classes/shared/device-classes.service';
import { LocationsService } from 'src/app/modules/devices/locations/shared/locations.service';
import { ThingsService } from 'src/app/modules/devices/things/shared/things.service';
import { DeviceGroupsService } from 'src/app/modules/devices/device-groups/shared/device-groups.service';
import { DeviceInstancesService } from 'src/app/modules/devices/device-instances/shared/device-instances.service';
import { NetworksService } from 'src/app/modules/devices/networks/shared/networks.service';
import { ProcessIoService } from 'src/app/modules/processes/process-io/shared/process-io.service';
import { DashboardService } from 'src/app/modules/dashboard/shared/dashboard.service';
import { CostService } from 'src/app/modules/cost/shared/cost.service';
import { LadonService } from '../../../../modules/admin/permissions/shared/services/ladom.service';
import { CertificatesService } from 'src/app/modules/credentials/certificates/shared/certificates.service';
import { ContentReviewService } from 'src/app/modules/smart-services/requests/shared/content-review.service';
import { EnvironmentsService } from 'src/app/modules/environments/shared/environments.service';
import { AuditService } from 'src/app/modules/audit/shared/audit.service';

@Injectable({
    providedIn: 'root',
})
export class SidenavService implements OnDestroy {
    private waitingRoomService = inject(WaitingRoomService);
    private authService = inject(AuthorizationService);
    private swaggerService = inject(SwaggerService);
    private flowRepoService = inject(FlowRepoService);
    private operatorRepoService = inject(OperatorRepoService);
    private pipelineService = inject(PipelineRegistryService);
    private processRepoService = inject(ProcessRepoService);
    private processDeploymentService = inject(DeploymentsService);
    private processMonitorService = inject(MonitorService);
    private smartServiceDesignService = inject(SmartServiceDesignsService);
    private exportService = inject(ExportService);
    private exportBrokerService = inject(BrokerExportService);
    private importTypeService = inject(ImportTypesService);
    private importInstanceSercice = inject(ImportInstancesService);
    private functionService = inject(FunctionsService);
    private aspectsService = inject(AspectsService);
    private conceptsService = inject(ConceptsService);
    private characteristicsService = inject(CharacteristicsService);
    private deviceTypeService = inject(DeviceTypeService);
    private deviceClassService = inject(DeviceClassesService);
    private locationService = inject(LocationsService);
    private thingsService = inject(ThingsService);
    private deviceGroupService = inject(DeviceGroupsService);
    private deviceInstanceService = inject(DeviceInstancesService);
    private networkService = inject(NetworksService);
    private processIOService = inject(ProcessIoService);
    private dashboardService = inject(DashboardService);
    private costService = inject(CostService);
    private ladonService = inject(LadonService);
    private certificatesService = inject(CertificatesService);
    private environmentsService = inject(EnvironmentsService);
    private contentReviewService = inject(ContentReviewService);
    private auditService = inject(AuditService);

    @Output() toggleChanged: EventEmitter<boolean> = new EventEmitter();
    @Output() sectionChanged: EventEmitter<string> = new EventEmitter();

    private isToggled = false;
    private section = '';
    private waitingRoomEventSubscription?: Subscription;
    private sections: SidenavSectionModel[] = [];
    private sectionsSubject: Subject<SidenavSectionModel[]> = new Subject();

    ngOnDestroy() {
        this.waitingRoomEventSubscription?.unsubscribe();
    }

    toggle(sidenavOpen: boolean | undefined = undefined): void {
        if (sidenavOpen === undefined) {
            this.isToggled = !this.isToggled;
        } else {
            this.isToggled = sidenavOpen;
        }
        this.toggleChanged.emit(this.isToggled);
    }

    reset(): void {
        this.sectionChanged.emit(this.section);
    }

    checkAuthorizationForSections(checks: any): SidenavPageModel[] {
        const sectionsWithAuthorization: SidenavPageModel[] = [];

        checks.forEach((check: any) => {
            const checkFunction = check[0];
            const section = check[1];
            const thisArg = check[2];

            if (checkFunction.call(thisArg)) {
                sectionsWithAuthorization.push(section);
            }
        });

        return sectionsWithAuthorization;
    }

    setupAnalyticsSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.operatorRepoService.userHasReadAuthorization, new SidenavPageModel('Operators', 'link', 'code', '/data/operator-repo'), this.operatorRepoService],
            [this.flowRepoService.userHasCreateAuthorization, new SidenavPageModel('Designer', 'link', 'create', '/data/designer'), this.flowRepoService],
            [this.flowRepoService.userHasReadAuthorization, new SidenavPageModel('Flows', 'link', 'insights', '/data/flow-repo'), this.flowRepoService],
            [this.pipelineService.userHasReadAuthorization, new SidenavPageModel('Pipelines', 'link', 'analytics', '/data/pipelines'), this.pipelineService]
        ]);
        return new SidenavSectionModel('Analytics', 'toggle', 'bar_chart', '/data', sections);
    }

    setupDevSection(): SidenavSectionModel {
        const sections: SidenavPageModel[] = [];
        if (this.swaggerService.userHasReadAuthorization()) {
            sections.push(new SidenavPageModel('API Docs', 'link', 'api', '/dev/api/docs'));
            sections.push(new SidenavPageModel('API Playground', 'link', 'sync_alt', '/dev/api/playground'));
        }

        return new SidenavSectionModel('Developer', 'toggle', 'engineering', '/dev', sections);
    }

    setupAdminSection(): SidenavSectionModel {
        let sections: SidenavPageModel[] = [];
        if (this.authService.userIsAdmin()) {
            sections = [
                new SidenavPageModel('Authorization', 'link', 'security', '/admin/authorization'),
                new SidenavPageModel('Timescale Rules', 'link', 'rule', '/admin/timescale-rules'),
                new SidenavPageModel('Budgets', 'link', 'savings', '/admin/budgets'),
                new SidenavPageModel('Analytics cleanup', 'link', 'cleaning_services', '/admin/analytics-cleanup'),
            ];
        }

        return new SidenavSectionModel('Admin', 'toggle', 'admin_panel_settings', '/admin', sections);
    }

    setupProcessSection(): SidenavSectionModel {
        const checks: any = [
            [this.processRepoService.userHasCreateAuthorization, new SidenavPageModel('Designer', 'link', 'create', '/processes/designer'), this.processRepoService],
            [this.processRepoService.userHasReadAuthorization, new SidenavPageModel('Repository', 'link', 'storage', '/processes/repository'), this.processRepoService],
            [this.processDeploymentService.userHasReadAuthorization, new SidenavPageModel('Deployments', 'link', 'publish', '/processes/deployments'), this.processDeploymentService],
            [this.processMonitorService.userHasReadAuthorization, new SidenavPageModel('Monitor', 'link', 'search', '/processes/monitor'), this.processMonitorService]
        ];

        if (environment.processIoUrl) {
            checks.push([this.processIOService.userHasReadAuthorization, new SidenavPageModel('IO', 'link', 'table_chart', '/processes/io'), this.processIOService]);
        }

        const sections = this.checkAuthorizationForSections(checks);
        return new SidenavSectionModel('Processes', 'toggle', 'timeline', '/processes', sections);
    }

    setupSmartServiceSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.smartServiceDesignService.userHasReadAuthorization, new SidenavPageModel('Designs', 'link', 'create', '/smart-services/designs'), this.smartServiceDesignService],
            [this.smartServiceDesignService.userHasReadAuthorization, new SidenavPageModel('Releases', 'link', 'storage', '/smart-services/releases'), this.smartServiceDesignService],
            [this.smartServiceDesignService.userHasReadAuthorization, new SidenavPageModel('Instances', 'link', 'table', '/smart-services/instances'), this.smartServiceDesignService],
            [this.contentReviewService.userHasReadAuthorization, new SidenavPageModel('Requests', 'link', 'fact_check', '/smart-services/requests'), this.contentReviewService],
        ]);

        return new SidenavSectionModel('Smart Services', 'toggle', 'design_services', '/smart-services', sections);
    }

    setupExportSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.exportService.userHasReadAuthorization, new SidenavPageModel('Database', 'link', 'table_chart', '/exports/db'), this.exportService],
            [this.exportBrokerService.userHasReadAuthorization, new SidenavPageModel('Broker', 'link', 'call_split', '/exports/broker'), this.exportBrokerService]
        ]);
        return new SidenavSectionModel('Exports', 'toggle', 'west', '/exports', sections);
    }

    setupImportSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.importTypeService.userHasReadAuthorization, new SidenavPageModel('Types', 'link', 'api', '/imports/types/list'), this.importTypeService],
            [this.importInstanceSercice.userHasReadAuthorization, new SidenavPageModel('Instances', 'link', 'double_arrow', '/imports/instances'), this.importInstanceSercice]
        ]);
        return new SidenavSectionModel('Imports', 'toggle', 'east', '/imports', sections);
    }


    setupWaitingRoom(): SidenavPageModel {
        const waitingRoom = new SidenavPageModel('Waiting Room', 'link', 'chair', '/devices/waiting-room', '');

        const refreshWaitingRoom = () => {
            this.waitingRoomService.searchDevices('', 1, 0, 'name', 'asc', false, true).subscribe((value) => {
                if (value && value.total > 0) {
                    waitingRoom.badge = String(value.total);
                }
                if (value && value.total === 0) {
                    waitingRoom.badge = '';
                }
            });
        };

        this.waitingRoomEventSubscription?.unsubscribe();
        this.waitingRoomEventSubscription = this.waitingRoomService
            .events(() => {
                refreshWaitingRoom();
            })
            .pipe(debounceTime(1000))
            .subscribe((msg) => {
                if (msg.type === WaitingRoomEventTypeAuthOk || this.waitingRoomService.eventIsUpdate(msg)) {
                    refreshWaitingRoom();
                }
            });

        return waitingRoom;
    }

    setupDeviceManagementSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.networkService.userHasReadAuthorization, new SidenavPageModel('Networks', 'link', 'device_hub', '/devices/networks'), this.networkService],
            [this.deviceInstanceService.userHasReadAuthorization, new SidenavPageModel('Devices', 'link', 'sensors', '/devices/deviceinstances'), this.deviceInstanceService],
            [this.deviceGroupService.userHasReadAuthorization, new SidenavPageModel('Groups', 'link', 'group_work', '/devices/devicegroups'), this.deviceGroupService],
            [this.locationService.userHasReadAuthorization, new SidenavPageModel('Locations', 'link', 'place', '/devices/locations'), this.locationService],
            [this.thingsService.userHasReadAuthorization, new SidenavPageModel('Things', 'link', 'category', '/devices/things'), this.thingsService]
        ]);

        if (this.waitingRoomService.userHasReadAuthorization()) {
            sections.push(this.setupWaitingRoom());
        }
        if (this.auditService.userHasReadAuthorization()) {
            sections.push(new SidenavPageModel('Audit', 'link', 'history', '/audit/entries'));
        }
        return new SidenavSectionModel('Device Management', 'toggle', 'devices', '/devices', sections);
    }

    setupMetadataSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.deviceClassService.userHasReadAuthorization, new SidenavPageModel('Device Classes', 'link', 'devices_other', '/metadata/deviceclasses'), this.deviceClassService],
            [this.functionService.userHasReadAuthorization, new SidenavPageModel('Functions', 'link', 'functions', '/metadata/functions'), this.functionService],
            [this.aspectsService.userHasReadAuthorization, new SidenavPageModel('Aspects', 'link', 'wallpaper', '/metadata/aspects'), this.aspectsService],
            [this.conceptsService.userHasReadAuthorization, new SidenavPageModel('Concepts', 'link', 'category', '/metadata/concepts'), this.conceptsService],
            [this.characteristicsService.userHasReadAuthorization, new SidenavPageModel('Characteristics', 'link', 'scatter_plot', '/metadata/characteristics'), this.characteristicsService],
            [this.deviceTypeService.userHasReadAuthorization, new SidenavPageModel('Device Types', 'link', 'important_devices', '/metadata/devicetypesoverview'), this.deviceTypeService]
        ]);

        return new SidenavSectionModel('Metadata', 'toggle', 'web_asset', '/metadata', sections);
    }

    setupCostSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.costService.userHasReadAuthorization, new SidenavPageModel('Overview', 'link', 'list', '/costs/overview'), this.costService],
        ]);

        return new SidenavSectionModel('Cost', 'toggle', 'savings', '/costs', sections);
    }

    setupReportsSection(): SidenavSectionModel {
        const pages: SidenavPageModel[] = [];
        if (this.ladonService.getUserAuthorizationsForURI(environment.reportEngineUrl + '/templates').GET) {
            pages.push(new SidenavPageModel('Templates', 'link', 'list', '/reporting/templates'));
        }
        if (this.ladonService.getUserAuthorizationsForURI(environment.reportEngineUrl + '/report').GET) {
            pages.push(new SidenavPageModel('Reports', 'link', 'list', '/reporting/reports'));
        }
        return new SidenavSectionModel('Reporting', 'toggle', 'summarize', '/reporting', pages);
    }

    setupCredentials(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.certificatesService.userHasListAuthorization, new SidenavPageModel('Certificates', 'link', 'license', '/credentials/certificates'), this.certificatesService],
        ]);

        return new SidenavSectionModel('Credentials', 'toggle', 'passkey', '/credentials', sections);
    }

    setupSimulationSection(): SidenavSectionModel {
        const sections = this.checkAuthorizationForSections([
            [this.environmentsService.userHasReadAuthorization, new SidenavPageModel('Environments', 'link', 'precision_manufacturing', '/environments'), this.environmentsService],
            [this.environmentsService.userHasDatasetReadAuthorization, new SidenavPageModel('Datasets', 'link', 'dataset', '/environments/datasets'), this.environmentsService],
        ]);

        return new SidenavSectionModel('Simulation', 'toggle', 'precision_manufacturing', '/environments', sections);
    }

    loadSections(): SidenavSectionModel[] {
        let sections: SidenavSectionModel[] = [
            this.setupAnalyticsSection(),
            this.setupDevSection(),
            this.setupAdminSection(),
            this.setupProcessSection(),
            this.setupExportSection(),
            this.setupImportSection(),
            this.setupDeviceManagementSection(),
            this.setupMetadataSection(),
            this.setupSmartServiceSection(),
            this.setupCostSection(),
            this.setupReportsSection(),
            this.setupCredentials(),
            this.setupSimulationSection(),
        ];

        if (this.dashboardService.userHasReadDashboardAuthorization()) {
            sections.push(new SidenavSectionModel('Dashboard', 'link', 'dashboard', '/dashboard', []));
        }

        // Just keep Main sections that have at least one subsection
        sections = sections.filter(section => section.pages.length > 0 || section.name === 'Dashboard');

        const sortedSectionTitles = ['Dashboard', 'Reporting', 'Smart Services', 'Processes', 'Exports', 'Analytics', 'Device Management', 'Imports', 'Cost', 'Metadata', 'Simulation', 'Credentials', 'Admin', 'Developer'];
        sections.sort(function (section1, section2) {
            return sortedSectionTitles.indexOf(section1.name) - sortedSectionTitles.indexOf(section2.name);
        });

        this.sections = sections;
        return sections;
    }

    isOpen(): boolean {
        return this.isToggled;
    }

    /** Section and page name for a url path, e.g. ['Imports', 'Types']; the longest matching page wins. */
    titleFor(url: string): string[] {
        const matches = (state: string) => url === state || url.startsWith(state + '/');
        const section = this.sections.find((s) => matches(s.state));
        if (section === undefined) {
            return [];
        }
        const page = section.pages.filter((p) => matches(p.state)).sort((a, b) => b.state.length - a.state.length)[0];
        return page === undefined ? [section.name] : [section.name, page.name];
    }
}
