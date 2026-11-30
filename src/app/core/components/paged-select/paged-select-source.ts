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

import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';

export interface PagedSelectPage<T> {
    items: T[];
    total?: number;
    /** Number of items the server returned for this page before the caller filtered them; the end is detected from it when set. */
    received?: number;
}

export interface PagedSelectConfig<T> {
    /** One page of the list for a search term, sorted the way the select shows it. */
    page(search: string, limit: number, offset: number): Observable<PagedSelectPage<T>>;

    /** Items for selected values that are not in the loaded pages. Needed when bindValue is set. */
    byIds?(ids: string[]): Observable<T[]>;

    /** Identity of an item, default `item.id`. */
    idOf?(item: T): string;

    pageSize?: number; // default 100
}

export const PAGED_SELECT_DEFAULT_PAGE_SIZE = 100;

/**
 * Page state of one paged select: the pages loaded for the current search, the
 * selected items and the merged list the select shows (selected items that are
 * not on a loaded page first, then the loaded pages, each item once by id).
 *
 * Free of Angular so the sequencing (one request at a time, stale answers dropped,
 * end detection) can be tested without a component.
 */
export class PagedSelectSource<T> {
    private readonly itemsSubject = new BehaviorSubject<T[]>([]);
    private readonly loadingSubject = new BehaviorSubject<boolean>(false);
    readonly items$: Observable<T[]> = this.itemsSubject.asObservable();
    readonly loading$: Observable<boolean> = this.loadingSubject.asObservable();

    private readonly limit: number;
    private term = '';
    /** The term of the list in `serverItems`; a failed search gives the term back to it. */
    private loadedTerm = '';
    /** Items of the pages loaded for `term`, de-duplicated. */
    private serverItems: T[] = [];
    /** Number of items the server delivered for `term`, the offset of the next page. */
    private received = 0;
    private ended = false;
    private loadedOnce = false;
    private pageSub: Subscription | undefined;
    private pageIsReset = false;

    /** Selected items resolved so far, by key (the bound value). */
    private selected = new Map<string, T>();
    private selectedKeys: string[] = [];
    /** Ids already asked of byIds, so a value is fetched once. */
    private readonly requestedIds = new Set<string>();
    private readonly byIdsSubs = new Set<Subscription>();
    private destroyed = false;

    /**
     * @param bindValue Property the select binds (host `bindValue`) or undefined when the
     *                  select's value is the item itself. Read on every use, the input
     *                  can be set after construction.
     */
    constructor(
        private readonly config: PagedSelectConfig<T>,
        private readonly bindValue: () => string | undefined = () => undefined,
    ) {
        this.limit = config.pageSize && config.pageSize > 0 ? config.pageSize : PAGED_SELECT_DEFAULT_PAGE_SIZE;
    }

    get searchTerm(): string {
        return this.term;
    }

    get isLoading(): boolean {
        return this.loadingSubject.value;
    }

    get currentItems(): T[] {
        return this.itemsSubject.value;
    }

    /** Loads page 1 for the current search term. */
    start(): void {
        this.request(true);
    }

    /** Replaces the list by page 1 of a new search. A term equal to the current one is ignored. */
    search(term: string): void {
        if (this.destroyed || term === this.term) {
            return;
        }
        this.term = term;
        this.request(true);
    }

    /** Loads the next page; ignored while a request runs or when the end is reached. */
    loadMore(): void {
        if (this.destroyed || this.isLoading || this.ended) {
            return;
        }
        this.request(false);
    }

    /** The panel opened: retry page 1 when it never arrived. */
    open(): void {
        if (!this.destroyed && !this.loadedOnce && !this.isLoading) {
            this.request(true);
        }
    }

    /**
     * The panel closed: forget the search and show page 1 again. A list that came from a
     * search is reloaded, the unsearched list is cut back to its first page.
     */
    close(): void {
        if (this.destroyed) {
            return;
        }
        if (this.term !== '') {
            this.term = '';
            this.request(true);
            return;
        }
        if (this.isLoading && !this.pageIsReset) {
            this.pageSub?.unsubscribe();
        }
        if (this.serverItems.length > this.limit) {
            this.serverItems = this.serverItems.slice(0, this.limit);
            this.received = this.limit;
            this.ended = false;
            this.publish();
        }
    }

