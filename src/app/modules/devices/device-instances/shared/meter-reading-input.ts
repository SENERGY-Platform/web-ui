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

/** Upper bound for a typed reading; larger values are taken for a typing error. */
export const MAX_METER_READING = 999999999;

/**
 * Parses a typed reading: digits with at most one decimal separator (comma or point), no sign, no thousands separators.
 * Returns null for anything else and above the maximum.
 */
export function parseMeterReading(text: string): number | null {
    const trimmed = text.trim();
    if (!/^(\d+[.,]?\d*|[.,]\d+)$/.test(trimmed)) {
        return null;
    }
    const value = Number(trimmed.replace(',', '.'));
    return Number.isFinite(value) && value <= MAX_METER_READING ? value : null;
}

/**
 * For a text like "1.234" or "1,234", which reads as 1234 with a thousands separator and as 1.234 with a decimal one,
 * both values; null for any other text.
 */
export function ambiguousReadings(text: string): { whole: number; decimal: number } | null {
    const trimmed = text.trim();
    if (!/^\d+[.,]\d{3}$/.test(trimmed)) {
        return null;
    }
    const whole = Number(trimmed.replace(/[.,]/, ''));
    const decimal = Number(trimmed.replace(',', '.'));
    return whole <= MAX_METER_READING ? { whole, decimal } : null;
}
