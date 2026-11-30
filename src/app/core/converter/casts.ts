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

// Port of the built-in casts of the SENERGY converter (40 edges, same ids,
// same distances, same arithmetic). Every cast receives a value that went
// through the converter's input cleanup: numbers are float64 (`number`), maps
// and arrays are rebuilt recursively. The integer branches of the Go code
// therefore never apply. Where Go returns an int64 the cast returns a
// `bigint` when the value can leave the safe integer range (timestamps) and a
// `number` otherwise; the converter turns both into a `number`.
//
// Behaviour taken from the Go service on purpose, including its odd corners:
//  * float to integer conversions follow amd64: truncation, and the minimum
//    int64 for NaN and values out of range;
//  * a colour channel outside 0..255 wraps (`uint8(float)` is the low byte of an
//    int32, and 0 outside the int32 range);
//  * int64 timestamp arithmetic wraps around;
//  * hex strings are scanned like `fmt.Sscanf("#%02x%02x%02x")`, which skips
//    white space before each field and ignores trailing text;
//  * RFC 3339 strings are parsed like `time.Parse(time.RFC3339, s)`;
//  * timestamps are formatted as UTC (the Go service runs in UTC).
//
// Not reproduced: Sscanf also accepts a sign and underscores inside a hex
// field and then fails; here they fail as well, which is the same result.

import { ConversionError, goInt64, newMap } from './expression';
import { formatRfc3339, GoTimeError, parseGoTime, RFC3339 } from './go-time';

/** Characteristic ids used by the built-in casts. */
export const CHARACTERISTICS = {
  anyClear: 'urn:infai:ses:characteristic:8e520c73-7ee1-4a4b-954b-1c7c55139e27',
  bar: 'urn:infai:ses:characteristic:2871c1c4-1c8c-4169-81f6-fb5313df08b1',
  binaryStatusCode: 'urn:infai:ses:characteristic:c0353532-a8fb-4553-a00b-418cb8a80a65',
  boolean: 'urn:infai:ses:characteristic:7dc1bb7e-b256-408a-a6f9-044dc60fdcf5',
  celsius: 'urn:infai:ses:characteristic:5ba31623-0ccb-4488-bfb7-f73b50e03b5a',
  exampleBrightness: 'example_brightness',
  exampleHex: 'example_hex',
  exampleLux: 'example_lux',
  exampleRgb: 'example_rgb',
  hPa: 'urn:infai:ses:characteristic:eb33cf65-b0a2-413d-891d-cada05be01ed',
  hex: 'urn:infai:ses:characteristic:0fc343ce-4627-4c88-b1e0-d3ed29754af8',
  hsb: 'urn:infai:ses:characteristic:64928e9f-98ca-42bb-a1e5-adf2a760a2f9',
  hsbB: 'urn:infai:ses:characteristic:d840607c-c8f9-45d6-b9bd-2c2d444e2899',
  hsbH: 'urn:infai:ses:characteristic:6ec70e99-8c6a-4909-8d5a-7cc12af76b9a',
  hsbS: 'urn:infai:ses:characteristic:a66dc568-c0e0-420f-b513-18e8df405538',
  isoTimestamp: 'urn:infai:ses:characteristic:6bc41b45-a9f3-4d87-9c51-dd3e11257800',
  kelvin: 'urn:infai:ses:characteristic:75b2d113-1d03-4ef8-977a-8dbcbb31a683',
  kmh: 'urn:infai:ses:characteristic:becfc22a-7f24-44df-9a46-45acebc56d00',
  kwh: 'urn:infai:ses:characteristic:3febed55-ba9b-43dc-8709-9c73bae3716e',
  lux: 'urn:infai:ses:characteristic:0419856b-d198-480e-9998-bf990f226844',
  metersPerSecond: 'urn:infai:ses:characteristic:04bce19c-839d-45de-8cfb-bd470715f4cd',
  microGramPerCubicMeterCO: 'urn:infai:ses:characteristic:193ff994-60a4-4ed2-90a1-21b82622cb43',
  milliGramPerCubicMeterCO: 'urn:infai:ses:characteristic:e4e4fbb3-ef93-4702-b770-44e4186a00b4',
  milliSeconds: 'urn:infai:ses:characteristic:182e6bb4-8622-453a-9a4d-bfa9c70d6c9c',
  minutes: 'urn:infai:ses:characteristic:b36eee5d-52f0-4476-a6f7-6dd03b24e0f8',
  onOff: 'urn:infai:ses:characteristic:7621686a-56bc-402d-b4cc-5b266d39736f',
  oneToTen: 'urn:infai:ses:characteristic:ac7ad69f-b82e-454a-8b44-5c0440cba787',
  percentage: 'urn:infai:ses:characteristic:5caa707d-dc08-4f3b-bd9f-f08935c8dd3c',
  ppm: 'urn:infai:ses:characteristic:9673cd38-8adf-48d0-b9ff-54ab56bbdcf0',
  ppmCO: 'urn:infai:ses:characteristic:15af5b7b-8b17-4b18-b37e-2e91c839886b',
  rgb: 'urn:infai:ses:characteristic:5b4eea52-e8e5-4e80-9455-0382f81a1b43',
  rgbB: 'urn:infai:ses:characteristic:590af9ef-3a5e-4edb-abab-177cb1320b17',
  rgbG: 'urn:infai:ses:characteristic:5ef27837-4aca-43ad-b8f6-4d95cf9ed99e',
  rgbR: 'urn:infai:ses:characteristic:dfe6be4a-650c-4411-8d87-062916b48951',
  seconds: 'urn:infai:ses:characteristic:9e1024da-3b60-4531-9f29-464addccb13c',
  unixMilliSeconds: 'urn:infai:ses:characteristic:64691f8d-4909-470f-a1fa-e977ebe28684',
  unixNanoSeconds: 'urn:infai:ses:characteristic:c7dfcb86-2733-4917-a5ca-0a150a458eed',
  unixSeconds: 'urn:infai:ses:characteristic:8b9411f3-bf56-4e57-8fd4-728bdcd451cd',
  uvIndex: 'urn:infai:ses:characteristic:0a61343d-c0d1-4af8-9329-3829c30ba59f',
  watt: 'urn:infai:ses:characteristic:a3931f28-664d-452f-9370-a641fadd21db',
  wattPerSquareMeter: 'urn:infai:ses:characteristic:a03ef4d9-cee5-4c4c-b797-e813db59dde5',
  zwaveContactState: 'urn:infai:ses:characteristic:65e9a5db-348f-4888-9d95-588741d67dbf',
} as const;

