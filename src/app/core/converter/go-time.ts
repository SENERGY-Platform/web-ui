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

// The parts of Go's `time` package that the SENERGY converter uses:
// `time.Parse` for a fixed set of layouts, and `Time.Format(time.RFC3339)` of
// a UTC instant.
//
// Provenance: the parser follows the algorithm of `time.Parse` (time/format.go
// of the Go standard library, BSD-3-Clause, The Go Authors), the date
// arithmetic is the public-domain civil-from-days algorithm of Howard
// Hinnant. It was written in TypeScript from the behaviour of the Go package
// and from running it on probe inputs (see go-time.spec.ts), not copied, but
// it keeps the structure and the names of the Go code in places. The
// BSD-3-Clause notice of the Go standard library is in THIRD-PARTY.md.
//
// Zone-less layouts are read in the local zone of the Go service. The
// service is assumed to run in UTC, so they are read as UTC here.

export class GoTimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoTimeError';
    Object.setPrototypeOf(this, GoTimeError.prototype);
  }
}

export interface ParsedTime {
  /** Seconds since the Unix epoch. */
  unix: bigint;
  /** Nanoseconds within the second, 0..999999999. */
  nsec: number;
}

type Std =
  | 'Mon'
  | 'Jan'
  | '01'
  | '_2'
  | '02'
  | '15'
  | '3'
  | '04'
  | '05'
  | '2006'
  | 'PM'
  | 'MST'
  | 'Z0700'
  | 'Z07:00'
  | '-0700'
  | '-07:00'
  | '.999999999';

type LayoutItem = string | { std: Std };

const std = (s: Std): LayoutItem => ({ std: s });

/** `time.RFC3339`: "2006-01-02T15:04:05Z07:00". */
export const RFC3339: readonly LayoutItem[] = [
  std('2006'),
  '-',
  std('01'),
  '-',
  std('02'),
  'T',
  std('15'),
  ':',
  std('04'),
  ':',
  std('05'),
  std('Z07:00'),
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The layouts the govaluate lexer tries on a string literal, in its order:
 * ANSIC, UnixDate, RubyDate, Kitchen, RFC3339, RFC3339Nano and eight more.
 */
export const LITERAL_LAYOUTS: readonly (readonly LayoutItem[])[] = [
  // "Mon Jan _2 15:04:05 2006"
  [std('Mon'), ' ', std('Jan'), ' ', std('_2'), ' ', std('15'), ':', std('04'), ':', std('05'), ' ', std('2006')],
  // "Mon Jan _2 15:04:05 MST 2006"
  [
    std('Mon'),
    ' ',
    std('Jan'),
    ' ',
    std('_2'),
    ' ',
    std('15'),
    ':',
    std('04'),
    ':',
    std('05'),
    ' ',
    std('MST'),
    ' ',
    std('2006'),
  ],
  // "Mon Jan 02 15:04:05 -0700 2006"
  [
    std('Mon'),
    ' ',
    std('Jan'),
    ' ',
    std('02'),
    ' ',
    std('15'),
    ':',
    std('04'),
    ':',
    std('05'),
    ' ',
    std('-0700'),
    ' ',
    std('2006'),
  ],
  // "3:04PM"
  [std('3'), ':', std('04'), std('PM')],
  RFC3339,
  // "2006-01-02T15:04:05.999999999Z07:00"
  [
    std('2006'),
    '-',
    std('01'),
    '-',
    std('02'),
    'T',
    std('15'),
    ':',
    std('04'),
    ':',
    std('05'),
    std('.999999999'),
    std('Z07:00'),
  ],
  // "2006-01-02"
  [std('2006'), '-', std('01'), '-', std('02')],
  // "2006-01-02 15:04"
  [std('2006'), '-', std('01'), '-', std('02'), ' ', std('15'), ':', std('04')],
  // "2006-01-02 15:04:05"
  [std('2006'), '-', std('01'), '-', std('02'), ' ', std('15'), ':', std('04'), ':', std('05')],
  // "2006-01-02 15:04:05-07:00"
  [std('2006'), '-', std('01'), '-', std('02'), ' ', std('15'), ':', std('04'), ':', std('05'), std('-07:00')],
  // "2006-01-02T15Z0700"
  [std('2006'), '-', std('01'), '-', std('02'), 'T', std('15'), std('Z0700')],
  // "2006-01-02T15:04Z0700"
  [std('2006'), '-', std('01'), '-', std('02'), 'T', std('15'), ':', std('04'), std('Z0700')],
  // "2006-01-02T15:04:05Z0700"
  [std('2006'), '-', std('01'), '-', std('02'), 'T', std('15'), ':', std('04'), ':', std('05'), std('Z0700')],
  // "2006-01-02T15:04:05.999999999Z0700"
  [
    std('2006'),
    '-',
    std('01'),
    '-',
    std('02'),
    'T',
    std('15'),
    ':',
    std('04'),
    ':',
    std('05'),
    std('.999999999'),
    std('Z0700'),
  ],
];

const isDigitAt = (s: string, i: number): boolean => i < s.length && s.charCodeAt(i) >= 0x30 && s.charCodeAt(i) <= 0x39;

const isCommaOrPeriod = (c: string | undefined): boolean => c === '.' || c === ',';

function getNum(s: string, fixed: boolean): [number, string] {
  if (!isDigitAt(s, 0)) {
    throw new GoTimeError('expected a digit');
  }
  if (!isDigitAt(s, 1)) {
    if (fixed) {
      throw new GoTimeError('expected two digits');
    }
    return [s.charCodeAt(0) - 0x30, s.slice(1)];
  }
  return [(s.charCodeAt(0) - 0x30) * 10 + (s.charCodeAt(1) - 0x30), s.slice(2)];
}

function lookupName(table: readonly string[], value: string): [number, string] {
  for (let i = 0; i < table.length; i++) {
    const name = table[i];
    if (value.length >= name.length && value.slice(0, name.length).toLowerCase() === name.toLowerCase()) {
      return [i, value.slice(name.length)];
    }
  }
  throw new GoTimeError('unknown name');
}

/** Go's `skip`: a space in the layout matches one or more spaces. */
function skipLiteral(value: string, prefix: string): string {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') {
        throw new GoTimeError('cannot parse literal');
      }
      p = p.replace(/^ +/, '');
      v = v.replace(/^ +/, '');
      continue;
    }
    if (v.length === 0 || v[0] !== p[0]) {
      throw new GoTimeError('cannot parse literal');
    }
    p = p.slice(1);
    v = v.slice(1);
  }
  return v;
}

