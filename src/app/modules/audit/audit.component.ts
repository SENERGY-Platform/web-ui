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

import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { debounceTime, Subscription, timer } from 'rxjs';
import { AuditService } from './shared/audit.service';
import { AuditDetailsComponent } from './audit-details.component';
import { JsonLinesComponent } from './json-lines.component';
import { JsonLine, singleChangeLines } from './shared/json-view';
import {
    actorLabel,
    AUDIT_ACTIONS,
    AUDIT_ACTION_LABELS,
    AUDIT_RESOURCE_TYPES,
    AuditActorInfo,
    AuditEntry,
    AuditFilter,
    AuditQuery,
    changedFields,
    commandInput,
    commandPrevious,
    plainValue,
    resourceTypeLabel,
    resultLabel,
} from './shared/audit.model';

/** Routes of the resource types that have an edit page; other types are shown without a link. */
const EDIT_ROUTES: Record<string, string> = {
    'device-group': '/devices/devicegroups/edit',
    location: '/devices/locations/edit',
    thing: '/devices/things/edit',
};

/** Value of the actor filter that stands for the signed-in user. */
const ACTOR_ME = 'me';

/** Delay before the live feed reconnects after a lost connection, doubled per failure up to the maximum. */
const LIVE_RETRY_MIN_MS = 2000;
const LIVE_RETRY_MAX_MS = 30000;

/** Entries asked per request, on the first load and on each "load earlier". */
const PAGE_SIZE = 25;

/** Shortcuts above the timeline; each sets the whole filter. */
export type AuditQuickFilter = 'all' | 'readings' | 'rights' | 'mine';

/** Entries of one calendar day, newest first. */
export interface AuditDay {
    key: string;
    date: Date;
    relative: 'Today' | 'Yesterday' | '';
    entries: AuditEntry[];
}

