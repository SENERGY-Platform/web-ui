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

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AuditEntry } from './shared/audit.model';
import { jsonDiffLines } from './shared/json-view';
import { JsonLinesComponent } from './json-lines.component';

/** The state an audit entry left behind, with each difference to the state before at the place it occurs. */
@Component({
    selector: 'senergy-audit-details',
    template: '<senergy-json-lines [lines]="lines()"></senergy-json-lines>',
    styles: `
        :host {
            display: block;
            padding: 12px;
            border-radius: 8px;
            background: var(--mat-sys-surface-container-low);
        }
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [JsonLinesComponent],
})
export class AuditDetailsComponent {
    readonly entry = input.required<AuditEntry>();

    readonly lines = computed(() => jsonDiffLines(this.entry().previous ?? undefined, this.entry().current ?? undefined));
}
