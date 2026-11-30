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

import { builtInCasts, CHARACTERISTICS as C, MAJOR_LOSS, NO_LOSSES, ROUNDING_LOSS } from './casts';
import { ConversionError } from './expression';

// One or more cases for every fixed edge of the converter. Expected values
// are results of the Go converter (converter.New().CastWithExtension, Go
// 1.27 on amd64, TZ=UTC); generator, which also produced the tables in
// converter.spec.ts and expression.spec.ts (not part of the repository):
// /tmp/claude-1000/-home-jonah-dev-ses-senergy-web-ui/8d3ba502-e8d7-45a8-8d75-c69be1b66006/scratchpad/converter-reference/main.go
//
// The casts see the input after the converter's cleanup, so numbers are
// plain numbers here and the int64 results (bigint) are compared as numbers.

function run(from: string, to: string, input: unknown): unknown {
  const edge = builtInCasts.find(e => e.from === from && e.to === to);
  if (edge === undefined) {
    throw new Error(`no edge ${from} -> ${to}`);
  }
  const out = edge.cast(input);
  return typeof out === 'bigint' ? Number(out) : out;
}

function fails(from: string, to: string, input: unknown): void {
  expect(() => run(from, to, input)).withContext(JSON.stringify(input)).toThrowError(ConversionError);
}