const C = CHARACTERISTICS;

/** Cost of an edge in the shortest-path search. */
export const NO_LOSSES = 0;
export const ROUNDING_LOSS = 1;
export const MAJOR_LOSS = 20;

export type CastFunction = (input: unknown) => unknown;

export interface CastEdge {
  readonly from: string;
  readonly to: string;
  readonly distance: number;
  readonly cast: CastFunction;
}

// ---------------------------------------------------------------------------
// Helpers

function typeName(v: unknown): string {
  if (v === null || v === undefined) {
    return 'nil';
  }
  switch (typeof v) {
    case 'number':
      return 'float64';
    case 'bigint':
      return 'int64';
    case 'string':
      return 'string';
    case 'boolean':
      return 'bool';
    default:
      return Array.isArray(v) ? '[]interface {}' : 'map[string]interface {}';
  }
}

const typeError = (what: string, v: unknown): ConversionError =>
  new ConversionError(`unable to interpret value${what}; input type is ${typeName(v)}`);

function num(v: unknown): number {
  if (typeof v === 'number') {
    return v;
  }
  throw typeError('', v);
}

function bool(v: unknown): boolean {
  if (typeof v === 'boolean') {
    return v;
  }
  throw typeError(' as boolean', v);
}

function text(v: unknown): string {
  if (typeof v === 'string') {
    return v;
  }
  throw typeError(' as string', v);
}

const scale =
  (f: (v: number) => number): CastFunction =>
  input =>
    f(num(input));

/**
 * `uint8(f)` as compiled for amd64: the low byte of the value as an int32.
 * A value outside the int32 range (and NaN) becomes the "indefinite" integer
 * 0x80000000, whose low byte is 0.
 */
const goUint8 = (f: number): number => {
  const t = Math.trunc(f);
  return Number.isNaN(t) || t >= 2147483648 || t < -2147483648 ? 0 : t & 0xff;
};

/** Go `int64(f)` as a number, for values that stay small. */
const goTrunc = (f: number): number => Number(goInt64(f));

// ---------------------------------------------------------------------------
// Colours

const HEX_STRICT = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;

/** go-playground/colors ParseHEX followed by ToRGB. */
function hexToRgbMap(hexStr: string): Record<string, unknown> {
  const hex = hexStr.toLowerCase();
  if (!HEX_STRICT.test(hex)) {
    throw new ConversionError('Parsing of color failed, Bad Color');
  }
  const short = hex.length === 4;
  const channel = (i: number): number =>
    short ? parseInt(hex[i + 1], 16) * 17 : parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const m = newMap();
  m['r'] = channel(0);
  m['g'] = channel(1);
  m['b'] = channel(2);
  return m;
}

