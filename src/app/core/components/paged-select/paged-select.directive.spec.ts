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

import { ChangeDetectionStrategy, Component, ViewChild } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MtxSelect } from '@ng-matero/extensions/select';
import { Observable, Subject, throwError } from 'rxjs';
import { PagedSelectDirective } from './paged-select.directive';
import { PagedSelectConfig, PagedSelectPage } from './paged-select-source';

interface Item {
    id: string;
    name: string;
}

const item = (n: number): Item => ({ id: String(n), name: 'item ' + n });
const range = (from: number, to: number): Item[] => Array.from({ length: to - from + 1 }, (_, i) => item(from + i));

interface PageCall {
    search: string;
    limit: number;
    offset: number;
    result: Subject<PagedSelectPage<Item>>;
}

class Backend {
    pageCalls: PageCall[] = [];
    byIdsCalls: { ids: string[]; result: Subject<Item[]> }[] = [];
    nextPageError = false;

    config: PagedSelectConfig<Item> = {
        pageSize: 3,
        page: (search, limit, offset) => {
            if (this.nextPageError) {
                this.nextPageError = false;
                return throwError(() => new Error('boom'));
            }
            const result = new Subject<PagedSelectPage<Item>>();
            this.pageCalls.push({ search, limit, offset, result });
            return result as Observable<PagedSelectPage<Item>>;
        },
        byIds: ids => {
            const result = new Subject<Item[]>();
            this.byIdsCalls.push({ ids, result });
            return result;
        },
    };

    last(): PageCall {
        return this.pageCalls[this.pageCalls.length - 1];
    }
}

@Component({
    template: `<mtx-select
        [senergyPagedSelect]="config"
        [formControl]="control"
        [multiple]="multiple"
        [bindValue]="bindValue"
        bindLabel="name"
    />`,
    imports: [MtxSelect, PagedSelectDirective, ReactiveFormsModule],
    // The test mutates host properties, which only a default-strategy host picks up.
    changeDetection: ChangeDetectionStrategy.Default,
})
class HostComponent {
    @ViewChild(MtxSelect, { static: true }) select!: MtxSelect;
    config: PagedSelectConfig<Item> | undefined;
    control = new FormControl<unknown>(null);
    multiple = false;
    bindValue: string | undefined = 'id';
}