function parseNanoseconds(value: string, nbytes: number): [number, string] {
  if (!isCommaOrPeriod(value[0])) {
    throw new GoTimeError('expected a fractional second');
  }
  // digits beyond the ninth are dropped; the caller still skips all of them
  const n = Math.min(nbytes, 10);
  const frac = value.slice(1, n);
  if (!/^[0-9]+$/.test(frac)) {
    throw new GoTimeError('bad fractional second');
  }
  let ns = parseInt(frac, 10);
  for (let i = 0; i < 10 - n; i++) {
    ns *= 10;
  }
  return [ns, value.slice(nbytes)];
}

/** Go's `leadingInt`: the digits at the start and the rest. */
function leadingDigits(s: string): [string, string] {
  const m = /^[0-9]*/.exec(s);
  const digits = m ? m[0] : '';
  return [digits, s.slice(digits.length)];
}

function parseSignedOffset(value: string): number {
  const sign = value[0];
  if (sign !== '-' && sign !== '+') {
    return 0;
  }
  const [digits, rest] = leadingDigits(value.slice(1));
  if (digits.length === 0 || digits.length > 18 || Number(digits) > 23) {
    return 0;
  }
  return value.length - rest.length;
}

function parseGMT(value: string): number {
  const rest = value.slice(3);
  if (rest.length === 0) {
    return 3;
  }
  return 3 + parseSignedOffset(rest);
}

/** Go's `parseTimeZone`: the length of a zone abbreviation at the start. */
function parseTimeZone(value: string): number {
  if (value.length < 3) {
    return 0;
  }
  if (value.length >= 4 && (value.slice(0, 4) === 'ChST' || value.slice(0, 4) === 'MeST')) {
    return 4;
  }
  if (value.slice(0, 3) === 'GMT') {
    return parseGMT(value);
  }
  if (value[0] === '+' || value[0] === '-') {
    return parseSignedOffset(value);
  }
  let upper = 0;
  while (upper < 6 && upper < value.length && value[upper] >= 'A' && value[upper] <= 'Z') {
    upper++;
  }
  switch (upper) {
    case 5:
      return value[4] === 'T' ? 5 : 0;
    case 4:
      return value[3] === 'T' || value.slice(0, 4) === 'WITA' ? 4 : 0;
    case 3:
      return 3;
    default:
      return 0;
  }
}