/** The channel [key] of an rgb-like map: present and a number, else the Go error. */
function numberField(m: Record<string, unknown>, key: string): number {
  if (!Object.prototype.hasOwnProperty.call(m, key)) {
    throw new ConversionError(`missing field ${key}`);
  }
  const v = m[key];
  if (typeof v !== 'number') {
    throw new ConversionError(`field ${key} is not a number`);
  }
  return v;
}

function asMap(v: unknown): Record<string, unknown> {
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  throw new ConversionError('unable to interpret value as map[string]interface{}');
}

const hexByte = (v: number): string => v.toString(16).padStart(2, '0');

function rgbMapToHex(input: unknown): string {
  const m = asMap(input);
  const r = goUint8(numberField(m, 'r'));
  const g = goUint8(numberField(m, 'g'));
  const b = goUint8(numberField(m, 'b'));
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

/** fmt's white space: the characters `isSpace` of the scanner accepts. */
const isScanSpace = (c: number): boolean =>
  (c >= 0x09 && c <= 0x0d) ||
  c === 0x20 ||
  c === 0x85 ||
  c === 0xa0 ||
  c === 0x1680 ||
  (c >= 0x2000 && c <= 0x200a) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0x202f ||
  c === 0x205f ||
  c === 0x3000;

const HEX_SCAN_DIGIT = /^[0-9a-fA-F_]$/;

/**
 * go-colorful `Hex()`: `fmt.Sscanf(s, "#%02x%02x%02x")` for six bytes, `"#%1x%1x%1x"`
 * for four. Returns the channels as floats in 0..1.
 */
function colorfulHex(s: string): [number, number, number] {
  const short = new TextEncoder().encode(s).length === 4;
  const width = short ? 1 : 2;
  const chars = Array.from(s);
  let pos = 0;
  if (chars[0] !== '#') {
    throw new ConversionError(chars.length === 0 ? 'unexpected EOF' : 'input does not match format');
  }
  pos = 1;
  const values: number[] = [];
  for (let field = 0; field < 3; field++) {
    // SkipSpace: a newline ends the scan with an error
    for (;;) {
      if (pos >= chars.length) {
        break;
      }
      const c = chars[pos].codePointAt(0)!;
      if (c === 0x0d && chars[pos + 1] === '\n') {
        pos++;
        continue;
      }
      if (c === 0x0a) {
        throw new ConversionError('unexpected newline');
      }
      if (!isScanSpace(c)) {
        break;
      }
      pos++;
    }
    if (pos >= chars.length) {
      throw new ConversionError('unexpected EOF');
    }
    let token = '';
    while (token.length < width && pos < chars.length && HEX_SCAN_DIGIT.test(chars[pos])) {
      token += chars[pos++];
    }
    if (token === '') {
      throw new ConversionError('expected integer');
    }
    if (token.includes('_')) {
      throw new ConversionError('strconv.ParseUint: invalid syntax');
    }
    values.push(parseInt(token, 16));
  }
  const factor = short ? 1.0 / 15.0 : 1.0 / 255.0;
  return [values[0] * factor, values[1] * factor, values[2] * factor];
}

/** go-colorful Color.Hsv(): h in 0..360, s and v in 0..1. */
function toHsv(r: number, g: number, b: number): [number, number, number] {
  const min = Math.min(r, g, b);
  const v = Math.max(r, g, b);
  const c = v - min;
  let s = 0.0;
  if (v !== 0.0) {
    s = c / v;
  }
  let h = 0.0;
  if (min !== v) {
    if (v === r) {
      h = ((g - b) / c) % 6.0;
    }
    if (v === g) {
      h = (b - r) / c + 2.0;
    }
    if (v === b) {
      h = (r - g) / c + 4.0;
    }
    h *= 60.0;
    if (h < 0.0) {
      h += 360.0;
    }
  }
  return [h, s, v];
}

/** go-colorful Hsv(h, s, v) followed by Hex(). */
function hsvToHex(hue: number, s: number, v: number): string {
  const hp = hue / 60.0;
  const c = v * s;
  const x = c * (1.0 - Math.abs((hp % 2.0) - 1.0));
  const m = v - c;
  let r = 0.0;
  let g = 0.0;
  let b = 0.0;
  if (0.0 <= hp && hp < 1.0) {
    r = c;
    g = x;
  } else if (1.0 <= hp && hp < 2.0) {
    r = x;
    g = c;
  } else if (2.0 <= hp && hp < 3.0) {
    g = c;
    b = x;
  } else if (3.0 <= hp && hp < 4.0) {
    g = x;
    b = c;
  } else if (4.0 <= hp && hp < 5.0) {
    r = x;
    b = c;
  } else if (5.0 <= hp && hp < 6.0) {
    r = c;
    b = x;
  }
  const byte = (channel: number): string => hexByte(goUint8(channel * 255.0 + 0.5));
  return `#${byte(m + r)}${byte(m + g)}${byte(m + b)}`;
}

// ---------------------------------------------------------------------------
// Time

const INT_RE = /^[+-]?\d+$/;
const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const wrap64 = (v: bigint): bigint => BigInt.asIntN(64, v);

function parseRfc3339(s: string): { unix: bigint; nsec: number } {
  try {
    return parseGoTime(RFC3339, s);
  } catch (e) {
    if (e instanceof GoTimeError) {
      throw new ConversionError(`parsing time: ${e.message}`);
    }
    throw e;
  }
}

/** The numeric input of the unix timestamp casts: a number (truncated) or a decimal string. */
function timestampInput(v: unknown): bigint {
  if (typeof v === 'number') {
    return goInt64(v);
  }
  if (typeof v === 'string') {
    if (INT_RE.test(v)) {
      const parsed = BigInt(v);
      if (parsed >= INT64_MIN && parsed <= INT64_MAX) {
        return parsed;
      }
      throw new ConversionError('strconv.ParseInt: value out of range');
    }
    throw new ConversionError('strconv.ParseInt: invalid syntax');
  }
  throw typeError('', v);
}

const floorDiv = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};

