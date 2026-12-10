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

import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { createSpyFromClass, Spy } from 'jasmine-auto-spies';
import { Observable, of, Subject } from 'rxjs';
import { AuditComponent, groupByDay } from './audit.component';
import { AuditService } from './shared/audit.service';
import { AuditEntry, AuditEntryList } from './shared/audit.model';

describe('AuditComponent', () => {
    let fixture: ComponentFixture<AuditComponent>;
    let component: AuditComponent;
    let audit: Spy<AuditService>;
    let answer: Observable<AuditEntryList | null>;
    let live: Subject<AuditEntry>;

    const command = (id: string, value: number): AuditEntry =>
        ({
            id,
            time: '2026-12-09T08:00:00Z',
            actor: { id: 'user-1', name: 'anna', type: 'user' },
            action: 'command',
            resource: { type: 'device', id: 'urn:device:1' },
            previous: { service_id: 'urn:service:read', time: '2026-12-09T07:59:00Z', value: { energy: 1230.1 } },
            current: null,
            details: { input: value },
            result: { code: 200, message: '' },
            cause: 'direct',
        }) as unknown as AuditEntry;

    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

    function create() {
        audit = createSpyFromClass(AuditService);
        audit.actors.and.returnValue(of([{ id: 'user-1', name: 'anna' }]));
        audit.entries.and.callFake(() => answer);
        audit.watch.and.callFake(() => {
            live = new Subject<AuditEntry>();
            return live.asObservable();
        });
        TestBed.configureTestingModule({
            imports: [NoopAnimationsModule, AuditComponent],
            providers: [provideRouter([]), { provide: AuditService, useValue: audit }],
        });
        fixture = TestBed.createComponent(AuditComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    }

    beforeEach(() => {
        answer = of({ entries: [command('e1', 1234.5)], total: 1 });
    });

    it('loads the newest 25 entries and tells a meter reading as a sentence with the value before and after', fakeAsync(() => {
        create();
        tick();
        fixture.detectChanges();

        expect(audit.entries).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [], limit: 25, offset: 0 });
        expect(text()).toContain('anna set the meter reading of');
        expect(text()).toContain('1230.1');
        expect(text()).toContain('1234.5');
        expect(text()).toContain('Accepted');
    }));

    it('loads earlier entries below the ones shown, from the count already loaded', fakeAsync(() => {
        answer = of({ entries: [command('e1', 1)], total: 80 });
        create();
        fixture.detectChanges();
        expect(text()).toContain('Loading earlier changes');

        answer = of({ entries: [command('e1', 1), command('e0', 2)], total: 80 });
        component.loadEarlier();

        expect(audit.entries).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [], limit: 25, offset: 1 });
        expect(component.entries.map((e) => e.id)).toEqual(['e1', 'e0']);
    }));

    it('offers a retry when loading earlier entries fails', fakeAsync(() => {
        answer = of({ entries: [command('e1', 1)], total: 80 });
        create();
        fixture.detectChanges();

        answer = of(null);
        component.loadEarlier();
        fixture.detectChanges();

        expect(text()).toContain('Earlier changes could not be loaded.');
        expect(text()).toContain('Try again');
    }));

    it('shows a single changed value under the sentence without opening the details', fakeAsync(() => {
        const rename = {
            ...command('e2', 0),
            action: 'update',
            previous: { id: 'urn:device:1', name: 'old' },
            current: { id: 'urn:device:1', name: 'new' },
            details: {},
        } as unknown as AuditEntry;
        answer = of({ entries: [rename], total: 1 });
        create();
        fixture.detectChanges();

        const inline = (fixture.nativeElement as HTMLElement).querySelector('.inline-change')?.textContent ?? '';
        expect(inline).toContain('name: "old"');
        expect(inline).toContain('name: "new"');
        expect(text()).not.toContain('was old');
        expect(component.expanded.size).toBe(0);
    }));

    it('says that the total is a lower bound when the server truncated the scan', fakeAsync(() => {
        answer = of({ entries: [command('e1', 1)], total: 1000, truncated: true });
        create();
        fixture.detectChanges();

        expect(text()).toContain('Truncated, too many entries');
    }));

    it('says so when the audit log could not be loaded', fakeAsync(() => {
        answer = of(null);
        create();
        fixture.detectChanges();

        expect(text()).toContain('The audit log could not be loaded.');
    }));

    it('follows new entries live from the start and stops when paused', fakeAsync(() => {
        create();
        fixture.detectChanges();
        expect(component.live).toBeTrue();
        expect(audit.watch).toHaveBeenCalledTimes(1);
        expect(text()).toContain('Following new changes live');

        component.setLive(false);
        fixture.detectChanges();
        expect(live.observed).toBeFalse();
        expect(text()).toContain('Follow live');
    }));

    it('opens the live feed with the current filter and puts a new entry at the top', fakeAsync(() => {
        create();

        expect(audit.watch).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [] });
        live.next(command('e2', 99));
        expect(component.entries.map((e) => e.id)).toEqual(['e2', 'e1']);
        expect(component.total).toBe(2);

        live.next(command('e2', 99));
        expect(component.entries.length).toBe(2);
    }));

    it('groups entries by local day and names today and yesterday', () => {
        const at = (id: string, time: Date) => ({ ...command(id, 1), time: time.toISOString() }) as AuditEntry;
        const now = new Date(2026, 11, 10, 12, 0);
        const days = groupByDay(
            [at('a', new Date(2026, 11, 10, 11, 0)), at('b', new Date(2026, 11, 10, 9, 0)), at('c', new Date(2026, 11, 9, 18, 0)), at('d', new Date(2026, 11, 1, 8, 0))],
            now,
        );

        expect(days.map((d) => d.relative)).toEqual(['Today', 'Yesterday', '']);
        expect(days.map((d) => d.entries.map((e) => e.id))).toEqual([['a', 'b'], ['c'], ['d']]);
    });

    it('sets the whole filter from a shortcut and marks the shortcut that matches the filter', fakeAsync(() => {
        create();
        component.setQuick('readings');
        tick(300);

        expect(audit.entries.calls.mostRecent().args[0]).toEqual({ resource_type: [], resource_id: '', actor: [], action: ['command'], limit: 25, offset: 0 });
        expect(component.quick).toBe('readings');

        component.filters.controls.resourceId.setValue('urn:device:1');
        expect(component.quick).toBeNull();

        component.setQuick('mine');
        tick(300);
        expect(audit.entries.calls.mostRecent().args[0]).toEqual({ resource_type: [], resource_id: '', actor: ['me'], action: [], limit: 25, offset: 0 });
        expect(component.quick).toBe('mine');
    }));

    it('keeps the switch on after a lost connection and reconnects in the background, waiting 2 s and then doubling up to 30 s', fakeAsync(() => {
        create();
        component.setLive(true);
        expect(audit.watch).toHaveBeenCalledTimes(1);

        live.error(new Error('connection lost'));
        fixture.detectChanges();
        expect(component.live).toBeTrue();
        expect(text()).not.toContain('Live updates stopped');

        tick(1999);
        expect(audit.watch).toHaveBeenCalledTimes(1);
        tick(1);
        expect(audit.watch).toHaveBeenCalledTimes(2);

        live.error(new Error('connection lost'));
        tick(3999);
        expect(audit.watch).toHaveBeenCalledTimes(2);
        tick(1);
        expect(audit.watch).toHaveBeenCalledTimes(3);

        for (let i = 0; i < 5; i++) {
            live.error(new Error('connection lost'));
            tick(30000);
        }
        expect(audit.watch.calls.count()).toBe(8);
        component.setLive(false);
        tick(60000);
        expect(audit.watch.calls.count()).toBe(8);
    }));

    it('reconnects with the wait reset after an entry arrives', fakeAsync(() => {
        create();
        component.setLive(true);
        live.error(new Error('connection lost'));
        tick(2000);
        live.error(new Error('connection lost'));
        tick(4000);
        live.next(command('e3', 5));
        live.error(new Error('connection lost'));
        tick(2000);
        expect(audit.watch.calls.count()).toBe(4);
    }));

    it('applies the action filter to the list and to the live feed', fakeAsync(() => {
        create();
        component.filters.controls.actions.setValue(['command', 'apply']);
        tick(300);

        expect(audit.entries.calls.mostRecent().args[0]).toEqual({ resource_type: [], resource_id: '', actor: [], action: ['command', 'apply'], limit: 25, offset: 0 });
        component.setLive(true);
        expect(audit.watch).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: ['command', 'apply'] });
    }));
});
