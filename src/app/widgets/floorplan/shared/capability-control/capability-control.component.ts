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

import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { DeviceGroupCriteriaModel } from 'src/app/modules/devices/device-groups/shared/device-groups.model';
import { FloorplanControlInput, FloorplanControlModel, isOneClickControl, sendsOnChange, stepped, stepperStep } from '../floorplan.model';
import { valueText } from '../floorplan-markers';
import { MatIconButton } from '@angular/material/button';
import { NgClass } from '@angular/common';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { CharacteristicInputComponent } from '../characteristic-input/characteristic-input.component';

/** How long a stepper waits for the next tap before it sends the value */
export const stepperDelay = 800;

export interface CapabilityCommandModel {
  criteria: DeviceGroupCriteriaModel;
  value?: any;
}

/**
 * Operates one controlling function of a device group. Which input is offered follows from the base
 * characteristic of the function's concept, see @link resolveControlInput.
 */
@Component({
    selector: 'senergy-capability-control',
    templateUrl: './capability-control.component.html',
    styleUrl: './capability-control.component.css',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatIconButton, NgClass, MatTooltip, MatIcon, MatSlideToggle, CharacteristicInputComponent]
})
export class CapabilityControlComponent implements OnInit, OnDestroy {
  @Input() control: FloorplanControlModel = {} as FloorplanControlModel;
  /** renders the control without its label, for the tooltip and the table */
  @Input() compact = false;
  /** hides the label in full mode as well, when the surrounding table already shows it */
  @Input() showLabel = true;
  @Input() disabled = false;
  @Output() run = new EventEmitter<CapabilityCommandModel>();

  inputs = FloorplanControlInput;
  valueText = valueText;
  draft: any;
  /** the value the last command asked for, shown until the next refresh confirms it */
  private requested: any;
  private pending = false;
  /** timer id of the stepped value still to be sent, 0 while there is none */
  private stepTimer = 0;

  ngOnInit(): void {
    this.draft = this.control.state;
  }

  /** closing the dialog right after the last tap must not lose the value */
  ngOnDestroy(): void {
    if (this.stepTimer !== 0) {
      this.sendStepped();
    }
  }

  canStep(up: boolean): boolean {
    const bound = up ? this.control.range?.max : this.control.range?.min;
    return bound === undefined || (up ? this.draft < bound : this.draft > bound);
  }

  /** a thermostat runs on battery, so a row of taps becomes a single command */
  step(up: boolean): void {
    this.draft = stepped(this.draft, stepperStep(this.control.characteristic), up, this.control.range);
    window.clearTimeout(this.stepTimer);
    this.stepTimer = window.setTimeout(() => this.sendStepped(), stepperDelay);
  }

  private sendStepped(): void {
    window.clearTimeout(this.stepTimer);
    this.stepTimer = 0;
    this.send(this.draft);
  }

  /** compact places controls into a table row, where only a single click fits */
  get visible(): boolean {
    return !this.compact || isOneClickControl(this.control.input);
  }

  /** whether changing the input is enough, or the user has to confirm the value */
  get needsConfirmation(): boolean {
    return !sendsOnChange(this.control.input);
  }

  get checked(): boolean {
    return this.pending ? !!this.requested : !!this.control.state;
  }

  /** the toggle is rebuilt by the next refresh, until then it shows what it was switched to */
  get syncing(): boolean {
    return this.pending && this.requested !== this.control.state;
  }

  perform(): void {
    this.send();
  }

  /** switches between the two functions without input the toggle was merged from */
  toggle(on: boolean): void {
    this.requested = on;
    this.pending = true;
    const criteria = on ? this.control.criteria : this.control.offCriteria;
    if (criteria === undefined) {
      return;
    }
    this.run.emit({ criteria });
  }

  /** the input finished a change, which only sends right away when no confirmation is needed */
  commit(value: any): void {
    this.draft = value;
    if (this.needsConfirmation) {
      return;
    }
    this.send(value);
  }

  send(value?: any): void {
    this.requested = value;
    this.pending = value !== undefined;
    this.run.emit({ criteria: this.control.criteria, value });
  }
}