// ---------------------------------------------------------------------------
// The 40 edges

const edge = (from: string, to: string, distance: number, cast: CastFunction): CastEdge => ({
  from,
  to,
  distance,
  cast,
});

export const builtInCasts: readonly CastEdge[] = Object.freeze([
  // anyclear.go
  edge(C.boolean, C.anyClear, NO_LOSSES, v => (bool(v) ? 'not clear' : 'clear')),
  edge(C.anyClear, C.boolean, NO_LOSSES, v => text(v).toLowerCase() !== 'clear'),
  // bar.go (1 bar = 1000 hPa)
  edge(C.hPa, C.bar, NO_LOSSES, scale(v => v / 1000.0)),
  edge(C.bar, C.hPa, NO_LOSSES, scale(v => v * 1000.0)),
  // binarystatuscode.go
  edge(C.boolean, C.binaryStatusCode, NO_LOSSES, v => (bool(v) ? 1 : 0)),
  edge(C.binaryStatusCode, C.boolean, NO_LOSSES, v => num(v) > 0),
  // carbonmonoxide.go (the ppm factor presumes 20 degC and 1013 mbar)
  edge(
    C.microGramPerCubicMeterCO,
    C.milliGramPerCubicMeterCO,
    NO_LOSSES,
    scale(v => v / 1000),
  ),
  edge(
    C.milliGramPerCubicMeterCO,
    C.microGramPerCubicMeterCO,
    NO_LOSSES,
    scale(v => v * 1000),
  ),
  edge(C.ppmCO, C.milliGramPerCubicMeterCO, MAJOR_LOSS, scale(v => v * 1.1642)),
  edge(C.milliGramPerCubicMeterCO, C.ppmCO, MAJOR_LOSS, scale(v => v / 1.1642)),
  // hsb.go
  edge(C.hex, C.hsb, ROUNDING_LOSS, v => {
    const [r, g, b] = colorfulHex(text(v));
    const [h, s, value] = toHsv(r, g, b);
    const m = newMap();
    m['h'] = goTrunc(h);
    m['s'] = goTrunc(s * 100);
    m['b'] = goTrunc(value * 100);
    return m;
  }),
  edge(C.hsb, C.hex, ROUNDING_LOSS, v => {
    const m = asMap(v);
    const hue = numberField(m, 'h');
    const saturation = numberField(m, 's');
    const value = numberField(m, 'b');
    return hsvToHex(hue, saturation / 100, value / 100);
  }),
  // kelvin.go
  edge(C.celsius, C.kelvin, NO_LOSSES, scale(v => v + 273.15)),
  edge(C.kelvin, C.celsius, NO_LOSSES, scale(v => v - 273.15)),
  // kmh.go
  edge(C.metersPerSecond, C.kmh, ROUNDING_LOSS, scale(v => v * 3.6)),
  edge(C.kmh, C.metersPerSecond, NO_LOSSES, scale(v => v / 3.6)),
  // lux.go (https://ambientweather.com/faqs/question/view/id/1452/)
  edge(C.lux, C.wattPerSquareMeter, MAJOR_LOSS, scale(v => v / 126.7)),
  edge(C.wattPerSquareMeter, C.lux, MAJOR_LOSS, scale(v => v * 126.7)),
  // m.go
  edge(C.milliSeconds, C.minutes, ROUNDING_LOSS, scale(v => v / 60.0 / 1000.0)),
  edge(C.minutes, C.milliSeconds, NO_LOSSES, scale(v => v * 60.0 * 1000.0)),
  // onetoten.go
  edge(C.percentage, C.oneToTen, ROUNDING_LOSS, v => {
    if (typeof v !== 'number') {
      throw new ConversionError('unable to interpret in value');
    }
    const level = goInt64(v) / 10n;
    return level < 1n ? 1n : level;
  }),
  edge(C.oneToTen, C.percentage, NO_LOSSES, v => {
    if (typeof v !== 'number') {
      throw new ConversionError(`unable to interpret value as characteristic ${C.oneToTen}`);
    }
    return wrap64(goInt64(v) * 10n);
  }),
  // onoff.go
  edge(C.boolean, C.onOff, NO_LOSSES, v => (bool(v) ? 'on' : 'off')),
  edge(C.onOff, C.boolean, NO_LOSSES, v => {
    const s = text(v);
    return s === 'on' || s === 'ON';
  }),
  // rgb.go
  edge(C.hex, C.rgb, NO_LOSSES, v => {
    let s = text(v);
    if (!s.startsWith('#')) {
      s = '#' + s;
    }
    return hexToRgbMap(s);
  }),
  edge(C.rgb, C.hex, NO_LOSSES, rgbMapToHex),
  // s.go
  edge(C.milliSeconds, C.seconds, ROUNDING_LOSS, scale(v => v / 1000.0)),
  edge(C.seconds, C.milliSeconds, NO_LOSSES, scale(v => v * 1000.0)),
  // unix_timestamp_ms.go
  edge(C.isoTimestamp, C.unixMilliSeconds, NO_LOSSES, v => {
    const { unix, nsec } = parseRfc3339(text(v));
    return wrap64(unix * 1000n + BigInt(Math.trunc(nsec / 1000000)));
  }),
  edge(C.unixMilliSeconds, C.isoTimestamp, ROUNDING_LOSS, v =>
    formatRfc3339(floorDiv(timestampInput(v), 1000n)),
  ),
  edge(C.unixMilliSeconds, C.unixNanoSeconds, NO_LOSSES, v => wrap64(timestampInput(v) * 1000000n)),
  // unix_timestamp_ns.go
  edge(C.isoTimestamp, C.unixNanoSeconds, NO_LOSSES, v => {
    const { unix, nsec } = parseRfc3339(text(v));
    return wrap64(unix * 1000000000n + BigInt(nsec));
  }),
  edge(C.unixNanoSeconds, C.isoTimestamp, ROUNDING_LOSS, v =>
    formatRfc3339(floorDiv(timestampInput(v), 1000000000n)),
  ),
  // unix_timestamp_s.go
  edge(C.isoTimestamp, C.unixSeconds, NO_LOSSES, v => parseRfc3339(text(v)).unix),
  edge(C.unixSeconds, C.isoTimestamp, ROUNDING_LOSS, v => formatRfc3339(timestampInput(v))),
  edge(C.unixSeconds, C.unixMilliSeconds, NO_LOSSES, v => wrap64(timestampInput(v) * 1000n)),
  // zwavecontactstate.go
  edge(C.boolean, C.zwaveContactState, NO_LOSSES, v => (bool(v) ? 'Door/Window Closed' : 'Door/Window Open')),
  edge(C.zwaveContactState, C.boolean, NO_LOSSES, v => {
    const s = text(v);
    switch (s) {
      case 'Door/Window Open':
        return false;
      case 'Door/Window Closed':
        return true;
      case 'Clear':
        return false;
      default:
        throw new ConversionError('unable to convert the value to bool');
    }
  }),
  // example.go (test characteristics of the Go service, kept for parity)
  edge(C.exampleHex, C.exampleRgb, 10000, v => hexToRgbMap(text(v))),
  edge(C.exampleRgb, C.exampleHex, 10000, rgbMapToHex),
]);