    /** Selected values when the select binds a property: the values are ids. */
    setSelectedKeys(keys: string[]): void {
        if (this.destroyed) {
            return;
        }
        this.selectedKeys = keys;
        const known = new Map<string, T>();
        for (const item of this.serverItems) {
            known.set(this.keyOf(item), item);
        }
        const next = new Map<string, T>();
        const missing: string[] = [];
        for (const key of keys) {
            const item = this.selected.get(key) ?? known.get(key);
            if (item !== undefined) {
                next.set(key, item);
            } else if (!this.requestedIds.has(key)) {
                missing.push(key);
            }
        }
        this.selected = next;
        this.publish();
        this.fetchMissing(missing);
    }

    /** Selected values when the select's value is the item itself. */
    setSelectedItems(items: T[]): void {
        if (this.destroyed) {
            return;
        }
        this.selectedKeys = [];
        this.selected = new Map();
        for (const item of items) {
            const key = this.idOf(item);
            this.selectedKeys.push(key);
            this.selected.set(key, item);
        }
        this.publish();
    }

    destroy(): void {
        this.destroyed = true;
        this.pageSub?.unsubscribe();
        this.byIdsSubs.forEach(s => s.unsubscribe());
        this.byIdsSubs.clear();
        this.itemsSubject.complete();
        this.loadingSubject.complete();
    }

    private request(reset: boolean): void {
        this.pageSub?.unsubscribe();
        const offset = reset ? 0 : this.received;
        const term = this.term;
        this.pageIsReset = reset;
        this.loadingSubject.next(true);
        this.pageSub = this.config
            .page(term, this.limit, offset)
            .pipe(finalize(() => this.loadingSubject.next(false)))
            .subscribe({
                next: page => {
                    const items = page?.items ?? [];
                    const received = page?.received ?? items.length;
                    if (reset) {
                        this.serverItems = [];
                        this.received = 0;
                        this.loadedTerm = term;
                    }
                    this.received += received;
                    this.serverItems = this.dedupe([...this.serverItems, ...items]);
                    this.ended = (page?.total !== undefined && this.received >= page.total) || received < this.limit;
                    this.loadedOnce = true;
                    this.publish();
                },
                // The list stays as it is. A failed search gives the term back to the list on screen,
                // so the same term typed again is a new search.
                error: () => {
                    if (reset) {
                        this.term = this.loadedTerm;
                    }
                },
            });
    }

    private fetchMissing(missing: string[]): void {
        if (missing.length === 0 || !this.config.byIds) {
            return;
        }
        missing.forEach(id => this.requestedIds.add(id));
        const sub = this.config.byIds(missing).subscribe({
            next: items => {
                for (const item of items ?? []) {
                    const key = this.keyOf(item);
                    if (this.selectedKeys.includes(key)) {
                        this.selected.set(key, item);
                    }
                }
                this.publish();
            },
            error: () => missing.forEach(id => this.requestedIds.delete(id)),
        });
        this.byIdsSubs.add(sub);
        sub.add(() => this.byIdsSubs.delete(sub));
    }

    private publish(): void {
        const selected = this.selectedKeys.map(k => this.selected.get(k)).filter((i): i is T => i !== undefined);
        const selectedById = new Map(selected.map(i => [this.idOf(i), i] as const));
        const onPage = new Set<string>();
        // Without bindValue the selected object itself must be the list entry, or the
        // select cannot tell which entry is selected.
        const page = this.serverItems.map(item => {
            const id = this.idOf(item);
            onPage.add(id);
            return !this.bindValue() && selectedById.has(id) ? selectedById.get(id)! : item;
        });
        const extras = this.dedupe(selected.filter(i => !onPage.has(this.idOf(i))));
        this.itemsSubject.next([...extras, ...page]);
    }

    private dedupe(items: T[]): T[] {
        const seen = new Set<string>();
        const result: T[] = [];
        for (const item of items) {
            const id = this.idOf(item);
            if (!seen.has(id)) {
                seen.add(id);
                result.push(item);
            }
        }
        return result;
    }

    private idOf(item: T): string {
        return this.config.idOf ? this.config.idOf(item) : String((item as { id?: unknown }).id);
    }

    /** The value the select holds for an item: its bound property, else its id. */
    private keyOf(item: T): string {
        const prop = this.bindValue();
        if (!prop) {
            return this.idOf(item);
        }
        const value = prop.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | null | undefined)?.[k], item);
        return String(value);
    }
}
