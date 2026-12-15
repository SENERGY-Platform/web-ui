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

/*
 * The done event of a module task (process_deployment, device_repository).
 *
 * The task stores its output done_event (e.g. deployment_done_<id>) in the variable
 * <taskId>_done_event. A message catch event can wait for it by senergy:messageName, a JavaScript
 * expression for the message name, here just that variable.
 *
 * The automation-engine sends the done event when the task completes, after the deployment is done
 * or the gateway acknowledged it, and nothing sends it otherwise (pkg/modules/runtime.go, doneEvent).
 * An event waiting for it therefore waits for nothing the completion of the task has not already
 * brought, and the designer no longer appends one. Designs that have one keep working: the engine
 * queues the message for the instance until the event waits.
 */

export const MESSAGE_NAME_ATTRIBUTE = 'senergy:messageName';

/** the variable the output done_event of a task is stored in, and the message name expression */
export function doneEventVariable(taskId: string): string {
    return taskId + '_done_event';
}
