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

import { ambiguousReadings, MAX_METER_READING, parseMeterReading } from './meter-reading-input';

describe('parseMeterReading', () => {
    it('takes a comma and a point as the decimal separator', () => {
        expect(parseMeterReading('12,5')).toBe(12.5);
        expect(parseMeterReading('12.5')).toBe(12.5);
        expect(parseMeterReading(' 1234 ')).toBe(1234);
        expect(parseMeterReading('0,125')).toBe(0.125);
        expect(parseMeterReading(',5')).toBe(0.5);
    });

    it('rejects everything that is not a plain non-negative number', () => {
        for (const text of ['', ' ', '-5', '+5', '1.234,5', '1,2,3', '1 000', '1e3', 'abc', '12,5 m3', '.', ',']) {
            expect(parseMeterReading(text)).withContext(text).toBeNull();
        }
    });

    it('accepts the maximum and rejects anything above', () => {
        expect(parseMeterReading(String(MAX_METER_READING))).toBe(MAX_METER_READING);
        expect(parseMeterReading(String(MAX_METER_READING + 1))).toBeNull();
        expect(parseMeterReading('99999999999999999999')).toBeNull();
    });
});

describe('ambiguousReadings', () => {
    it('gives both readings for exactly one separator followed by three digits', () => {
        expect(ambiguousReadings('1.234')).toEqual({ whole: 1234, decimal: 1.234 });
        expect(ambiguousReadings('1,234')).toEqual({ whole: 1234, decimal: 1.234 });
        expect(ambiguousReadings(' 12,500 ')).toEqual({ whole: 12500, decimal: 12.5 });
    });

    it('is null for every other text, valid or not', () => {
        for (const text of ['12.', '.5', '12,5', '1.2345', '1.23', '1.234,5', '1e5', '1234', '', 'abc']) {
            expect(ambiguousReadings(text)).withContext(text).toBeNull();
        }
    });

    it('agrees with the parser on the neighbours', () => {
        expect(parseMeterReading('12.')).toBe(12);
        expect(parseMeterReading('.5')).toBe(0.5);
        expect(parseMeterReading('1.234')).toBe(1.234);
        expect(parseMeterReading('1.234,5')).toBeNull();
        expect(parseMeterReading('1e5')).toBeNull();
    });
});