function isLeap(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysIn(month: number, year: number): number {
  if (month === 2) {
    return isLeap(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Days from 1970-01-01 to a civil date (proleptic Gregorian). */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * `time.Parse(layout, value)` for the layout items above. Throws
 * [GoTimeError] when Go would return an error.
 */
export function parseGoTime(layout: readonly LayoutItem[], value: string): ParsedTime {
  let rest = value;
  let year = 0;
  let month = -1;
  let day = -1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let nsec = 0;
  let pmSet = false;
  let amSet = false;
  let zoneOffset: number | null = null;

  for (let index = 0; index < layout.length; index++) {
    const item = layout[index];
    if (typeof item === 'string') {
      rest = skipLiteral(rest, item);
      continue;
    }
    switch (item.std) {
      case '2006': {
        if (rest.length < 4 || !isDigitAt(rest, 0)) {
          throw new GoTimeError('cannot parse year');
        }
        const hold = rest.slice(0, 4);
        rest = rest.slice(4);
        if (!/^[0-9]{4}$/.test(hold)) {
          throw new GoTimeError('cannot parse year');
        }
        year = parseInt(hold, 10);
        break;
      }
      case 'Jan': {
        const [i, r] = lookupName(SHORT_MONTHS, rest);
        month = i + 1;
        rest = r;
        break;
      }
      case '01': {
        [month, rest] = getNum(rest, true);
        if (month < 1 || month > 12) {
          throw new GoTimeError('month out of range');
        }
        break;
      }
      case 'Mon': {
        rest = lookupName(SHORT_DAYS, rest)[1];
        break;
      }
      case '_2':
      case '02': {
        if (item.std === '_2' && rest.startsWith(' ')) {
          rest = rest.slice(1);
        }
        [day, rest] = getNum(rest, item.std === '02');
        break;
      }
      case '15': {
        [hour, rest] = getNum(rest, false);
        if (hour < 0 || hour >= 24) {
          throw new GoTimeError('hour out of range');
        }
        break;
      }
      case '3': {
        [hour, rest] = getNum(rest, false);
        if (hour < 0 || hour > 12) {
          throw new GoTimeError('hour out of range');
        }
        break;
      }
      case '04': {
        [minute, rest] = getNum(rest, true);
        if (minute < 0 || minute >= 60) {
          throw new GoTimeError('minute out of range');
        }
        break;
      }
      case '05': {
        [second, rest] = getNum(rest, true);
        if (second < 0 || second >= 60) {
          throw new GoTimeError('second out of range');
        }
        // A fractional second in the value is accepted even when the layout
        // has no fraction of its own.
        if (rest.length >= 2 && isCommaOrPeriod(rest[0]) && isDigitAt(rest, 1)) {
          const next = layout[index + 1];
          if (typeof next === 'object' && next.std === '.999999999') {
            break;
          }
          let n = 2;
          while (n < rest.length && isDigitAt(rest, n)) {
            n++;
          }
          [nsec, rest] = parseNanoseconds(rest, n);
        }
        break;
      }
      case '.999999999': {
        if (rest.length < 2 || !isCommaOrPeriod(rest[0]) || !isDigitAt(rest, 1)) {
          // the fraction may be omitted
          break;
        }
        let i = 0;
        while (i + 1 < rest.length && isDigitAt(rest, i + 1)) {
          i++;
        }
        [nsec, rest] = parseNanoseconds(rest, 1 + i);
        break;
      }
      case 'PM': {
        if (rest.length < 2) {
          throw new GoTimeError('cannot parse PM');
        }
        const p = rest.slice(0, 2);
        rest = rest.slice(2);
        if (p === 'PM') {
          pmSet = true;
        } else if (p === 'AM') {
          amSet = true;
        } else {
          throw new GoTimeError('cannot parse PM');
        }
        break;
      }
      case 'MST': {
        if (rest.length >= 3 && rest.slice(0, 3) === 'UTC') {
          rest = rest.slice(3);
          break;
        }
        const n = parseTimeZone(rest);
        if (n === 0) {
          throw new GoTimeError('cannot parse zone');
        }
        // Go looks the abbreviation up in the local zone (UTC here) and
        // otherwise makes a zone of that name without changing the instant.
        rest = rest.slice(n);
        break;
      }
      default: {
        // Z0700, Z07:00, -0700, -07:00
        const iso = item.std === 'Z0700' || item.std === 'Z07:00';
        if (iso && rest.length >= 1 && rest[0] === 'Z') {
          rest = rest.slice(1);
          zoneOffset = 0;
          break;
        }
        const colon = item.std === 'Z07:00' || item.std === '-07:00';
        let sign: string;
        let hh: string;
        let mm: string;
        if (colon) {
          if (rest.length < 6 || rest[3] !== ':') {
            throw new GoTimeError('cannot parse zone offset');
          }
          sign = rest.slice(0, 1);
          hh = rest.slice(1, 3);
          mm = rest.slice(4, 6);
          rest = rest.slice(6);
        } else {
          if (rest.length < 5) {
            throw new GoTimeError('cannot parse zone offset');
          }
          sign = rest.slice(0, 1);
          hh = rest.slice(1, 3);
          mm = rest.slice(3, 5);
          rest = rest.slice(5);
        }
        const hr = getNum(hh, true)[0];
        const mn = getNum(mm, true)[0];
        // Go tests with > rather than >=: offsets of 24 hours or 60 minutes
        // are accepted.
        if (hr > 24) {
          throw new GoTimeError('time zone offset hour out of range');
        }
        if (mn > 60) {
          throw new GoTimeError('time zone offset minute out of range');
        }
        zoneOffset = (hr * 60 + mn) * 60;
        if (sign === '-') {
          zoneOffset = -zoneOffset;
        } else if (sign !== '+') {
          throw new GoTimeError('cannot parse zone offset');
        }
        break;
      }
    }
  }
  if (rest.length > 0) {
    throw new GoTimeError('extra text after the time');
  }
  if (pmSet && hour < 12) {
    hour += 12;
  } else if (amSet && hour === 12) {
    hour = 0;
  }
  if (month < 0) {
    month = 1;
  }
  if (day < 0) {
    day = 1;
  }
  if (day < 1 || day > daysIn(month, year)) {
    throw new GoTimeError('day out of range');
  }
  const local = daysFromCivil(year, month, day) * 86400 + hour * 3600 + minute * 60 + second;
  return { unix: BigInt(local - (zoneOffset ?? 0)), nsec };
}

/**
 * The instant a string literal denotes in a formula, as `float64(t.Unix())`,
 * or null when no layout matches.
 */
export function parseTimeLiteral(candidate: string): number | null {
  for (const layout of LITERAL_LAYOUTS) {
    try {
      return Number(parseGoTime(layout, candidate).unix);
    } catch (e) {
      if (!(e instanceof GoTimeError)) {
        throw e;
      }
    }
  }
  return null;
}

const floorDiv = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};

/** Go's absolute-time offset: the Unix epoch is this many seconds after the zero instant. */
const UNIX_TO_ABSOLUTE = 9223372028741760000n;

/**
 * `time.Unix(sec, 0).UTC().Format(time.RFC3339)`. Seconds below the range of
 * Go's unsigned absolute clock wrap around as they do there.
 */
export function formatRfc3339(unixSeconds: bigint): string {
  const sec = unixSeconds >= -UNIX_TO_ABSOLUTE ? unixSeconds : unixSeconds + (1n << 64n);
  const days = floorDiv(sec, 86400n);
  const secOfDay = Number(sec - days * 86400n);
  // civil from days (proleptic Gregorian)
  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const d = Number(doy - (153n * mp + 2n) / 5n + 1n);
  const m = Number(mp < 10n ? mp + 3n : mp - 9n);
  const y = yoe + era * 400n + (m <= 2 ? 1n : 0n);
  const pad = (v: number): string => v.toString().padStart(2, '0');
  const yearText = y < 0n ? `-${(-y).toString().padStart(4, '0')}` : y.toString().padStart(4, '0');
  const hh = Math.floor(secOfDay / 3600);
  const mm = Math.floor((secOfDay % 3600) / 60);
  const ss = secOfDay % 60;
  return `${yearText}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}Z`;
}
