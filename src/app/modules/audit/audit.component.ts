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

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButton } from '@angular/material/button';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { debounceTime, Subscription, timer } from 'rxjs';
import { AuditService } from './shared/audit.service';
import {
    actorLabel,
    AUDIT_ACTIONS,
    AUDIT_ACTION_LABELS,
    AUDIT_RESOURCE_TYPES,
    AuditActorInfo,
    AuditEntry,
    AuditFilter,
    AuditQuery,
    commandInput,
    commandPrevious,
    resultLabel,
    valueLabel,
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

@Component({
    selector: 'senergy-audit',
    templateUrl: './audit.component.html',
    styleUrls: ['./audit.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [
        DatePipe,
        RouterLink,
        ReactiveFormsModule,
        MatButton,
        MatFormField,
        MatLabel,
        MatInput,
        MatSelect,
        MatOption,
        MatPaginator,
        MatSlideToggle,
    ],
})
export class AuditComponent implements OnInit {
    private audit = inject(AuditService);
    private destroyRef = inject(DestroyRef);

    readonly resourceTypes = AUDIT_RESOURCE_TYPES;
    readonly pageSizeOptions = [25, 50, 100];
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
    total = 0;
    truncated = false;
    pageIndex = 0;
    pageSize = this.pageSizeOptions[0];
    state: 'loading' | 'loaded' | 'failed' = 'loading';
    expanded = new Set<string>();

    live = false;

    private loading?: Subscription;
    private liveSubscription?: Subscription;
    private liveRetry?: Subscription;
    private liveRetryMs = LIVE_RETRY_MIN_MS;

    ngOnInit(): void {
        this.destroyRef.onDestroy(() => this.stopLive());
        this.audit.actors().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((actors) => (this.actors = actors));
        this.filters.valueChanges.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.pageIndex = 0;
            this.restartLive();
            this.reload();
        });
        this.reload();
    }

    onPage(event: PageEvent): void {
        this.pageIndex = event.pageIndex;
        this.pageSize = event.pageSize;
        this.reload();
    }

    toggleExpanded(id: string): void {
        if (this.expanded.has(id)) {
            this.expanded.delete(id);
        } else {
            this.expanded.add(id);
        }
    }

    setLive(on: boolean): void {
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

    actorName(entry: AuditEntry): string {
        return actorLabel(entry.actor);
    }

    resultText(entry: AuditEntry): string {
        return resultLabel(entry.result);
    }

    /** Input and previous value of a device command, the only entries with a value of their own. */
    commandValue(entry: AuditEntry): string {
        return valueLabel(commandInput(entry));
    }

    commandPreviousValue(entry: AuditEntry): string {
        return valueLabel(commandPrevious(entry));
    }

    json(value: unknown): string {
        return value === null || value === undefined ? '-' : JSON.stringify(value, null, 2);
    }

    private query(): AuditQuery {
        const value = this.filters.getRawValue();
        return {
            resource_type: value.resourceTypes,
            resource_id: value.resourceId.trim(),
            actor: value.actor ? [value.actor] : [],
            action: value.actions,
            limit: this.pageSize,
            offset: this.pageIndex * this.pageSize,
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
                    this.entries = [];
                    this.total = 0;
                    this.truncated = false;
                    return;
                }
                this.entries = list.entries;
                this.total = list.total;
                this.truncated = list.truncated === true;
                this.state = 'loaded';
            });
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

    /** The switch stays on while the connection is down; the feed reconnects in the background. */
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

    /** New entries go to the top of the first page only; on other pages the table would shift under the reader. */
    private receive(entry: AuditEntry): void {
        if (this.pageIndex !== 0 || this.entries.some((e) => e.id === entry.id)) {
            return;
        }
        this.entries = [entry, ...this.entries].slice(0, this.pageSize);
        this.total += 1;
    }
}
