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

import { inject } from '@angular/core';
import { CanMatchFn, Router, UrlTree } from '@angular/router';
import { AuditService } from './shared/audit.service';

/** Lets only users with read access to the audit log match its route, so its lazy module is not loaded for anyone else. */
export const auditGuard: CanMatchFn = (): boolean | UrlTree => {
    if (inject(AuditService).userHasReadAuthorization()) {
        return true;
    }
    return inject(Router).parseUrl('/');
};