describe('PagedSelectDirective', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;
    let backend: Backend;

    const ids = (): string[] => host.select.items.map((i: Item) => i.id);
    const create = (setup?: (h: HostComponent) => void): void => {
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        host.config = backend.config;
        setup?.(host);
        fixture.detectChanges();
    };
    const answer = (call: PageCall, items: Item[], total?: number, received?: number): void => {
        call.result.next({ items, total, received });
        call.result.complete();
        fixture.detectChanges();
    };

    beforeEach(() => {
        backend = new Backend();
        TestBed.configureTestingModule({ imports: [HostComponent] });
    });

    it('loads the first page with an empty search', fakeAsync(() => {
        create();
        expect(backend.pageCalls.length).toBe(1);
        expect(backend.last()).toEqual(jasmine.objectContaining({ search: '', limit: 3, offset: 0 }));
        expect(host.select.loading).toBeTrue();

        answer(backend.last(), range(1, 3), 10);
        expect(ids()).toEqual(['1', '2', '3']);
        expect(host.select.loading).toBeFalse();
    }));

    it('searches on the server after the debounce and drops a stale answer', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);

        host.select.typeahead!.next('a');
        host.select.typeahead!.next('ab');
        tick(249);
        expect(backend.pageCalls.length).toBe(1);
        tick(1);
        expect(backend.pageCalls.length).toBe(2);
        expect(backend.last()).toEqual(jasmine.objectContaining({ search: 'ab', offset: 0 }));
        const stale = backend.last();

        host.select.typeahead!.next('abc');
        tick(250);
        expect(backend.last().search).toBe('abc');

        answer(stale, [item(90)], 1);
        expect(ids()).toEqual(['1', '2', '3']);
        answer(backend.last(), [item(91)], 1);
        expect(ids()).toEqual(['91']);
    }));

    it('pages on scrollToEnd until total is reached', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 7);

        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(3);
        answer(backend.last(), range(4, 6), 7);
        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(6);
        answer(backend.last(), range(7, 7), 7);
        expect(ids()).toEqual(['1', '2', '3', '4', '5', '6', '7']);

        const calls = backend.pageCalls.length;
        host.select.scrollToEnd.emit();
        expect(backend.pageCalls.length).toBe(calls);
    }));

    it('stops after a short page when no total is given', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3));
        host.select.scrollToEnd.emit();
        answer(backend.last(), range(4, 5));
        const calls = backend.pageCalls.length;
        host.select.scrollToEnd.emit();
        expect(backend.pageCalls.length).toBe(calls);
        expect(ids().length).toBe(5);
    }));

    it('keeps asking without total while pages are full', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3));
        host.select.scrollToEnd.emit();
        answer(backend.last(), range(4, 6));
        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(6);
    }));

    it('loads the next page on scroll past 75 percent of the loaded items only', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        host.select.scroll.emit({ start: 0, end: 2 });
        expect(backend.pageCalls.length).toBe(1);
        host.select.scroll.emit({ start: 0, end: 3 });
        expect(backend.pageCalls.length).toBe(2);
    }));

    it('never has two page requests at once', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        host.select.scrollToEnd.emit();
        host.select.scrollToEnd.emit();
        host.select.scroll.emit({ start: 0, end: 3 });
        expect(backend.pageCalls.length).toBe(2);
        answer(backend.last(), range(4, 6), 10);
        host.select.scrollToEnd.emit();
        expect(backend.pageCalls.length).toBe(3);
    }));

    it('de-duplicates items that appear on two pages', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        host.select.scrollToEnd.emit();
        answer(backend.last(), range(3, 5), 10);
        expect(ids()).toEqual(['1', '2', '3', '4', '5']);
        // the offset counts what the server delivered, not the de-duplicated list
        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(6);
    }));

    it('resolves a selected id outside the pages via byIds and shows it first', fakeAsync(() => {
        create(h => h.control.setValue('42'));
        expect(backend.byIdsCalls.map(c => c.ids)).toEqual([['42']]);
        answer(backend.last(), range(1, 3), 10);
        backend.byIdsCalls[0].result.next([item(42)]);
        fixture.detectChanges();
        tick(); // NgModel inside mtx-select writes its value in a microtask
        fixture.detectChanges();

        expect(ids()).toEqual(['42', '1', '2', '3']);
        expect(host.select.ngSelect.selectedItems[0]?.label).toBe('item 42');

        // not asked again for the same id, neither on a value change nor on a search
        host.control.setValue('42');
        host.select.typeahead!.next('x');
        tick(250);
        expect(backend.byIdsCalls.length).toBe(1);
    }));

    it('resolves several ids of a multiple select in one byIds call and skips loaded ones', fakeAsync(() => {
        create(h => (h.multiple = true));
        answer(backend.last(), range(1, 3), 10);
        host.control.setValue(['2', '40', '41']);
        expect(backend.byIdsCalls.map(c => c.ids)).toEqual([['40', '41']]);
        backend.byIdsCalls[0].result.next([item(40), item(41)]);
        expect(ids()).toEqual(['40', '41', '1', '2', '3']);
    }));

    it('does nothing for unresolved ids when byIds is missing', fakeAsync(() => {
        delete backend.config.byIds;
        create(h => h.control.setValue('42'));
        answer(backend.last(), range(1, 3), 10);
        expect(ids()).toEqual(['1', '2', '3']);
    }));

    it('puts an object value without bindValue into the list without calling byIds', fakeAsync(() => {
        create(h => {
            h.bindValue = undefined;
            h.control.setValue(item(42));
        });
        answer(backend.last(), range(1, 3), 10);
        expect(ids()).toEqual(['42', '1', '2', '3']);
        expect(backend.byIdsCalls.length).toBe(0);
    }));

    it('uses the selected object as the list entry when the same id is on a page', fakeAsync(() => {
        const selected = { id: '2', name: 'item 2' };
        create(h => {
            h.bindValue = undefined;
            h.control.setValue(selected);
        });
        answer(backend.last(), range(1, 3), 10);
        expect(ids()).toEqual(['1', '2', '3']);
        expect(host.select.items[1]).toBe(selected);
    }));

    it('reloads page 1 on close after a search', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        host.select.typeahead!.next('ab');
        tick(250);
        answer(backend.last(), [item(91)], 1);

        host.select.closeEvent.emit();
        expect(backend.last()).toEqual(jasmine.objectContaining({ search: '', offset: 0 }));
        const calls = backend.pageCalls.length;
        // ng-select reports the cleared term as well; it must not load a third time
        host.select.typeahead!.next(null as unknown as string);
        tick(250);
        expect(backend.pageCalls.length).toBe(calls);
        answer(backend.last(), range(1, 3), 10);
        expect(ids()).toEqual(['1', '2', '3']);
    }));

    it('cuts the unsearched list back to the first page on close', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        host.select.scrollToEnd.emit();
        answer(backend.last(), range(4, 6), 10);
        expect(ids().length).toBe(6);

        const calls = backend.pageCalls.length;
        host.select.closeEvent.emit();
        expect(backend.pageCalls.length).toBe(calls);
        expect(ids()).toEqual(['1', '2', '3']);

        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(3);
    }));

    it('keeps the list when a request fails and still searches afterwards', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);

        backend.nextPageError = true;
        host.select.scrollToEnd.emit();
        expect(ids()).toEqual(['1', '2', '3']);
        expect(host.select.loading).toBeFalse();

        host.select.typeahead!.next('ab');
        tick(250);
        answer(backend.last(), [item(91)], 1);
        expect(ids()).toEqual(['91']);
    }));

    it('lets the same search be typed again after it failed, and keeps the list until then', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);

        backend.nextPageError = true;
        host.select.typeahead!.next('abc');
        tick(250);
        expect(ids()).toEqual(['1', '2', '3']);
        expect(host.select.loading).toBeFalse();

        const calls = backend.pageCalls.length;
        host.select.typeahead!.next('abc');
        tick(250);
        expect(backend.pageCalls.length).toBe(calls + 1);
        expect(backend.last()).toEqual(jasmine.objectContaining({ search: 'abc', offset: 0 }));
        answer(backend.last(), [item(91)], 1);
        expect(ids()).toEqual(['91']);
    }));

    it('does not end the list when the server page was full before a client filter, and offsets by the raw count', fakeAsync(() => {
        backend.config.pageSize = 100;
        create();
        answer(backend.last(), range(1, 99), undefined, 100);
        expect(ids().length).toBe(99);

        host.select.scrollToEnd.emit();
        expect(backend.last().offset).toBe(100);
    }));

    it('reloads page 1 when the config changes', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        const other = new Backend();
        host.config = other.config;
        fixture.detectChanges();
        expect(other.pageCalls.length).toBe(1);
        expect(ids()).toEqual([]);
        answer(other.last(), [item(77)], 1);
        expect(ids()).toEqual(['77']);
    }));

    it('does not request after destroy', fakeAsync(() => {
        create();
        answer(backend.last(), range(1, 3), 10);
        const select = host.select;
        fixture.destroy();
        select.scrollToEnd.emit();
        select.typeahead!.next('x');
        tick(250);
        expect(backend.pageCalls.length).toBe(1);
    }));
});
