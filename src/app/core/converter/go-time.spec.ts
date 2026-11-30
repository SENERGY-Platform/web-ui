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

import { formatRfc3339, GoTimeError, parseGoTime, parseTimeLiteral, RFC3339 } from './go-time';

// Expected values: the Go converter run with TZ=UTC. Generator (not part of
// the repository): /tmp/claude-1000/-home-jonah-dev-ses-senergy-web-ui/8d3ba502-e8d7-45a8-8d75-c69be1b66006/scratchpad/converter-reference/main.go
// The same tables, run through the whole converter, are in converter.spec.ts.

describe('go-time', () => {
  describe('parseGoTime(RFC3339)', () => {
    const parse = (s: string) => {
      const t = parseGoTime(RFC3339, s);
      return [Number(t.unix), t.nsec];
    };

    it('parses zones and fractions', () => {
      expect(parse('2024-05-06T07:08:09Z')).toEqual([1714979289, 0]);
      expect(parse('2024-05-06T07:08:09.123456789Z')).toEqual([1714979289, 123456789]);
      expect(parse('2024-05-06T07:08:09.1234567891234Z')).toEqual([1714979289, 123456789]);
      expect(parse('2024-05-06T07:08:09,5Z')).toEqual([1714979289, 500000000]);
      expect(parse('2024-05-06T07:08:09+02:00')).toEqual([1714972089, 0]);
      expect(parse('2024-05-06T07:08:09-05:30')).toEqual([1714999089, 0]);
      expect(parse('1969-12-31T23:59:59.5Z')).toEqual([-1, 500000000]);
      expect(parse('0001-01-01T00:00:00Z')).toEqual([-62135596800, 0]);
    });

    it('accepts the zone offsets Go accepts: 24 hours and 60 minutes', () => {
      expect(parse('2024-05-06T07:08:09+24:00')).toEqual([1714892889, 0]);
      expect(parse('2024-05-06T07:08:09+00:60')).toEqual([1714975689, 0]);
    });

    it('rejects what Go rejects', () => {
      for (const bad of [
        '2024-05-06t07:08:09Z',
        '2024-05-06T07:08:09z',
        '2024-05-06 07:08:09Z',
        '2024-02-30T00:00:00Z',
        '2023-02-29T00:00:00Z',
        '2024-12-31T23:59:60Z',
        '2024-05-06T24:00:00Z',
        '2024-13-01T00:00:00Z',
        '2024-05-06T07:08:09+0200',
        '2024-05-06T07:08:09.Z',
        '2024-05-06T07:08:09',
        '2024-05-06T07:08:09Z ',
        ' 2024-05-06T07:08:09Z',
        '2024-5-6T07:08:09Z',
        '2024-05-06T07:08:09+25:00',
        '2024-05-06T07:08:09+24:61',
        '',
      ]) {
        expect(() => parse(bad)).withContext(bad).toThrowError(GoTimeError);
      }
    });
  });

  describe('parseTimeLiteral', () => {
    // formula-literal rows of the Go probe: the float64 Unix seconds
    const table: [string, number | null][] = [
      ['2024-05-06', 1714953600],
      ['2024-05-06 07:08', 1714979280],
      ['2024-05-06 07:08:09', 1714979289],
      ['2024-05-06 07:08:09+02:00', 1714972089],
      ['2024-05-06 07:08:09.123', 1714979289],
      ['2024-05-06T07Z', 1714978800],
      ['2024-05-06T07+0200', 1714971600],
      ['2024-05-06T07:08Z', 1714979280],
      ['2024-05-06T07:08:09+0200', 1714972089],
      ['2024-05-06T07:08:09-0530', 1714999089],
      ['2024-05-06T07:08:09.5+0200', 1714972089],
      ['2024-05-06T07:08:09+02:00', 1714972089],
      ['2024-05-06T07:08:09+2400', 1714892889],
      ['Mon Jan  2 15:04:05 2006', 1136214245],
      ['Mon Jan 2 15:04:05 2006', 1136214245],
      ['mon jan 2 15:04:05 2006', 1136214245],
      ['Tue Jan 2 15:04:05 2006', 1136214245],
      ['Mon Jan 2 15:04:05 MST 2006', 1136214245],
      ['Mon Jan 2 15:04:05 GMT+3 2006', 1136214245],
      ['Mon Jan 02 15:04:05 -0700 2006', 1136239445],
      ['Mon Jan 02 15:04:05 +0200 2006', 1136207045],
      ['Mon Jan 2 15:04:05.123 2006', 1136214245],
      ['3:04PM', -62167164960],
      ['12:00AM', -62167219200],
      ['12:30PM', -62167174200],
      ['0:30AM', -62167217400],
      ['2024-05-06 7:08', 1714979280],
      ['2024-05-06  07:08', 1714979280],
      ['0000-01-01', -62167219200],
      ['1969-12-31 23:59:59', -1],
      // strings that are not dates
      ['2024-05-06T07:08:09.Z', null],
      ['Mon Jan 2 15:04:05 2006 ', null],
      ['Mon Jan 32 15:04:05 2006', null],
      ['Mon Feb 30 15:04:05 2006', null],
      ['13:00PM', null],
      ['3:04pm', null],
      ['3:4PM', null],
      ['2024-02-30', null],
      ['2024-5-6', null],
      ['2024-05-06T07:08:09', null],
      ['2024-05-06 07:8', null],
      ['2024-05-06 07:08:09 +02:00', null],
      ['2024-05-06 24:00', null],
      ['2024-05-06T07:08:09+2500', null],
      ['12:30', null],
      ['hello', null],
      ['', null],
    ];
    for (const [text, unix] of table) {
      it(`${JSON.stringify(text)} is ${unix === null ? 'not a time' : unix}`, () => {
        expect(parseTimeLiteral(text)).toBe(unix);
      });
    }
  });

  describe('formatRfc3339', () => {
    it('formats UTC instants', () => {
      expect(formatRfc3339(0n)).toBe('1970-01-01T00:00:00Z');
      expect(formatRfc3339(-1n)).toBe('1969-12-31T23:59:59Z');
      expect(formatRfc3339(1715000889n)).toBe('2024-05-06T13:08:09Z');
      expect(formatRfc3339(1709164800n)).toBe('2024-02-29T00:00:00Z');
    });

    it('prints years outside 0000..9999 like Go', () => {
      expect(formatRfc3339(253402300799n)).toBe('9999-12-31T23:59:59Z');
      expect(formatRfc3339(253402300800n)).toBe('10000-01-01T00:00:00Z');
      expect(formatRfc3339(-62135596800n)).toBe('0001-01-01T00:00:00Z');
      expect(formatRfc3339(-62167219200n)).toBe('0000-01-01T00:00:00Z');
      expect(formatRfc3339(-62167219201n)).toBe('-0001-12-31T23:59:59Z');
    });

    it('wraps below the range of Go\'s absolute clock', () => {
      expect(formatRfc3339(9223372036854775807n)).toBe('292277026596-12-04T15:30:07Z');
      expect(formatRfc3339(-9223372036854775808n)).toBe('292277026596-12-04T15:30:08Z');
    });
  });
});