@Component({
    selector: 'senergy-audit',
    templateUrl: './audit.component.html',
    styleUrls: ['./audit.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [AuditDetailsComponent, JsonLinesComponent, DatePipe, NgTemplateOutlet, RouterLink, ReactiveFormsModule, MatFormField, MatLabel, MatInput, MatSelect, MatOption],
})
export class AuditComponent implements OnInit {
    private audit = inject(AuditService);
    private destroyRef = inject(DestroyRef);

    readonly resourceTypes = AUDIT_RESOURCE_TYPES;
    readonly actorMe = ACTOR_ME;
    readonly actions = AUDIT_ACTIONS;
    readonly actionLabels: Record<string, string> = AUDIT_ACTION_LABELS;
    readonly filters = new FormGroup({
        resourceTypes: new FormControl<string[]>([], { nonNullable: true }),
        actions: new FormControl<string[]>([], { nonNullable: true }),
        resourceId: new FormControl('', { nonNullable: true }),
        actor: new FormControl('', { nonNullable: true }),
    });

    actors: AuditActorInfo[] = [];
    entries: AuditEntry[] = [];
    days: AuditDay[] = [];
    total = 0;
    truncated = false;
    state: 'loading' | 'loaded' | 'failed' = 'loading';
    loadingEarlier = false;
    loadEarlierFailed = false;
    private readonly inlineChanges = new WeakMap<AuditEntry, JsonLine[] | null>();
    private sentinel?: HTMLElement;
    private readonly nearEnd = new IntersectionObserver(
        (records) => {
            if (records.some((r) => r.isIntersecting) && this.hasEarlier) {
                this.loadEarlier();
            }
        },
        // The host is the scroll container. The next page loads while the end of the list is still a screen away.
        { root: inject(ElementRef).nativeElement, rootMargin: '0px 0px 800px 0px' },
    );

    /** The element after the last entry; reaching it loads the next page. */
    @ViewChild('sentinel')
    set sentinelElement(ref: ElementRef<HTMLElement> | undefined) {
        if (this.sentinel) {
            this.nearEnd.unobserve(this.sentinel);
        }
        this.sentinel = ref?.nativeElement;
        if (this.sentinel) {
            this.nearEnd.observe(this.sentinel);
        }
    }
    expanded = new Set<string>();
    showFilters = false;
    quick: AuditQuickFilter | null = 'all';

    /** New entries arrive live from the start; the reader can pause. */
    live = true;

    private loading?: Subscription;
    private liveSubscription?: Subscription;
    private liveRetry?: Subscription;
    private liveRetryMs = LIVE_RETRY_MIN_MS;

    ngOnInit(): void {
        this.destroyRef.onDestroy(() => this.nearEnd.disconnect());
        this.destroyRef.onDestroy(() => this.stopLive());
        this.audit.actors().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((actors) => (this.actors = actors));
        this.filters.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => (this.quick = this.matchQuick()));
        this.filters.valueChanges.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.restartLive();
            this.reload();
        });
        this.reload();
        if (this.live) {
            this.startLive();
        }
    }

    setQuick(quick: AuditQuickFilter): void {
        this.filters.setValue({
            resourceTypes: [],
            actions: quick === 'readings' ? ['command'] : quick === 'rights' ? ['rights'] : [],
            resourceId: '',
            actor: quick === 'mine' ? ACTOR_ME : '',
        });
    }

    loadEarlier(): void {
        if (this.loadingEarlier) {
            return;
        }
        this.loadingEarlier = true;
        this.loadEarlierFailed = false;
        this.audit
            .entries(this.query(this.entries.length))
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((list) => {
                this.loadingEarlier = false;
                if (list === null) {
                    this.loadEarlierFailed = true;
                    return;
                }
                const known = new Set(this.entries.map((e) => e.id));
                this.setEntries([...this.entries, ...list.entries.filter((e) => !known.has(e.id))]);
                this.total = list.total;
                this.truncated = list.truncated === true;
                // The observer reports changes only; observing again reports whether the end is still in reach.
                if (this.sentinel) {
                    this.nearEnd.unobserve(this.sentinel);
                    this.nearEnd.observe(this.sentinel);
                }
            });
    }

    get hasEarlier(): boolean {
        return this.entries.length < this.total;
    }

    toggleExpanded(id: string): void {
        if (this.expanded.has(id)) {
            this.expanded.delete(id);
        } else {
            this.expanded.add(id);
        }
    }

    setLive(on: boolean): void {
        if (on === this.live) {
            return;
        }
        this.live = on;
        if (on) {
            this.startLive();
        } else {
            this.stopLive();
        }
    }

    resourceName(entry: AuditEntry): string {
        const record = entry.current ?? entry.previous ?? {};
        const name = record['display_name'] || record['name'];
        return typeof name === 'string' && name.length > 0 ? name : entry.resource.id;
    }

    resourceLink(entry: AuditEntry): string | null {
        const base = EDIT_ROUTES[entry.resource.type];
        return base && entry.current ? base + '/' + encodeURIComponent(entry.resource.id) : null;
    }

    resourceType(entry: AuditEntry): string {
        return resourceTypeLabel(entry.resource.type);
    }

    actorName(entry: AuditEntry): string {
        return actorLabel(entry.actor);
    }

    /** A command or change the receiving side refused; entries without a result count as accepted. */
    failed(entry: AuditEntry): boolean {
        return !!entry.result && (entry.result.code < 200 || entry.result.code >= 300);
    }

    resultText(entry: AuditEntry): string {
        return resultLabel(entry.result);
    }

    commandValue(entry: AuditEntry): string {
        return plainValue(commandInput(entry));
    }

    commandPreviousValue(entry: AuditEntry): string {
        return plainValue(commandPrevious(entry));
    }

    /** The one changed value of an entry, shown under its sentence without opening the details; null for anything larger. */
    inlineChange(entry: AuditEntry): JsonLine[] | null {
        if (entry.action === 'command') {
            return null;
        }
        if (!this.inlineChanges.has(entry)) {
            this.inlineChanges.set(entry, singleChangeLines(entry.previous ?? undefined, entry.current ?? undefined));
        }
        return this.inlineChanges.get(entry) ?? null;
    }

    /** The second line under an entry: who acted for the user, what changed, why it happened. */
    meta(entry: AuditEntry): string {
        const parts: string[] = [];
        if (entry.actor.client) {
            parts.push('via ' + entry.actor.client);
        }
        if (entry.action === 'update' && !this.inlineChange(entry)) {
            const fields = changedFields(entry);
            const previousName = entry.previous?.['name'];
            if (fields.length === 1 && fields[0] === 'name' && typeof previousName === 'string') {
                parts.push('was ' + previousName);
            } else if (fields.length > 0) {
                parts.push('changed ' + fields.join(', '));
            }
        }
        if (entry.action === 'resync') {
            parts.push('cause unknown');
        }
        if (entry.cause === 'cascade') {
            parts.push('follows another change');
        }
        if (entry.action !== 'command' && this.failed(entry)) {
            parts.push(this.resultText(entry));
        }
        return parts.join(' · ');
    }

    private matchQuick(): AuditQuickFilter | null {
        const value = this.filters.getRawValue();
        const actions = value.actions.join(',');
        if (value.resourceTypes.length > 0 || value.resourceId.trim() !== '') {
            return null;
        }
        if (value.actor === '' && actions === '') {
            return 'all';
        }
        if (value.actor === '' && actions === 'command') {
            return 'readings';
        }
        if (value.actor === '' && actions === 'rights') {
            return 'rights';
        }
        if (value.actor === ACTOR_ME && actions === '') {
            return 'mine';
        }
        return null;
    }

    private query(offset = 0): AuditQuery {
        const value = this.filters.getRawValue();
        return {
            resource_type: value.resourceTypes,
            resource_id: value.resourceId.trim(),
            actor: value.actor ? [value.actor] : [],
            action: value.actions,
            limit: PAGE_SIZE,
            offset,
        };
    }

    private filter(): AuditFilter {
        const query = this.query();
        return {
            resource_type: query.resource_type ?? [],
            resource_id: query.resource_id ?? '',
            actor: query.actor ?? [],
            action: query.action ?? [],
        };
    }

    private reload(): void {
        this.loading?.unsubscribe();
        this.state = 'loading';
        this.loading = this.audit
            .entries(this.query())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((list) => {
                this.expanded.clear();
                if (list === null) {
                    this.state = 'failed';
                    this.setEntries([]);
                    this.total = 0;
                    this.truncated = false;
                    return;
                }
                this.setEntries(list.entries);
                this.total = list.total;
                this.truncated = list.truncated === true;
                this.state = 'loaded';
            });
    }

    private setEntries(entries: AuditEntry[]): void {
        this.entries = entries;
        this.days = groupByDay(entries, new Date());
    }

    private startLive(): void {
        this.liveRetry?.unsubscribe();
        this.liveSubscription?.unsubscribe();
        this.liveSubscription = this.audit.watch(this.filter()).subscribe({
            next: (entry) => {
                this.liveRetryMs = LIVE_RETRY_MIN_MS;
                this.receive(entry);
            },
            error: () => this.scheduleLiveRetry(),
            complete: () => this.scheduleLiveRetry(),
        });
    }

    /** The feed stays on while the connection is down and reconnects in the background. */
    private scheduleLiveRetry(): void {
        this.liveSubscription = undefined;
        if (!this.live) {
            return;
        }
        this.liveRetry = timer(this.liveRetryMs).subscribe(() => this.startLive());
        this.liveRetryMs = Math.min(this.liveRetryMs * 2, LIVE_RETRY_MAX_MS);
    }

    private stopLive(): void {
        this.liveRetry?.unsubscribe();
        this.liveRetry = undefined;
        this.liveSubscription?.unsubscribe();
        this.liveSubscription = undefined;
        this.liveRetryMs = LIVE_RETRY_MIN_MS;
    }

    private restartLive(): void {
        if (this.live) {
            this.startLive();
        }
    }

    /** New entries go to the top; earlier ones loaded below stay where they are. */
    private receive(entry: AuditEntry): void {
        if (this.entries.some((e) => e.id === entry.id)) {
            return;
        }
        this.setEntries([entry, ...this.entries]);
        this.total += 1;
    }
}

/** Groups entries, already sorted newest first, by their local calendar day. */
export function groupByDay(entries: AuditEntry[], now: Date): AuditDay[] {
    const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const today = dayKey(now);
    const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const days: AuditDay[] = [];
    for (const entry of entries) {
        const date = new Date(entry.time);
        const key = dayKey(date);
        let day = days[days.length - 1];
        if (!day || day.key !== key) {
            day = { key, date, relative: key === today ? 'Today' : key === yesterday ? 'Yesterday' : '', entries: [] };
            days.push(day);
        }
        day.entries.push(entry);
    }
    return days;
}
