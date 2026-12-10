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

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { JsonLine } from './shared/json-view';

/** JSON lines with syntax highlighting; removed and added lines are marked in the gutter and by background. */
@Component({
    selector: 'senergy-json-lines',
    template: '<pre class="json">@for (line of lines(); track $index) {<span class="line" [class]="line.kind">@for (token of line.tokens; track $index) {<span [class]="token.kind">{{ token.text }}</span>}</span>}</pre>',
    styles: `
        :host { display: block; min-width: 0; }
        .json {
            margin: 0;
            font-family: ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace;
            font-size: 12px;
            line-height: 1.6;
            white-space: pre-wrap;
            word-break: break-word;
        }
        .line { display: block; position: relative; padding-left: 20px; border-radius: 3px; }
        .line::before { position: absolute; left: 6px; color: var(--mat-sys-on-surface-variant); }
        /* Removed and added differ in lightness and gutter sign, not only in hue. */
        .line.removed { background: #fbe9e3; }
        .line.removed::before { content: '-'; color: #a33d14; }
        .line.added { background: #e7f0fb; }
        .line.added::before { content: '+'; color: #2a5f9e; }
        .key { color: var(--mat-sys-primary); }
        .string { color: #1e6b34; }
        .number { color: #8a3410; }
        .literal { color: #5b3a8c; font-weight: 600; }
        .punctuation { color: var(--mat-sys-on-surface-variant); }
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class JsonLinesComponent {
    readonly lines = input.required<JsonLine[]>();
}
