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

import { ChangeDetectorRef, DestroyRef, Directive, inject, Input, OnChanges, AfterContentInit, SimpleChanges } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgControl } from '@angular/forms';
import { MtxSelect } from '@ng-matero/extensions/select';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, filter, map } from 'rxjs/operators';
import { PagedSelectConfig, PagedSelectSource } from './paged-select-source';

export type { PagedSelectConfig, PagedSelectPage } from './paged-select-source';

const SEARCH_DEBOUNCE_MS = 250;
/** Share of the loaded items after which scrolling requests the next page. */
const SCROLL_LOAD_THRESHOLD = 0.75;

/**
 * Makes an `<mtx-select>` load its options page by page from the server, search on the
 * server and keep selected values labelled.
 *
 * ```html
 * <mtx-select [senergyPagedSelect]="config" bindValue="id" bindLabel="name" formControlName="x" />
 * ```
 *
 * With `bindValue` the select's values are ids and `config.byIds` resolves those not on a
 * loaded page. Without it the values are the items themselves. `bindValue` must name the
 * property `config.idOf` returns (default `id`).
 */
@Directive({
    selector: '[senergyPagedSelect]',
    standalone: true,
})
export class PagedSelectDirective<T = unknown> implements OnChanges, AfterContentInit {
    @Input('senergyPagedSelect') config!: PagedSelectConfig<T>;

    private readonly host = inject(MtxSelect);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly ngControl = inject(NgControl, { self: true, optional: true });

    private readonly typeahead$ = new Subject<string>();
    private source: PagedSelectSource<T> | undefined;
    private sourceSubs = new Subscription();
    private controlReady = false;

    constructor() {
        // ng-select reads `typeahead.observed` when it filters, so the subscription has to
        // exist before the first keystroke. Setting `items` marks them as used, which keeps
        // mtx-select from replacing them with its (empty) mtx-option list in ngAfterViewInit.
        this.host.typeahead = this.typeahead$;
        this.host.items = [];

        this.typeahead$
            .pipe(
                map(term => term ?? ''),
                debounceTime(SEARCH_DEBOUNCE_MS),
                // Compared with the source, not with the last emission: closing the panel resets
                // the source and ng-select sends an empty term that must not reload again.
                filter(term => !!this.source && term !== this.source.searchTerm),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(term => this.source?.search(term));

        this.host.scrollToEnd.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.source?.loadMore());
        this.host.scroll.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e: { end?: number } | null) => {
            const loaded = this.host.items.length;
            if (loaded > 0 && typeof e?.end === 'number' && e.end >= loaded * SCROLL_LOAD_THRESHOLD) {
                this.source?.loadMore();
            }
        });
        this.host.openEvent.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.source?.open());
        this.host.closeEvent.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.source?.close());
        this.destroyRef.onDestroy(() => this.teardownSource());
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (!changes['config']) {
            return;
        }
        this.teardownSource();
        this.host.items = [];
        this.host.loading = false;
        if (!this.config) {
            this.cdr.markForCheck();
            return;
        }
        const source = new PagedSelectSource<T>(this.config, () => this.host.bindValue || undefined);
        this.source = source;
        this.sourceSubs.add(
            source.items$.subscribe(items => {
                this.host.items = items;
                this.cdr.markForCheck();
            }),
        );
        this.sourceSubs.add(
            source.loading$.subscribe(loading => {
                this.host.loading = loading;
                this.cdr.markForCheck();
            }),
        );
        if (this.controlReady) {
            this.applyValue();
        }
        source.start();
    }

    ngAfterContentInit(): void {
        // FormControlName and NgModel create their control in their own change hooks, which
        // all ran before this hook. The model of NgModel arrives later through valueChanges.
        this.controlReady = true;
        this.applyValue();
        this.ngControl?.valueChanges?.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.applyValue());
    }

    private applyValue(): void {
        const source = this.source;
        if (!source || !this.ngControl) {
            return;
        }
        const raw: unknown = this.ngControl.value;
        const values = (Array.isArray(raw) ? raw : [raw]).filter(v => v !== null && v !== undefined && v !== '');
        if (this.host.bindValue) {
            source.setSelectedKeys(values.map(v => String(v)));
        } else {
            source.setSelectedItems(values as T[]);
        }
    }

    private teardownSource(): void {
        this.sourceSubs.unsubscribe();
        this.sourceSubs = new Subscription();
        this.source?.destroy();
        this.source = undefined;
    }
}