describe('built-in casts', () => {
  it('has the 40 edges of the Go service, each with one distance', () => {
    expect(builtInCasts.length).toBe(40);
    expect(new Set(builtInCasts.map(e => `${e.from}>${e.to}`)).size).toBe(40);
  });

  it('uses the distances of the Go service', () => {
    const distances = new Map(builtInCasts.map(e => [`${e.from}>${e.to}`, e.distance]));
    const d = (from: string, to: string): number | undefined => distances.get(`${from}>${to}`);
    expect(d(C.hPa, C.bar)).toBe(NO_LOSSES);
    expect(d(C.ppmCO, C.milliGramPerCubicMeterCO)).toBe(MAJOR_LOSS);
    expect(d(C.milliGramPerCubicMeterCO, C.ppmCO)).toBe(MAJOR_LOSS);
    expect(d(C.lux, C.wattPerSquareMeter)).toBe(MAJOR_LOSS);
    expect(d(C.wattPerSquareMeter, C.lux)).toBe(MAJOR_LOSS);
    expect(d(C.hex, C.hsb)).toBe(ROUNDING_LOSS);
    expect(d(C.hsb, C.hex)).toBe(ROUNDING_LOSS);
    expect(d(C.hex, C.rgb)).toBe(NO_LOSSES);
    expect(d(C.metersPerSecond, C.kmh)).toBe(ROUNDING_LOSS);
    expect(d(C.kmh, C.metersPerSecond)).toBe(NO_LOSSES);
    expect(d(C.milliSeconds, C.minutes)).toBe(ROUNDING_LOSS);
    expect(d(C.minutes, C.milliSeconds)).toBe(NO_LOSSES);
    expect(d(C.milliSeconds, C.seconds)).toBe(ROUNDING_LOSS);
    expect(d(C.percentage, C.oneToTen)).toBe(ROUNDING_LOSS);
    expect(d(C.oneToTen, C.percentage)).toBe(NO_LOSSES);
    expect(d(C.isoTimestamp, C.unixMilliSeconds)).toBe(NO_LOSSES);
    expect(d(C.unixMilliSeconds, C.isoTimestamp)).toBe(ROUNDING_LOSS);
    expect(d(C.unixNanoSeconds, C.isoTimestamp)).toBe(ROUNDING_LOSS);
    expect(d(C.unixSeconds, C.isoTimestamp)).toBe(ROUNDING_LOSS);
    expect(d(C.exampleHex, C.exampleRgb)).toBe(10000);
    expect(d(C.exampleRgb, C.exampleHex)).toBe(10000);
  });

  describe('anyclear.go', () => {
    it('boolean to AnyClear', () => {
      expect(run(C.boolean, C.anyClear, true)).toBe('not clear');
      expect(run(C.boolean, C.anyClear, false)).toBe('clear');
      fails(C.boolean, C.anyClear, 'x');
      fails(C.boolean, C.anyClear, 1);
    });
    it('AnyClear to boolean', () => {
      expect(run(C.anyClear, C.boolean, 'clear')).toBe(false);
      expect(run(C.anyClear, C.boolean, 'CLEAR')).toBe(false);
      expect(run(C.anyClear, C.boolean, 'not clear')).toBe(true);
      expect(run(C.anyClear, C.boolean, '')).toBe(true);
      expect(run(C.anyClear, C.boolean, 'smoke')).toBe(true);
      fails(C.anyClear, C.boolean, 5);
    });
  });

  describe('bar.go', () => {
    it('hPa to bar and back', () => {
      expect(run(C.hPa, C.bar, 1013.25)).toBe(1.01325);
      expect(run(C.hPa, C.bar, 1000)).toBe(1);
      expect(run(C.hPa, C.bar, -5)).toBe(-0.005);
      expect(run(C.bar, C.hPa, 1.01325)).toBe(1013.25);
      expect(run(C.bar, C.hPa, 2)).toBe(2000);
      fails(C.hPa, C.bar, 'x');
      fails(C.bar, C.hPa, true);
    });
  });

  describe('binarystatuscode.go', () => {
    it('boolean to status code', () => {
      expect(run(C.boolean, C.binaryStatusCode, true)).toBe(1);
      expect(run(C.boolean, C.binaryStatusCode, false)).toBe(0);
      fails(C.boolean, C.binaryStatusCode, 1);
      fails(C.boolean, C.binaryStatusCode, 'true');
    });
    it('status code to boolean: positive is true', () => {
      expect(run(C.binaryStatusCode, C.boolean, 1)).toBe(true);
      expect(run(C.binaryStatusCode, C.boolean, 42)).toBe(true);
      expect(run(C.binaryStatusCode, C.boolean, 0.5)).toBe(true);
      expect(run(C.binaryStatusCode, C.boolean, 0)).toBe(false);
      expect(run(C.binaryStatusCode, C.boolean, -1)).toBe(false);
      fails(C.binaryStatusCode, C.boolean, '1');
      fails(C.binaryStatusCode, C.boolean, true);
    });
  });

  describe('carbonmonoxide.go', () => {
    it('micro and milligram per cubic meter', () => {
      expect(run(C.microGramPerCubicMeterCO, C.milliGramPerCubicMeterCO, 1500)).toBe(1.5);
      expect(run(C.microGramPerCubicMeterCO, C.milliGramPerCubicMeterCO, 0.5)).toBe(0.0005);
      expect(run(C.milliGramPerCubicMeterCO, C.microGramPerCubicMeterCO, 2.5)).toBe(2500);
      expect(run(C.milliGramPerCubicMeterCO, C.microGramPerCubicMeterCO, -1)).toBe(-1000);
    });
    it('ppm', () => {
      expect(run(C.ppmCO, C.milliGramPerCubicMeterCO, 10)).toBe(11.642);
      expect(run(C.ppmCO, C.milliGramPerCubicMeterCO, 0.3)).toBe(0.34925999999999996);
      expect(run(C.milliGramPerCubicMeterCO, C.ppmCO, 11.642)).toBe(10);
      expect(run(C.milliGramPerCubicMeterCO, C.ppmCO, 1)).toBe(0.8589589417625838);
    });
  });

  describe('hsb.go', () => {
    it('hex to hsb truncates', () => {
      expect(run(C.hex, C.hsb, '#ff0000')).toEqual({ h: 0, s: 100, b: 100 });
      expect(run(C.hex, C.hsb, '#00ff00')).toEqual({ h: 120, s: 100, b: 100 });
      expect(run(C.hex, C.hsb, '#0000ff')).toEqual({ h: 240, s: 100, b: 100 });
      expect(run(C.hex, C.hsb, '#ffffff')).toEqual({ h: 0, s: 0, b: 100 });
      expect(run(C.hex, C.hsb, '#808080')).toEqual({ h: 0, s: 0, b: 50 });
      expect(run(C.hex, C.hsb, '#abc')).toEqual({ h: 210, s: 16, b: 80 });
      expect(run(C.hex, C.hsb, '#fe7a3b')).toEqual({ h: 19, s: 76, b: 99 });
      expect(run(C.hex, C.hsb, '#365ea9')).toEqual({ h: 219, s: 68, b: 66 });
      expect(run(C.hex, C.hsb, '#123')).toEqual({ h: 210, s: 66, b: 20 });
    });
    it('hex to hsb scans like fmt.Sscanf: trailing text is ignored, white space is skipped', () => {
      expect(run(C.hex, C.hsb, '#ff0000ff')).toEqual({ h: 0, s: 100, b: 100 });
      expect(run(C.hex, C.hsb, '#ff0000 ')).toEqual({ h: 0, s: 100, b: 100 });
      expect(run(C.hex, C.hsb, '#ffffffzz')).toEqual({ h: 0, s: 0, b: 100 });
    });
    it('hex to hsb needs the hash and well-formed digits', () => {
      fails(C.hex, C.hsb, 'ff0000');
      fails(C.hex, C.hsb, '365ea9');
      fails(C.hex, C.hsb, '#ff00');
      fails(C.hex, C.hsb, '#ff00zz');
      fails(C.hex, C.hsb, '#fff0');
      fails(C.hex, C.hsb, '');
      fails(C.hex, C.hsb, ' #ff0000');
      fails(C.hex, C.hsb, 5);
    });
    it('hsb to hex', () => {
      expect(run(C.hsb, C.hex, { h: 0, s: 100, b: 100 })).toBe('#ff0000');
      expect(run(C.hsb, C.hex, { h: 120, s: 100, b: 100 })).toBe('#00ff00');
      expect(run(C.hsb, C.hex, { h: 240, s: 50, b: 50 })).toBe('#404080');
      expect(run(C.hsb, C.hex, { h: 359.9, s: 33.3, b: 77.7 })).toBe('#c68484');
      expect(run(C.hsb, C.hex, { h: 219, s: 68, b: 66 })).toBe('#365ea8');
      expect(run(C.hsb, C.hex, { h: 200, s: 0, b: 100 })).toBe('#ffffff');
      expect(run(C.hsb, C.hex, { h: 0, s: 100, b: 100, extra: 1 })).toBe('#ff0000');
    });
    it('hsb to hex with hue outside 0..360 has no sector and gives the offset colour', () => {
      expect(run(C.hsb, C.hex, { h: 360, s: 100, b: 100 })).toBe('#000000');
      expect(run(C.hsb, C.hex, { h: -60, s: 100, b: 100 })).toBe('#000000');
      expect(run(C.hsb, C.hex, { h: 720, s: 100, b: 100 })).toBe('#000000');
    });
    it('hsb to hex with saturation or brightness out of range wraps the channel like uint8', () => {
      expect(run(C.hsb, C.hex, { h: 30, s: 150, b: 100 })).toBe('#ff4081');
      expect(run(C.hsb, C.hex, { h: 30, s: 100, b: 200 })).toBe('#feff00');
      expect(run(C.hsb, C.hex, { h: 30, s: -50, b: 100 })).toBe('#ff3f7f');
      expect(run(C.hsb, C.hex, { h: 30, s: 100, b: -10 })).toBe('#e7f400');
      // beyond the int32 range the amd64 conversion gives the indefinite value, low byte 0
      expect(run(C.hsb, C.hex, { h: 30, s: 100, b: 1e10 })).toBe('#000000');
    });
    it('hsb to hex rejects missing and non-numeric fields', () => {
      fails(C.hsb, C.hex, { h: 0, s: 100 });
      fails(C.hsb, C.hex, { h: 0, s: '100', b: 100 });
      fails(C.hsb, C.hex, '#ff0000');
      fails(C.hsb, C.hex, [1, 2, 3]);
    });
  });

  describe('kelvin.go', () => {
    it('celsius and kelvin', () => {
      expect(run(C.celsius, C.kelvin, 21.5)).toBe(294.65);
      expect(run(C.celsius, C.kelvin, 0)).toBe(273.15);
      expect(run(C.celsius, C.kelvin, -273.15)).toBe(0);
      expect(run(C.kelvin, C.celsius, 300)).toBe(26.850000000000023);
      expect(run(C.kelvin, C.celsius, 0)).toBe(-273.15);
    });
  });

  describe('kmh.go', () => {
    it('m/s and km/h', () => {
      expect(run(C.metersPerSecond, C.kmh, 10)).toBe(36);
      expect(run(C.metersPerSecond, C.kmh, 0.27)).toBe(0.9720000000000001);
      expect(run(C.kmh, C.metersPerSecond, 36)).toBe(10);
      expect(run(C.kmh, C.metersPerSecond, 100)).toBe(27.77777777777778);
    });
  });

  describe('lux.go', () => {
    it('lux and W/m2', () => {
      expect(run(C.lux, C.wattPerSquareMeter, 1267)).toBe(10);
      expect(run(C.lux, C.wattPerSquareMeter, 1)).toBe(0.007892659826361484);
      expect(run(C.wattPerSquareMeter, C.lux, 10)).toBe(1267);
      expect(run(C.wattPerSquareMeter, C.lux, 0.5)).toBe(63.35);
    });
    it('round trips within a small tolerance', () => {
      for (const v of [10, 0, 2, 30, -20, 2.3, -3.3]) {
        const there = run(C.lux, C.wattPerSquareMeter, v) as number;
        expect(run(C.wattPerSquareMeter, C.lux, there) as number).toBeCloseTo(v, 5);
      }
    });
  });

  describe('m.go and s.go', () => {
    it('milliseconds and minutes', () => {
      expect(run(C.milliSeconds, C.minutes, 90000)).toBe(1.5);
      expect(run(C.milliSeconds, C.minutes, 1)).toBe(1.6666666666666667e-5);
      expect(run(C.minutes, C.milliSeconds, 1.5)).toBe(90000);
    });
    it('milliseconds and seconds', () => {
      expect(run(C.milliSeconds, C.seconds, 1500)).toBe(1.5);
      expect(run(C.seconds, C.milliSeconds, 1.5)).toBe(1500);
    });
  });

  describe('onetoten.go', () => {
    it('percentage to level: integer division, at least 1', () => {
      expect(run(C.percentage, C.oneToTen, 55)).toBe(5);
      expect(run(C.percentage, C.oneToTen, 5)).toBe(1);
      expect(run(C.percentage, C.oneToTen, 0)).toBe(1);
      expect(run(C.percentage, C.oneToTen, 100)).toBe(10);
      expect(run(C.percentage, C.oneToTen, -30)).toBe(1);
      expect(run(C.percentage, C.oneToTen, 99.9)).toBe(9);
      expect(run(C.percentage, C.oneToTen, 19.99)).toBe(1);
      expect(run(C.percentage, C.oneToTen, 1e30)).toBe(1);
      fails(C.percentage, C.oneToTen, 'x');
    });
    it('level to percentage', () => {
      expect(run(C.oneToTen, C.percentage, 7)).toBe(70);
      expect(run(C.oneToTen, C.percentage, 7.9)).toBe(70);
      expect(run(C.oneToTen, C.percentage, -2.5)).toBe(-20);
      // minimum int64 times ten wraps around
      expect(run(C.oneToTen, C.percentage, 1e30)).toBe(0);
      fails(C.oneToTen, C.percentage, 'x');
    });
  });

  describe('onoff.go', () => {
    it('boolean to on/off', () => {
      expect(run(C.boolean, C.onOff, true)).toBe('on');
      expect(run(C.boolean, C.onOff, false)).toBe('off');
      fails(C.boolean, C.onOff, 'on');
    });
    it('on/off to boolean: only "on" and "ON"', () => {
      expect(run(C.onOff, C.boolean, 'on')).toBe(true);
      expect(run(C.onOff, C.boolean, 'ON')).toBe(true);
      expect(run(C.onOff, C.boolean, 'On')).toBe(false);
      expect(run(C.onOff, C.boolean, 'off')).toBe(false);
      expect(run(C.onOff, C.boolean, '')).toBe(false);
      fails(C.onOff, C.boolean, 1);
    });
  });

  describe('rgb.go', () => {
    it('hex to rgb', () => {
      expect(run(C.hex, C.rgb, '#ff8800')).toEqual({ r: 255, g: 136, b: 0 });
      expect(run(C.hex, C.rgb, '#FFF')).toEqual({ r: 255, g: 255, b: 255 });
      expect(run(C.hex, C.rgb, '#000')).toEqual({ r: 0, g: 0, b: 0 });
      expect(run(C.hex, C.rgb, '#f80')).toEqual({ r: 255, g: 136, b: 0 });
      expect(run(C.hex, C.rgb, '#FfAa00')).toEqual({ r: 255, g: 170, b: 0 });
    });
    it('hex to rgb prepends the hash', () => {
      expect(run(C.hex, C.rgb, 'ff8800')).toEqual({ r: 255, g: 136, b: 0 });
      expect(run(C.hex, C.rgb, 'F80')).toEqual({ r: 255, g: 136, b: 0 });
    });
    it('hex to rgb is strict about length, digits and surrounding text', () => {
      for (const bad of ['#ff', '#gggggg', '#GGGGGG', '#ffff', '#ffffffff', '#ff8800ff', '#ff88', '', '#', '#ff8800 ', '\n#ff8800', '#FF8800\n']) {
        fails(C.hex, C.rgb, bad);
      }
      fails(C.hex, C.rgb, 5);
    });
    it('rgb to hex', () => {
      expect(run(C.rgb, C.hex, { r: 255, g: 136, b: 0 })).toBe('#ff8800');
      expect(run(C.rgb, C.hex, { r: 255, g: 255, b: 255 })).toBe('#ffffff');
      expect(run(C.rgb, C.hex, { r: 0, g: 0, b: 0 })).toBe('#000000');
      expect(run(C.rgb, C.hex, { r: 1.9, g: 2.9, b: 3.9 })).toBe('#010203');
    });
    it('rgb to hex wraps a channel outside 0..255 like uint8 on amd64', () => {
      expect(run(C.rgb, C.hex, { r: 300, g: 1, b: 2 })).toBe('#2c0102');
      expect(run(C.rgb, C.hex, { r: -1, g: 1, b: 2 })).toBe('#ff0102');
      expect(run(C.rgb, C.hex, { r: 256, g: 0, b: 0 })).toBe('#000000');
      expect(run(C.rgb, C.hex, { r: 1000, g: 0, b: 0 })).toBe('#e80000');
      expect(run(C.rgb, C.hex, { r: -256, g: -257, b: -255 })).toBe('#00ff01');
      // outside the int32 range the conversion gives the indefinite value, low byte 0
      expect(run(C.rgb, C.hex, { r: 4294967301, g: 0, b: 0 })).toBe('#000000');
      expect(run(C.rgb, C.hex, { r: 2147483653, g: 0, b: 0 })).toBe('#000000');
      expect(run(C.rgb, C.hex, { r: 1e30, g: 0, b: 0 })).toBe('#000000');
    });
    it('rgb to hex rejects missing and non-numeric fields', () => {
      fails(C.rgb, C.hex, { r: 255, g: 136 });
      fails(C.rgb, C.hex, { r: '255', g: 0, b: 0 });
      fails(C.rgb, C.hex, { R: 255, g: 0, b: 0 });
      fails(C.rgb, C.hex, '#ff0000');
    });
  });

  describe('unix_timestamp_ms.go', () => {
    it('ISO to milliseconds', () => {
      expect(run(C.isoTimestamp, C.unixMilliSeconds, '2024-05-06T07:08:09Z')).toBe(1714979289000);
      expect(run(C.isoTimestamp, C.unixMilliSeconds, '2024-05-06T07:08:09.123456789Z')).toBe(1714979289123);
      expect(run(C.isoTimestamp, C.unixMilliSeconds, '2024-05-06T07:08:09+02:00')).toBe(1714972089000);
      expect(run(C.isoTimestamp, C.unixMilliSeconds, '1969-12-31T23:59:59.5Z')).toBe(-500);
      expect(run(C.isoTimestamp, C.unixMilliSeconds, '2023-11-14T22:13:20.5Z')).toBe(1700000000500);
      fails(C.isoTimestamp, C.unixMilliSeconds, 5);
    });
    it('milliseconds to ISO floor to the second', () => {
      expect(run(C.unixMilliSeconds, C.isoTimestamp, 1715000889123)).toBe('2024-05-06T13:08:09Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, 0)).toBe('1970-01-01T00:00:00Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, -1)).toBe('1969-12-31T23:59:59Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, -1001)).toBe('1969-12-31T23:59:58Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, 1.9)).toBe('1970-01-01T00:00:00Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, '1715000889123')).toBe('2024-05-06T13:08:09Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, '+5')).toBe('1970-01-01T00:00:00Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, '007')).toBe('1970-01-01T00:00:00Z');
    });
    it('milliseconds to ISO prints the years Go prints', () => {
      expect(run(C.unixMilliSeconds, C.isoTimestamp, 253402300800000)).toBe('10000-01-01T00:00:00Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, -62167219200001)).toBe('-0001-12-31T23:59:59Z');
      expect(run(C.unixMilliSeconds, C.isoTimestamp, '9223372036854775807')).toBe('292278994-08-17T07:12:55Z');
      // 1e20 does not fit an int64; amd64 converts it to the minimum
      expect(run(C.unixMilliSeconds, C.isoTimestamp, 1e20)).toBe('-292275055-05-16T16:47:04Z');
    });
    it('milliseconds to ISO needs a number or a decimal string', () => {
      for (const bad of [' 5', '5 ', '1_000', '0x10', '', 'abc', '1.5', '1e3', '9223372036854775808', true]) {
        fails(C.unixMilliSeconds, C.isoTimestamp, bad);
      }
    });
    it('milliseconds to nanoseconds wraps around int64', () => {
      expect(run(C.unixMilliSeconds, C.unixNanoSeconds, 1715000889123)).toBe(1715000889123000000);
      expect(run(C.unixMilliSeconds, C.unixNanoSeconds, -1001)).toBe(-1001000000);
      expect(run(C.unixMilliSeconds, C.unixNanoSeconds, 1.9)).toBe(1000000);
      expect(run(C.unixMilliSeconds, C.unixNanoSeconds, 253402300800000)).toBe(-4852116231933722624);
      expect(run(C.unixMilliSeconds, C.unixNanoSeconds, 1e20)).toBe(0);
    });
  });

  describe('unix_timestamp_ns.go', () => {
    it('ISO to nanoseconds, with the int64 wrap outside 1678..2262', () => {
      expect(run(C.isoTimestamp, C.unixNanoSeconds, '2024-05-06T07:08:09Z')).toBe(1714979289000000000);
      expect(run(C.isoTimestamp, C.unixNanoSeconds, '2024-05-06T07:08:09.123456789Z')).toBe(1714979289123456800);
      expect(run(C.isoTimestamp, C.unixNanoSeconds, '2262-04-11T23:47:16Z')).toBe(9223372036000000000);
      expect(run(C.isoTimestamp, C.unixNanoSeconds, '2262-04-11T23:47:17Z')).toBe(-9223372036709552000);
      expect(run(C.isoTimestamp, C.unixNanoSeconds, '1677-09-21T00:12:44Z')).toBe(-9223372036000000000);
    });
    it('nanoseconds to ISO', () => {
      expect(run(C.unixNanoSeconds, C.isoTimestamp, 1700000000123456800)).toBe('2023-11-14T22:13:20Z');
      expect(run(C.unixNanoSeconds, C.isoTimestamp, 1715000889123)).toBe('1970-01-01T00:28:35Z');
      expect(run(C.unixNanoSeconds, C.isoTimestamp, -1)).toBe('1969-12-31T23:59:59Z');
      expect(run(C.unixNanoSeconds, C.isoTimestamp, '9223372036854775807')).toBe('2262-04-11T23:47:16Z');
    });
  });

  describe('unix_timestamp_s.go', () => {
    it('ISO to seconds', () => {
      expect(run(C.isoTimestamp, C.unixSeconds, '2024-05-06T07:08:09Z')).toBe(1714979289);
      expect(run(C.isoTimestamp, C.unixSeconds, '2023-11-14T22:13:20.123456789+01:00')).toBe(1699996400);
      expect(run(C.isoTimestamp, C.unixSeconds, '2024-02-29T00:00:00-05:30')).toBe(1709184600);
      expect(run(C.isoTimestamp, C.unixSeconds, '1969-12-31T23:59:59.5Z')).toBe(-1);
      expect(run(C.isoTimestamp, C.unixSeconds, '0000-01-01T00:00:00Z')).toBe(-62167219200);
    });
    it('ISO to seconds rejects what Go rejects', () => {
      for (const bad of [
        '2023-02-29T00:00:00Z',
        '2023-11-14t22:13:20Z',
        '2023-11-14T24:00:00Z',
        '2023-11-14 22:13:20Z',
        '2023-11-14T22:13:20',
        '2024-05-06T07:08:09+0200',
        '',
      ]) {
        fails(C.isoTimestamp, C.unixSeconds, bad);
      }
    });
    it('seconds to ISO', () => {
      expect(run(C.unixSeconds, C.isoTimestamp, 1700000000)).toBe('2023-11-14T22:13:20Z');
      expect(run(C.unixSeconds, C.isoTimestamp, '1700000000')).toBe('2023-11-14T22:13:20Z');
      expect(run(C.unixSeconds, C.isoTimestamp, -1)).toBe('1969-12-31T23:59:59Z');
      expect(run(C.unixSeconds, C.isoTimestamp, -1.9)).toBe('1969-12-31T23:59:59Z');
      expect(run(C.unixSeconds, C.isoTimestamp, 1715000889123)).toBe('56316-03-20T07:52:03Z');
      fails(C.unixSeconds, C.isoTimestamp, '12x');
      fails(C.unixSeconds, C.isoTimestamp, true);
    });
    it('seconds to ISO wraps below the range of the absolute clock, like Go', () => {
      expect(run(C.unixSeconds, C.isoTimestamp, '-9223372036854775808')).toBe('292277026596-12-04T15:30:08Z');
      expect(run(C.unixSeconds, C.isoTimestamp, '9223372036854775807')).toBe('292277026596-12-04T15:30:07Z');
      expect(run(C.unixSeconds, C.isoTimestamp, -1e19)).toBe('292277026596-12-04T15:30:08Z');
    });
    it('seconds to milliseconds', () => {
      expect(run(C.unixSeconds, C.unixMilliSeconds, 1715000889)).toBe(1715000889000);
      expect(run(C.unixSeconds, C.unixMilliSeconds, '+5')).toBe(5000);
      expect(run(C.unixSeconds, C.unixMilliSeconds, -1.9)).toBe(-1000);
      // wraps around int64
      expect(run(C.unixSeconds, C.unixMilliSeconds, 1e18)).toBe(3875820019684212736);
    });
  });

  describe('zwavecontactstate.go', () => {
    it('boolean to state', () => {
      expect(run(C.boolean, C.zwaveContactState, true)).toBe('Door/Window Closed');
      expect(run(C.boolean, C.zwaveContactState, false)).toBe('Door/Window Open');
      fails(C.boolean, C.zwaveContactState, 'x');
    });
    it('state to boolean', () => {
      expect(run(C.zwaveContactState, C.boolean, 'Door/Window Open')).toBe(false);
      expect(run(C.zwaveContactState, C.boolean, 'Door/Window Closed')).toBe(true);
      expect(run(C.zwaveContactState, C.boolean, 'Clear')).toBe(false);
      fails(C.zwaveContactState, C.boolean, 'clear');
      fails(C.zwaveContactState, C.boolean, 'Tilted');
      fails(C.zwaveContactState, C.boolean, 5);
    });
  });

  describe('example.go', () => {
    it('example hex to example rgb: no hash is added', () => {
      expect(run(C.exampleHex, C.exampleRgb, '#ff8800')).toEqual({ r: 255, g: 136, b: 0 });
      expect(run(C.exampleHex, C.exampleRgb, '#f80')).toEqual({ r: 255, g: 136, b: 0 });
      expect(run(C.exampleHex, C.exampleRgb, '#fff')).toEqual({ r: 255, g: 255, b: 255 });
      fails(C.exampleHex, C.exampleRgb, 'ff8800');
      fails(C.exampleHex, C.exampleRgb, 'fff');
      fails(C.exampleHex, C.exampleRgb, '');
      fails(C.exampleHex, C.exampleRgb, 5);
    });
    it('example rgb to example hex', () => {
      expect(run(C.exampleRgb, C.exampleHex, { r: 255, g: 136, b: 0 })).toBe('#ff8800');
      expect(run(C.exampleRgb, C.exampleHex, { r: 1, g: 2, b: 3 })).toBe('#010203');
      expect(run(C.exampleRgb, C.exampleHex, { r: 300, g: 0, b: 0 })).toBe('#2c0000');
      fails(C.exampleRgb, C.exampleHex, { r: 1, g: 2 });
    });
  });
});
