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
import { AuditComponent } from './audit.component';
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

    it('loads the first page of 25 entries and shows them with the value and the value before', fakeAsync(() => {
        create();
        tick();
        fixture.detectChanges();

        expect(audit.entries).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [], limit: 25, offset: 0 });
        expect(text()).toContain('anna');
        expect(text()).toContain('Set: 1234.5');
        expect(text()).toContain('Before: {"energy":1230.1}');
    }));

    it('asks the next page with its offset when the page changes', fakeAsync(() => {
        create();
        component.onPage({ pageIndex: 2, pageSize: 25, length: 80 });

        expect(audit.entries).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [], limit: 25, offset: 50 });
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

    it('opens the live feed with the current filter and puts a new entry at the top of the first page', fakeAsync(() => {
        create();
        component.setLive(true);

        expect(audit.watch).toHaveBeenCalledWith({ resource_type: [], resource_id: '', actor: [], action: [] });
        live.next(command('e2', 99));
        expect(component.entries.map((e) => e.id)).toEqual(['e2', 'e1']);
        expect(component.total).toBe(2);

        live.next(command('e2', 99));
        expect(component.entries.length).toBe(2);
    }));

    it('leaves the table as it is on pages other than the first', fakeAsync(() => {
        create();
        component.setLive(true);
        component.onPage({ pageIndex: 1, pageSize: 25, length: 80 });

        live.next(command('e2', 99));
        expect(component.entries.map((e) => e.id)).toEqual(['e1']);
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
