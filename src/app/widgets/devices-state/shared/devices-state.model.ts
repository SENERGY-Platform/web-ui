/*
 * Copyright 2020 InfAI (CC SES)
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

import { LocationModel } from 'src/app/modules/devices/locations/shared/locations.model';

export interface DevicesStateModel {
    connected: number;
    disconnected: number;
    unknown: number;
    count: number;
}

export interface DevicesStatePropertiesModel {
    deviceState?: {
        location?: Partial<LocationModel>;
        filter_inactive: boolean;
        /** Leaves out devices the connection log has no state for, so the Unknown row is not shown. */
        filter_unmonitored?: boolean;
    }
}
