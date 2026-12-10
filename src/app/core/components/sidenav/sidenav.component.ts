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

import { AfterViewInit, ChangeDetectorRef, Component, OnInit, ViewChild, ChangeDetectionStrategy, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSidenav, MatSidenavContainer, MatSidenavContent } from '@angular/material/sidenav';
import { NavigationEnd, Router, RouterLinkActive, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs/operators';

import { SidenavService } from './shared/sidenav.service';
import { SidenavSectionModel } from './shared/sidenav-section.model';
import { SidenavPageModel } from './shared/sidenav-page.model';
import { ResponsiveService } from '../../services/responsive.service';
import { fadeInAnimation } from '../../../animations/fade-in.animation';
import { NgStyle, NgClass } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatBadge } from '@angular/material/badge';

@Component({
    selector: 'senergy-sidenav',
    templateUrl: './sidenav.component.html',
    styleUrls: ['./sidenav.component.css'],
    animations: [fadeInAnimation],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatSidenavContainer, NgStyle, MatSidenav, MatButton, RouterLinkActive, RouterLink, MatIcon, NgClass, MatBadge, MatSidenavContent, RouterOutlet]
})
export class SidenavComponent implements OnInit, AfterViewInit {
    private router = inject(Router);
    private sidenavService = inject(SidenavService);
    private responsiveService = inject(ResponsiveService);
    private cd = inject(ChangeDetectorRef);
    private destroyRef = inject(DestroyRef);

    @ViewChild('sidenav', { static: false }) sidenav!: MatSidenav;
    mode = '';
    sections: SidenavSectionModel[] = [];
    openSection: null | string = null;
    zIndex = -1;
    /** The current url (no query/fragment), kept in sync by getActiveSection() -- isPageActive() matches against it. */
    currentUrl = '';

    get shouldStartOpen(): boolean {
        return JSON.parse(sessionStorage.getItem('SidenavComponent/shouldStartOpen') || 'true');
    }

    set shouldStartOpen(b: boolean) {
        if (!b) {
            sessionStorage.setItem('SidenavComponent/shouldStartOpen', 'false');
        } else {
            sessionStorage.removeItem('SidenavComponent/shouldStartOpen');
        }
    }

    ngOnInit() {
        this.getActiveSection();
        this.showOrHideSidenav();
        this.sections = this.sidenavService.loadSections();
    }

    ngAfterViewInit() {
        this.sidenav.mode = 'side';
        this.sidenavChangeListener();
        this.sidenavService.toggle(this.shouldStartOpen);
    }

    isSectionOpen(section: SidenavSectionModel): boolean {
        if (this.openSection === null) {
            return false;
        } else {
            return this.openSection === section.state;
        }
    }

    toggleSection(section: SidenavSectionModel): void {
        this.openSection = this.openSection === section.state ? null : section.state;
        if (section.type === 'link') {
            this.closeSidenav();
        }
    }

    /**
     * Whether `page`'s button should be highlighted as active. routerLinkActive alone matches
     * by prefix, so a section whose pages share a prefix (e.g. /environments and
     * /environments/datasets) would highlight both at once on the longer page's route. This
     * picks the longest-matching page in the section instead, so only one page lights up.
     */
    isPageActive(page: SidenavPageModel, section: SidenavSectionModel): boolean {
        if (!this.matchesPage(page)) {
            return false;
        }
        return !section.pages.some((other) => other !== page && this.matchesPage(other) && other.state.length > page.state.length);
    }

    private matchesPage(page: SidenavPageModel): boolean {
        return this.currentUrl === page.state || this.currentUrl.startsWith(page.state + '/');
    }

    closeSidenav(): void {
        if (this.sidenav.mode === 'over') {
            this.sidenavService.toggle(false);
        }
    }

    private sidenavChangeListener(): void {
        this.sidenavService.toggleChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((state: boolean) => {
            this.shouldStartOpen = this.sidenav.mode !== 'side' || state;
            if (state) {
                this.zIndex = 0;
            } else {
                this.zIndex = -1;
            }
            this.sidenav.toggle(state);
            this.cd.detectChanges();
        });
        this.sidenavService.sectionChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((section) => {
            this.openSection = section;
        });
        this.sidenav.openedChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(o => this.sidenavService.toggle(o));
    }

    /** The section to expand for a url: the one holding a matching page, since a page may live under another section
     *  than its first path segment names (/audit/entries under /devices), else the section of that segment. */
    sectionStateFor(url: string): string | null {
        this.currentUrl = url;
        const owner = this.sections.find((section) => section.pages?.some((page) => this.matchesPage(page)));
        const segment = url.split('/').filter((part) => part.length > 0)[0];
        return owner ? owner.state : segment ? '/' + segment : null;
    }

    private showOrHideSidenav(): void {
        this.responsiveService.observeMqAlias().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((mqAlias) => {
            if (mqAlias === 'sm' || mqAlias === 'xs') {
                this.sidenav.close();
                this.sidenav.mode = 'over';
                this.sidenav.disableClose = false;
                // Below the toolbar, which Material shrinks to 56px under 600px: with no gap it covers the first entries.
                this.sidenav.fixedTopGap = mqAlias === 'xs' ? 56 : 64;
                this.zIndex = -1;
            } else {
                this.sidenav.mode = 'side';
                this.sidenav.disableClose = true;
                this.sidenav.fixedTopGap = 64;
                this.zIndex = -1;
                if (this.shouldStartOpen) {
                    this.sidenav.open();
                }
            }
        });
    }

    private getActiveSection() {
        this.router.events
            .pipe(
                filter((event) => event instanceof NavigationEnd),
                map(() => this.router.url.split('?')[0].split('#')[0]),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe((url: string) => {
                this.currentUrl = url;
                this.openSection = this.sectionStateFor(url);
            });
    }
}
