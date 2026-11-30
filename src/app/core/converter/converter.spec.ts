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

import type { ConverterExtension } from '../../modules/metadata/device-types-overview/shared/device-type.model';
import { builtInCasts, CHARACTERISTICS as C } from './casts';
import { ConversionError, conversionPath, convert } from './converter';

// Parity tests of the local converter against the Go converter service
// (github.com/SENERGY-Platform/converter, converter.New().CastWithExtension).
// The "Go reference" tables hold results of running it (Go 1.27, amd64,
// TZ=UTC; govaluate v3.0.0, go-colorful v1.2.0, colors.v1 v1.2.0). Generator,
// not part of the repository (go run . <reference.json> <paths.json>):
// /tmp/claude-1000/-home-jonah-dev-ses-senergy-web-ui/8d3ba502-e8d7-45a8-8d75-c69be1b66006/scratchpad/converter-reference/main.go
// with the inputs in cases.go (fixed edges, paths, extensions) and fuzz.go
// (random extension graphs, seed 11). A row names the characteristics by the
// keys of `CHARACTERISTICS`; Go's errors are the marker ERR.
//
// Where Go and this port differ on purpose, the row is not in a table but in
// expression.spec.ts ("not supported"). Rows the Go library answers at random
// (two paths of equal distance, arcs are visited in map order) are left out.

/** Go returns an error. */
const ERR = Symbol('error');

type Edge = [from: string, to: string, input: unknown, expected: unknown];
type ExtensionRow = [from: string, to: string, input: unknown, extensions: ExtensionSpec[], expected: unknown];
type ExtensionSpec = [from: string, to: string, distance: number, formula: string, placeholder: string];

const ids = C as Record<string, string>;
const id = (alias: string): string => ids[alias] ?? alias;

function extensionsOf(specs: ExtensionSpec[]): ConverterExtension[] {
  return specs.map(([from, to, distance, formula, placeholder]) => ({
    from: id(from),
    to: id(to),
    distance,
    formula,
    placeholder_name: placeholder,
  }));
}

function ext(
  value: unknown,
  formula: string,
  { from = 'foo', to = 'bar', placeholder = 'x', distance = -1 } = {},
): unknown {
  return convert(value, from, to, [{ from, to, distance, formula, placeholder_name: placeholder }]);
}

describe('convert', () => {
  describe('basics', () => {
    it('returns the value unchanged for the same characteristic, without cleanup', () => {
      const value = { a: 1 };
      expect(convert(value, 'x', 'x')).toBe(value);
      expect(convert(5, C.hex, C.hex)).toBe(5);
      expect(convert(NaN, 'x', 'x')).toBeNaN();
      expect(convert(undefined, 'x', 'x')).toBeUndefined();
    });

    it('returns null for a null or undefined value, even for characteristics that do not exist', () => {
      expect(convert(null, C.celsius, C.kelvin)).toBeNull();
      expect(convert(undefined, C.celsius, C.kelvin)).toBeNull();
      expect(convert(null, 'nowhere', C.kelvin)).toBeNull();
    });

    it('converts across the fixed graph', () => {
      expect(convert(20, C.celsius, C.kelvin)).toBeCloseTo(293.15, 9);
      expect(convert('#ff8800', C.hex, C.rgb)).toEqual({ r: 255, g: 136, b: 0 });
      expect(convert(true, C.boolean, C.onOff)).toBe('on');
    });

    it('throws a ConversionError when there is no path', () => {
      for (const [from, to] of [
        [C.celsius, C.rgb],
        ['unknown-a', C.celsius],
        [C.celsius, 'unknown-b'],
        [C.hex, C.celsius],
        [C.hex, C.hsbH],
      ]) {
        expect(() => convert(1, from, to)).withContext(`${from} -> ${to}`).toThrowError(ConversionError);
      }
    });

    it('fails the input cleanup for NaN, infinity and unsupported types', () => {
      expect(() => convert(NaN, C.celsius, C.kelvin)).toThrowError(ConversionError, /cleanup/);
      expect(() => convert(Infinity, C.celsius, C.kelvin)).toThrowError(ConversionError, /cleanup/);
      expect(() => convert(new Date(0), C.celsius, C.kelvin)).toThrowError(ConversionError, /cleanup/);
      expect(() => convert(() => 1, C.celsius, C.kelvin)).toThrowError(ConversionError, /cleanup/);
      expect(() => convert({ h: NaN, s: 1, b: 1 }, C.hsb, C.hex)).toThrowError(ConversionError, /cleanup/);
    });

    it('accepts a bigint as a number and undefined inside values as null', () => {
      expect(convert(10n, C.celsius, C.kelvin)).toBeCloseTo(283.15, 9);
      expect(() => convert({ h: undefined, s: 1, b: 1 }, C.hsb, C.hex)).toThrowError(ConversionError, /not a number/);
    });

    it('does not alter the map of the caller and returns plain objects', () => {
      const input = { b: 23, h: 246, s: 46 };
      const out = ext(input, 'mapSet(x, "b", 1)') as Record<string, unknown>;
      expect(input).toEqual({ b: 23, h: 246, s: 46 });
      expect(out).toEqual({ b: 1, h: 246, s: 46 });
      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    });

    it('handles a key named __proto__ as data', () => {
      const input = JSON.parse('{"__proto__": 1, "h": 0, "s": 100, "b": 100}');
      const out = convert(input, C.hsb, C.hex);
      expect(out).toBe('#ff0000');
      const copy = ext(input, 'mapSet(x, "k", 2)') as Record<string, unknown>;
      expect(Object.keys(copy).sort()).toEqual(['__proto__', 'b', 'h', 'k', 's']);
      expect(Object.prototype.hasOwnProperty.call(copy, '__proto__')).toBe(true);
    });

    it('converts bigint results of Go ints to numbers', () => {
      expect(ext('42', 'atoi(x)')).toBe(42);
      expect(typeof ext('42', 'atoi(x)')).toBe('number');
      expect(ext('abc', 'strlen(x)')).toBe(3);
    });

    it('throws when the result is not a finite number', () => {
      expect(() => ext(1, 'x / 0')).toThrowError(ConversionError, /finite/);
      expect(() => ext(1, 'atof("nan")')).toThrowError(ConversionError, /finite/);
      expect(() => ext({}, 'mapSet(x, "a", 1/0)')).toThrowError(ConversionError, /finite/);
      expect(() => ext(1, '1/0, 2')).toThrowError(ConversionError, /finite/);
    });
  });

  describe('extensions', () => {
    it('an extension overrides the built-in edge with the same ends', () => {
      const extensions = [{ from: C.celsius, to: C.kelvin, distance: 0, formula: 'x + 273', placeholder_name: 'x' }];
      expect(convert(10, C.celsius, C.kelvin, extensions)).toBe(283);
      expect(convert(10, C.celsius, C.kelvin)).toBeCloseTo(283.15, 9);
    });

    it('a path of negative extension distances wins over a direct built-in edge', () => {
      const extensions: ConverterExtension[] = [
        { from: C.celsius, to: 'mid', distance: -1, formula: 'x * 2', placeholder_name: 'x' },
        { from: 'mid', to: C.kelvin, distance: -1, formula: 'x + 1', placeholder_name: 'x' },
      ];
      expect(convert(10, C.celsius, C.kelvin, extensions)).toBe(21);
      expect(conversionPath(C.celsius, C.kelvin, extensions)).toEqual([C.celsius, 'mid', C.kelvin]);
      expect(conversionPath(C.celsius, C.kelvin)).toEqual([C.celsius, C.kelvin]);
    });

    it('a negative cycle is reported as an error, not looped on', () => {
      const extensions: ConverterExtension[] = [
        { from: C.milliSeconds, to: C.minutes, distance: -1, formula: 'x / 60000', placeholder_name: 'x' },
      ];
      expect(() => convert(5000, C.milliSeconds, C.seconds, extensions)).toThrowError(ConversionError);
    });

    it('a cheaper route wins, the later of two edges with the same ends replaces the earlier', () => {
      const cheap: ExtensionSpec = ['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x'];
      const dear: ExtensionSpec = ['urn:test:a', 'urn:test:b', 5, 'x + 2', 'x'];
      expect(convert(1, 'urn:test:a', 'urn:test:b', extensionsOf([cheap]))).toBe(2);
      expect(convert(1, 'urn:test:a', 'urn:test:b', extensionsOf([dear]))).toBe(3);
      expect(convert(1, 'urn:test:a', 'urn:test:b', extensionsOf([cheap, dear]))).toBe(3);
      expect(convert(1, 'urn:test:a', 'urn:test:b', extensionsOf([dear, cheap]))).toBe(2);
    });

    it('the same extension list gives the same result on repeated calls', () => {
      const extensions: ConverterExtension[] = [{ from: 'a', to: 'b', distance: 0, formula: 'x * 2', placeholder_name: 'x' }];
      expect(convert(2, 'a', 'b', extensions)).toBe(4);
      expect(convert(3, 'a', 'b', extensions)).toBe(6);
      expect(convert(2, 'a', 'b', extensions.map(e => ({ ...e })))).toBe(4);
    });

    it('different extension lists do not leak into each other', () => {
      expect(ext(1, 'x + 1', { from: 'p', to: 'q' })).toBe(2);
      expect(ext(1, 'x + 100', { from: 'p', to: 'q' })).toBe(101);
      expect(() => convert(1, 'p', 'q')).toThrowError(ConversionError);
    });

    it('a bad formula or a failing evaluation is an error', () => {
      expect(() => ext(1, 'x +')).toThrowError(ConversionError, /parse extension expression/);
      expect(() => ext(1, 'y + 1')).toThrowError(ConversionError, /evaluate extension expression/);
      expect(() => ext('a', 'x * 2')).toThrowError(ConversionError, /evaluate extension expression/);
      expect(() => ext(1, '')).toThrowError(ConversionError);
    });

    it('a formula that is never reached is never parsed', () => {
      const extensions: ConverterExtension[] = [{ from: 'a', to: 'b', distance: 0, formula: 'x +', placeholder_name: 'x' }];
      expect(convert(1, C.celsius, C.kelvin, extensions)).toBeCloseTo(274.15, 9);
    });

    it('the error does not carry the value of the device', () => {
      try {
        ext('secret-device-value', 'x * 2');
        fail('expected an error');
      } catch (e) {
        expect((e as Error).message).not.toContain('secret-device-value');
      }
    });

    it('rejects a distance that is not an integer', () => {
      const extensions: ConverterExtension[] = [{ from: 'a', to: 'b', distance: 0.5, formula: 'x', placeholder_name: 'x' }];
      expect(() => convert(1, 'a', 'b', extensions)).toThrowError(ConversionError, /distance/);
    });

    it('placeholder name other than x', () => {
      expect(ext(4, 'val * 2', { placeholder: 'val' })).toBe(8);
      expect(ext(4, '[my value] * 2', { placeholder: 'my value' })).toBe(8);
    });

    it('an extension edge starting at a characteristic that is not in the graph is only reachable from there', () => {
      const extensions: ConverterExtension[] = [{ from: 'urn:test:fahrenheit', to: C.celsius, distance: 0, formula: '(x - 32) / 1.8', placeholder_name: 'x' }];
      expect(convert(212, 'urn:test:fahrenheit', C.kelvin, extensions)).toBeCloseTo(373.15, 9);
      expect(() => convert(1, C.celsius, 'urn:test:fahrenheit', extensions)).toThrowError(ConversionError);
    });
  });

  describe('extension_function_test.go and conversions_test.go', () => {
    it('TestExtensionFunctions', () => {
      expect(ext('42', 'strlen(x)')).toBe(2);
      expect(ext('4.2', 'strIndex(x, ".")')).toBe(1);
      expect(ext('foo:4.2', 'trimPrefix(x, "foo:")')).toBe('4.2');
      expect(ext('foo:4.2', 'trimSuffix(x, ":4.2")')).toBe('foo');
      expect(ext('foo:4.2', 'replace(x, ":", "/")')).toBe('foo/4.2');
      expect(ext('0123456789', 'substr(x, 2, 4)')).toBe('23');
      expect(ext('fooBAR', 'toUpperCase(x)')).toBe('FOOBAR');
      expect(ext('fooBAR', 'toLowerCase(x)')).toBe('foobar');
      expect(ext('42', 'atoi(x)')).toBe(42);
      expect(ext('42.13', 'atof(x)')).toBe(42.13);
      expect(ext(42.13, 'ntoa(x)')).toBe('42.13');
      expect(ext(42, 'ntoa(x)')).toBe('42');
      expect(ext('', 'atof("42.13")')).toBe(42.13);
      expect(ext('', "atoi('42')")).toBe(42);
    });

    it('TestNtoa and TestAtoiNtoa', () => {
      expect(ext(42, 'ntoa(x) == "42"')).toBe(true);
      expect(`${ext(42, 'atoi(ntoa(x))')}`).toBe('42');
    });

    it('TestMapGet on every kind of map the Go test builds', () => {
      expect(ext({ foo: 42 }, 'mapGet(x, "foo")')).toBe(42);
      expect(ext({ foo: '42.0' }, 'mapGet(x, "foo")')).toBe('42.0');
    });

    it('TestMixedExtension: extension, built-in Celsius to Kelvin, extension', () => {
      const extensions: ConverterExtension[] = [
        { from: C.kelvin, to: 'bar', distance: -1, formula: 'val - 10', placeholder_name: 'val' },
        { from: 'foo', to: C.celsius, distance: -1, formula: '4*x', placeholder_name: 'x' },
      ];
      expect(`${convert(13, 'foo', 'bar', extensions)}`).toBe('315.15');
      expect(conversionPath('foo', 'bar', extensions)).toEqual(['foo', C.celsius, C.kelvin, 'bar']);
    });

    it('TestPureExtension: two extension hops', () => {
      const extensions: ConverterExtension[] = [
        { from: 'temp', to: 'bar', distance: -1, formula: 'val - 10', placeholder_name: 'val' },
        { from: 'foo', to: 'temp', distance: -1, formula: '4*x', placeholder_name: 'x' },
      ];
      expect(convert(13, 'foo', 'bar', extensions)).toBe(42);
    });
  });

  describe('multi-hop paths', () => {
    it('UnixSeconds to UnixNanoSeconds goes through milliseconds', () => {
      expect(conversionPath(C.unixSeconds, C.unixNanoSeconds)).toEqual([C.unixSeconds, C.unixMilliSeconds, C.unixNanoSeconds]);
      expect(convert(1700000000, C.unixSeconds, C.unixNanoSeconds)).toBe(1700000000000000000);
    });

    it('UnixNanoSeconds to milliseconds goes through ISO and loses the sub-second part', () => {
      expect(conversionPath(C.unixNanoSeconds, C.unixMilliSeconds)).toEqual([C.unixNanoSeconds, C.isoTimestamp, C.unixMilliSeconds]);
      expect(convert(1715000889123456789, C.unixNanoSeconds, C.unixMilliSeconds)).toBe(1715000889000);
    });

    it('Seconds to Minutes goes through milliseconds', () => {
      expect(convert(120, C.seconds, C.minutes)).toBe(2);
    });

    it('Rgb to Hsb goes through hex, which truncates', () => {
      expect(conversionPath(C.rgb, C.hsb)).toEqual([C.rgb, C.hex, C.hsb]);
      expect(convert({ r: 255, g: 0, b: 0 }, C.rgb, C.hsb)).toEqual({ h: 0, s: 100, b: 100 });
      expect(convert({ r: 54, g: 94, b: 169 }, C.rgb, C.hsb)).toEqual({ h: 219, s: 68, b: 66 });
      expect(convert({ h: 219, s: 68, b: 66 }, C.hsb, C.rgb)).toEqual({ r: 54, g: 94, b: 168 });
    });
  });

  describe('Go reference: fixed edges', () => {
    const rows: Edge[] = [
      ['boolean', 'anyClear', true, 'not clear'],
      ['boolean', 'anyClear', false, 'clear'],
      ['boolean', 'anyClear', 'x', ERR],
      ['boolean', 'anyClear', 1, ERR],
      ['anyClear', 'boolean', 'clear', false],
      ['anyClear', 'boolean', 'Clear', false],
      ['anyClear', 'boolean', 'CLEAR', false],
      ['anyClear', 'boolean', 'not clear', true],
      ['anyClear', 'boolean', '', true],
      ['anyClear', 'boolean', 5, ERR],
      ['hPa', 'bar', 1013.25, 1.01325],
      ['hPa', 'bar', 0, 0],
      ['hPa', 'bar', -5, -0.005],
      ['hPa', 'bar', 'x', ERR],
      ['hPa', 'bar', true, ERR],
      ['bar', 'hPa', 1.01325, 1013.25],
      ['bar', 'hPa', 0, 0],
      ['bar', 'hPa', 2, 2000],
      ['boolean', 'binaryStatusCode', true, 1],
      ['boolean', 'binaryStatusCode', false, 0],
      ['boolean', 'binaryStatusCode', 1, ERR],
      ['binaryStatusCode', 'boolean', 1, true],
      ['binaryStatusCode', 'boolean', 0, false],
      ['binaryStatusCode', 'boolean', -1, false],
      ['binaryStatusCode', 'boolean', 0.5, true],
      ['binaryStatusCode', 'boolean', '1', ERR],
      ['binaryStatusCode', 'boolean', true, ERR],
      ['microGramPerCubicMeterCO', 'milliGramPerCubicMeterCO', 1500, 1.5],
      ['microGramPerCubicMeterCO', 'milliGramPerCubicMeterCO', 0, 0],
      ['microGramPerCubicMeterCO', 'milliGramPerCubicMeterCO', 0.5, 0.0005],
      ['milliGramPerCubicMeterCO', 'microGramPerCubicMeterCO', 2.5, 2500],
      ['milliGramPerCubicMeterCO', 'microGramPerCubicMeterCO', -1, -1000],
      ['ppmCO', 'milliGramPerCubicMeterCO', 10, 11.642],
      ['ppmCO', 'milliGramPerCubicMeterCO', 0.3, 0.34925999999999996],
      ['milliGramPerCubicMeterCO', 'ppmCO', 11.642, 10],
      ['milliGramPerCubicMeterCO', 'ppmCO', 1, 0.8589589417625838],
      ['hex', 'hsb', '#ff0000', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#00ff00', { b: 100, h: 120, s: 100 }],
      ['hex', 'hsb', '#0000ff', { b: 100, h: 240, s: 100 }],
      ['hex', 'hsb', '#ffffff', { b: 100, h: 0, s: 0 }],
      ['hex', 'hsb', '#000000', { b: 0, h: 0, s: 0 }],
      ['hex', 'hsb', '#808080', { b: 50, h: 0, s: 0 }],
      ['hex', 'hsb', '#abc', { b: 80, h: 210, s: 16 }],
      ['hex', 'hsb', '#FF8800', { b: 100, h: 32, s: 100 }],
      ['hex', 'hsb', '#12345a', { b: 35, h: 211, s: 80 }],
      ['hex', 'hsb', '#fe7a3b', { b: 99, h: 19, s: 76 }],
      ['hex', 'hsb', 'ff0000', ERR],
      ['hex', 'hsb', '#ff00', ERR],
      ['hex', 'hsb', '#ff0000ff', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#ff00zz', ERR],
      ['hex', 'hsb', '#gg0000', ERR],
      ['hex', 'hsb', '', ERR],
      ['hex', 'hsb', 5, ERR],
      ['hex', 'hsb', '#ff0000 ', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', ' #ff0000', ERR],
      ['hsb', 'hex', { h: 0, s: 100, b: 100 }, '#ff0000'],
      ['hsb', 'hex', { h: 120, s: 100, b: 100 }, '#00ff00'],
      ['hsb', 'hex', { h: 240, s: 50, b: 50 }, '#404080'],
      ['hsb', 'hex', { h: 360, s: 100, b: 100 }, '#000000'],
      ['hsb', 'hex', { h: -60, s: 100, b: 100 }, '#000000'],
      ['hsb', 'hex', { h: 359.9, s: 33.3, b: 77.7 }, '#c68484'],
      ['hsb', 'hex', { h: 30, s: 150, b: 100 }, '#ff4081'],
      ['hsb', 'hex', { h: 30, s: 100, b: 200 }, '#feff00'],
      ['hsb', 'hex', { h: 30, s: -50, b: 100 }, '#ff3f7f'],
      ['hsb', 'hex', { h: 30, s: 100, b: -10 }, '#e7f400'],
      ['hsb', 'hex', { h: 0, s: 0, b: 0 }, '#000000'],
      ['hsb', 'hex', { h: 200, s: 0, b: 100 }, '#ffffff'],
      ['hsb', 'hex', { h: 0, s: 100 }, ERR],
      ['hsb', 'hex', { h: 0, s: '100', b: 100 }, ERR],
      ['hsb', 'hex', { h: 0, s: 100, b: 100, x: 1 }, '#ff0000'],
      ['hsb', 'hex', '#ff0000', ERR],
      ['hsb', 'hex', [1, 2, 3], ERR],
      ['hsb', 'hex', { h: 720, s: 100, b: 100 }, '#000000'],
      ['hsb', 'hex', { h: 59.99, s: 100, b: 100 }, '#ffff00'],
      ['celsius', 'kelvin', 21.5, 294.65],
      ['celsius', 'kelvin', 0, 273.15],
      ['celsius', 'kelvin', -273.15, 0],
      ['kelvin', 'celsius', 300, 26.850000000000023],
      ['kelvin', 'celsius', 0, -273.15],
      ['metersPerSecond', 'kmh', 10, 36],
      ['metersPerSecond', 'kmh', 0.27, 0.9720000000000001],
      ['metersPerSecond', 'kmh', -3, -10.8],
      ['kmh', 'metersPerSecond', 36, 10],
      ['kmh', 'metersPerSecond', 100, 27.77777777777778],
      ['lux', 'wattPerSquareMeter', 1267, 10],
      ['lux', 'wattPerSquareMeter', 0, 0],
      ['lux', 'wattPerSquareMeter', 1, 0.007892659826361484],
      ['wattPerSquareMeter', 'lux', 10, 1267],
      ['wattPerSquareMeter', 'lux', 0.5, 63.35],
      ['milliSeconds', 'minutes', 90000, 1.5],
      ['milliSeconds', 'minutes', 1, 0.000016666666666666667],
      ['milliSeconds', 'minutes', 0, 0],
      ['minutes', 'milliSeconds', 1.5, 90000],
      ['minutes', 'milliSeconds', 2, 120000],
      ['percentage', 'oneToTen', 55, 5],
      ['percentage', 'oneToTen', 5, 1],
      ['percentage', 'oneToTen', 0, 1],
      ['percentage', 'oneToTen', 100, 10],
      ['percentage', 'oneToTen', -30, 1],
      ['percentage', 'oneToTen', 99.9, 9],
      ['percentage', 'oneToTen', 9.99, 1],
      ['percentage', 'oneToTen', 10, 1],
      ['percentage', 'oneToTen', 19.99, 1],
      ['percentage', 'oneToTen', 1e+30, 1],
      ['percentage', 'oneToTen', 'x', ERR],
      ['oneToTen', 'percentage', 7, 70],
      ['oneToTen', 'percentage', 7.9, 70],
      ['oneToTen', 'percentage', 0, 0],
      ['oneToTen', 'percentage', -2.5, -20],
      ['oneToTen', 'percentage', 1e+30, 0],
      ['oneToTen', 'percentage', 'x', ERR],
      ['boolean', 'onOff', true, 'on'],
      ['boolean', 'onOff', false, 'off'],
      ['boolean', 'onOff', 'on', ERR],
      ['onOff', 'boolean', 'on', true],
      ['onOff', 'boolean', 'ON', true],
      ['onOff', 'boolean', 'On', false],
      ['onOff', 'boolean', 'off', false],
      ['onOff', 'boolean', '', false],
      ['onOff', 'boolean', 1, ERR],
      ['hex', 'rgb', '#ff8800', { b: 0, g: 136, r: 255 }],
      ['hex', 'rgb', 'ff8800', { b: 0, g: 136, r: 255 }],
      ['hex', 'rgb', '#f80', { b: 0, g: 136, r: 255 }],
      ['hex', 'rgb', 'F80', { b: 0, g: 136, r: 255 }],
      ['hex', 'rgb', '#FfAa00', { b: 0, g: 170, r: 255 }],
      ['hex', 'rgb', '#GGGGGG', ERR],
      ['hex', 'rgb', '#ff8800ff', ERR],
      ['hex', 'rgb', '#ff88', ERR],
      ['hex', 'rgb', '', ERR],
      ['hex', 'rgb', '#', ERR],
      ['hex', 'rgb', 5, ERR],
      ['hex', 'rgb', '#ff8800 ', ERR],
      ['hex', 'rgb', '\n#ff8800', ERR],
      ['hex', 'rgb', '#FF8800\n', ERR],
      ['rgb', 'hex', { r: 255, g: 136, b: 0 }, '#ff8800'],
      ['rgb', 'hex', { r: 0, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 300, g: 1, b: 2 }, '#2c0102'],
      ['rgb', 'hex', { r: -1, g: 1, b: 2 }, '#ff0102'],
      ['rgb', 'hex', { r: 1.9, g: 2.9, b: 3.9 }, '#010203'],
      ['rgb', 'hex', { r: 256, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 1000, g: 0, b: 0 }, '#e80000'],
      ['rgb', 'hex', { r: 1e+30, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: -1e+30, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 255, g: 136 }, ERR],
      ['rgb', 'hex', { r: '255', g: 0, b: 0 }, ERR],
      ['rgb', 'hex', '#ff0000', ERR],
      ['rgb', 'hex', { R: 255, g: 0, b: 0 }, ERR],
      ['rgb', 'hex', { r: 255.9, g: 0, b: 0 }, '#ff0000'],
      ['rgb', 'hex', { r: -0.5, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 65536, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: -256, g: -257, b: -255 }, '#00ff01'],
      ['milliSeconds', 'seconds', 1500, 1.5],
      ['milliSeconds', 'seconds', 0, 0],
      ['seconds', 'milliSeconds', 1.5, 1500],
      ['seconds', 'milliSeconds', 3, 3000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09Z', 1714979289000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09.123Z', 1714979289123],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09.123456789Z', 1714979289123],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09.1234567891234Z', 1714979289123],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09+02:00', 1714972089000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09-05:30', 1714999089000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09.5+02:00', 1714972089500],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06t07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06 07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-02-30T00:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-02-29T00:00:00Z', 1709164800000],
      ['isoTimestamp', 'unixMilliSeconds', '2023-02-29T00:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-12-31T23:59:60Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T24:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-13-01T00:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-00-10T00:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-00T00:00:00Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '0001-01-01T00:00:00Z', -62135596800000],
      ['isoTimestamp', 'unixMilliSeconds', '0000-01-01T00:00:00Z', -62167219200000],
      ['isoTimestamp', 'unixMilliSeconds', '9999-12-31T23:59:59Z', 253402300799000],
      ['isoTimestamp', 'unixMilliSeconds', '1969-12-31T23:59:59.5Z', -500],
      ['isoTimestamp', 'unixMilliSeconds', '1900-01-01T00:00:00Z', -2208988800000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09+24:00', 1714892889000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09+23:59', 1714892949000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09+00:60', 1714975689000],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09+0200', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09,123Z', 1714979289123],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09.Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', ' 2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09Z ', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '24-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-5-6T07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '+2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixMilliSeconds', '2024-05-06T07:08:09-00:00', 1714979289000],
      ['isoTimestamp', 'unixMilliSeconds', '2262-04-11T23:47:16Z', 9223372036000],
      ['isoTimestamp', 'unixMilliSeconds', '2262-04-11T23:47:17Z', 9223372037000],
      ['isoTimestamp', 'unixMilliSeconds', '1677-09-21T00:12:43Z', -9223372037000],
      ['isoTimestamp', 'unixMilliSeconds', '1677-09-21T00:12:44Z', -9223372036000],
      ['isoTimestamp', 'unixMilliSeconds', '1677-09-21T00:12:43.145224192Z', -9223372036855],
      ['isoTimestamp', 'unixMilliSeconds', 5, ERR],
      ['isoTimestamp', 'unixMilliSeconds', '', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09Z', 1714979289000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09.123Z', 1714979289123000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09.123456789Z', 1714979289123456800],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09.1234567891234Z', 1714979289123456800],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09+02:00', 1714972089000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09-05:30', 1714999089000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09.5+02:00', 1714972089500000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06t07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06 07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-02-30T00:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-02-29T00:00:00Z', 1709164800000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2023-02-29T00:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-12-31T23:59:60Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T24:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-13-01T00:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-00-10T00:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-00T00:00:00Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '0001-01-01T00:00:00Z', -6795364578871345000],
      ['isoTimestamp', 'unixNanoSeconds', '0000-01-01T00:00:00Z', -6826986978871345000],
      ['isoTimestamp', 'unixNanoSeconds', '9999-12-31T23:59:59Z', -4852116232933722000],
      ['isoTimestamp', 'unixNanoSeconds', '1969-12-31T23:59:59.5Z', -500000000],
      ['isoTimestamp', 'unixNanoSeconds', '1900-01-01T00:00:00Z', -2208988800000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09+24:00', 1714892889000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09+23:59', 1714892949000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09+00:60', 1714975689000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09+0200', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09,123Z', 1714979289123000000],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09.Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', ' 2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09Z ', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '24-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-5-6T07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '+2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixNanoSeconds', '2024-05-06T07:08:09-00:00', 1714979289000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2262-04-11T23:47:16Z', 9223372036000000000],
      ['isoTimestamp', 'unixNanoSeconds', '2262-04-11T23:47:17Z', -9223372036709552000],
      ['isoTimestamp', 'unixNanoSeconds', '1677-09-21T00:12:43Z', 9223372036709552000],
      ['isoTimestamp', 'unixNanoSeconds', '1677-09-21T00:12:44Z', -9223372036000000000],
      ['isoTimestamp', 'unixNanoSeconds', '1677-09-21T00:12:43.145224192Z', -9223372036854776000],
      ['isoTimestamp', 'unixNanoSeconds', 5, ERR],
      ['isoTimestamp', 'unixNanoSeconds', '', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.123Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.123456789Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.1234567891234Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+02:00', 1714972089],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09-05:30', 1714999089],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.5+02:00', 1714972089],
      ['isoTimestamp', 'unixSeconds', '2024-05-06t07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06 07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-02-30T00:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-02-29T00:00:00Z', 1709164800],
      ['isoTimestamp', 'unixSeconds', '2023-02-29T00:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-12-31T23:59:60Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T24:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-13-01T00:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-00-10T00:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-00T00:00:00Z', ERR],
      ['isoTimestamp', 'unixSeconds', '0001-01-01T00:00:00Z', -62135596800],
      ['isoTimestamp', 'unixSeconds', '0000-01-01T00:00:00Z', -62167219200],
      ['isoTimestamp', 'unixSeconds', '9999-12-31T23:59:59Z', 253402300799],
      ['isoTimestamp', 'unixSeconds', '1969-12-31T23:59:59.5Z', -1],
      ['isoTimestamp', 'unixSeconds', '1900-01-01T00:00:00Z', -2208988800],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+24:00', 1714892889],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+23:59', 1714892949],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+00:60', 1714975689],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+0200', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09,123Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08Z', ERR],
      ['isoTimestamp', 'unixSeconds', ' 2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09Z ', ERR],
      ['isoTimestamp', 'unixSeconds', '24-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-5-6T07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '+2024-05-06T07:08:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09-00:00', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2262-04-11T23:47:16Z', 9223372036],
      ['isoTimestamp', 'unixSeconds', '2262-04-11T23:47:17Z', 9223372037],
      ['isoTimestamp', 'unixSeconds', '1677-09-21T00:12:43Z', -9223372037],
      ['isoTimestamp', 'unixSeconds', '1677-09-21T00:12:44Z', -9223372036],
      ['isoTimestamp', 'unixSeconds', '1677-09-21T00:12:43.145224192Z', -9223372037],
      ['isoTimestamp', 'unixSeconds', 5, ERR],
      ['isoTimestamp', 'unixSeconds', '', ERR],
      ['unixMilliSeconds', 'isoTimestamp', 1715000889123, '2024-05-06T13:08:09Z'],
      ['unixMilliSeconds', 'isoTimestamp', '1715000889123', '2024-05-06T13:08:09Z'],
      ['unixMilliSeconds', 'isoTimestamp', 0, '1970-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', -1, '1969-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', -1001, '1969-12-31T23:59:58Z'],
      ['unixMilliSeconds', 'isoTimestamp', -1000, '1969-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', 999, '1970-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', 1.9, '1970-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', -1.9, '1969-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', '+5', '1970-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', '-5', '1969-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', ' 5', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '5 ', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '1_000', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '0x10', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '007', '1970-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', '', ERR],
      ['unixMilliSeconds', 'isoTimestamp', 'abc', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '1.5', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '1e3', ERR],
      ['unixMilliSeconds', 'isoTimestamp', 100000000000000000000, '-292275055-05-16T16:47:04Z'],
      ['unixMilliSeconds', 'isoTimestamp', -100000000000000000000, '-292275055-05-16T16:47:04Z'],
      ['unixMilliSeconds', 'isoTimestamp', 1000000000000000, '33658-09-27T01:46:40Z'],
      ['unixMilliSeconds', 'isoTimestamp', '9223372036854775807', '292278994-08-17T07:12:55Z'],
      ['unixMilliSeconds', 'isoTimestamp', '9223372036854775808', ERR],
      ['unixMilliSeconds', 'isoTimestamp', '-9223372036854775808', '-292275055-05-16T16:47:04Z'],
      ['unixMilliSeconds', 'isoTimestamp', 253402300800000, '10000-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', 253402300799999, '9999-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', -62135596800001, '0000-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', -62135596800000, '0001-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', -62167219200000, '0000-01-01T00:00:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', -62167219200001, '-0001-12-31T23:59:59Z'],
      ['unixMilliSeconds', 'isoTimestamp', 1000000000000000000, '31690708-07-05T01:46:40Z'],
      ['unixMilliSeconds', 'isoTimestamp', 100000000000000000, '3170843-11-07T09:46:40Z'],
      ['unixMilliSeconds', 'isoTimestamp', 9007199254740992, '287396-10-12T08:59:00Z'],
      ['unixMilliSeconds', 'isoTimestamp', true, ERR],
      ['unixMilliSeconds', 'isoTimestamp', null, null],
      ['unixMilliSeconds', 'unixNanoSeconds', 1715000889123, 1715000889123000000],
      ['unixMilliSeconds', 'unixNanoSeconds', '1715000889123', 1715000889123000000],
      ['unixMilliSeconds', 'unixNanoSeconds', 0, 0],
      ['unixMilliSeconds', 'unixNanoSeconds', -1, -1000000],
      ['unixMilliSeconds', 'unixNanoSeconds', -1001, -1001000000],
      ['unixMilliSeconds', 'unixNanoSeconds', -1000, -1000000000],
      ['unixMilliSeconds', 'unixNanoSeconds', 999, 999000000],
      ['unixMilliSeconds', 'unixNanoSeconds', 1.9, 1000000],
      ['unixMilliSeconds', 'unixNanoSeconds', -1.9, -1000000],
      ['unixMilliSeconds', 'unixNanoSeconds', '+5', 5000000],
      ['unixMilliSeconds', 'unixNanoSeconds', '-5', -5000000],
      ['unixMilliSeconds', 'unixNanoSeconds', ' 5', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '5 ', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '1_000', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '0x10', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '007', 7000000],
      ['unixMilliSeconds', 'unixNanoSeconds', '', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', 'abc', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '1.5', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '1e3', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', 100000000000000000000, 0],
      ['unixMilliSeconds', 'unixNanoSeconds', -100000000000000000000, 0],
      ['unixMilliSeconds', 'unixNanoSeconds', 1000000000000000, 3875820019684212700],
      ['unixMilliSeconds', 'unixNanoSeconds', '9223372036854775807', -1000000],
      ['unixMilliSeconds', 'unixNanoSeconds', '9223372036854775808', ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', '-9223372036854775808', 0],
      ['unixMilliSeconds', 'unixNanoSeconds', 253402300800000, -4852116231933723000],
      ['unixMilliSeconds', 'unixNanoSeconds', 253402300799999, -4852116231934723000],
      ['unixMilliSeconds', 'unixNanoSeconds', -62135596800001, -6795364578872346000],
      ['unixMilliSeconds', 'unixNanoSeconds', -62135596800000, -6795364578871345000],
      ['unixMilliSeconds', 'unixNanoSeconds', -62167219200000, -6826986978871345000],
      ['unixMilliSeconds', 'unixNanoSeconds', -62167219200001, -6826986978872346000],
      ['unixMilliSeconds', 'unixNanoSeconds', 1000000000000000000, 2003764205206896600],
      ['unixMilliSeconds', 'unixNanoSeconds', 100000000000000000, 200376420520689660],
      ['unixMilliSeconds', 'unixNanoSeconds', 9007199254740992, 5188146770730811000],
      ['unixMilliSeconds', 'unixNanoSeconds', true, ERR],
      ['unixMilliSeconds', 'unixNanoSeconds', null, null],
      ['unixNanoSeconds', 'isoTimestamp', 1715000889123, '1970-01-01T00:28:35Z'],
      ['unixNanoSeconds', 'isoTimestamp', '1715000889123', '1970-01-01T00:28:35Z'],
      ['unixNanoSeconds', 'isoTimestamp', 0, '1970-01-01T00:00:00Z'],
      ['unixNanoSeconds', 'isoTimestamp', -1, '1969-12-31T23:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', -1001, '1969-12-31T23:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', -1000, '1969-12-31T23:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', 999, '1970-01-01T00:00:00Z'],
      ['unixNanoSeconds', 'isoTimestamp', 1.9, '1970-01-01T00:00:00Z'],
      ['unixNanoSeconds', 'isoTimestamp', -1.9, '1969-12-31T23:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', '+5', '1970-01-01T00:00:00Z'],
      ['unixNanoSeconds', 'isoTimestamp', '-5', '1969-12-31T23:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', ' 5', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '5 ', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '1_000', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '0x10', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '007', '1970-01-01T00:00:00Z'],
      ['unixNanoSeconds', 'isoTimestamp', '', ERR],
      ['unixNanoSeconds', 'isoTimestamp', 'abc', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '1.5', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '1e3', ERR],
      ['unixNanoSeconds', 'isoTimestamp', 100000000000000000000, '1677-09-21T00:12:43Z'],
      ['unixNanoSeconds', 'isoTimestamp', -100000000000000000000, '1677-09-21T00:12:43Z'],
      ['unixNanoSeconds', 'isoTimestamp', 1000000000000000, '1970-01-12T13:46:40Z'],
      ['unixNanoSeconds', 'isoTimestamp', '9223372036854775807', '2262-04-11T23:47:16Z'],
      ['unixNanoSeconds', 'isoTimestamp', '9223372036854775808', ERR],
      ['unixNanoSeconds', 'isoTimestamp', '-9223372036854775808', '1677-09-21T00:12:43Z'],
      ['unixNanoSeconds', 'isoTimestamp', 253402300800000, '1970-01-03T22:23:22Z'],
      ['unixNanoSeconds', 'isoTimestamp', 253402300799999, '1970-01-03T22:23:22Z'],
      ['unixNanoSeconds', 'isoTimestamp', -62135596800001, '1969-12-31T06:44:24Z'],
      ['unixNanoSeconds', 'isoTimestamp', -62135596800000, '1969-12-31T06:44:24Z'],
      ['unixNanoSeconds', 'isoTimestamp', -62167219200000, '1969-12-31T06:43:52Z'],
      ['unixNanoSeconds', 'isoTimestamp', -62167219200001, '1969-12-31T06:43:52Z'],
      ['unixNanoSeconds', 'isoTimestamp', 1000000000000000000, '2001-09-09T01:46:40Z'],
      ['unixNanoSeconds', 'isoTimestamp', 100000000000000000, '1973-03-03T09:46:40Z'],
      ['unixNanoSeconds', 'isoTimestamp', 9007199254740992, '1970-04-15T05:59:59Z'],
      ['unixNanoSeconds', 'isoTimestamp', true, ERR],
      ['unixNanoSeconds', 'isoTimestamp', null, null],
      ['unixSeconds', 'isoTimestamp', 1715000889123, '56316-03-20T07:52:03Z'],
      ['unixSeconds', 'isoTimestamp', '1715000889123', '56316-03-20T07:52:03Z'],
      ['unixSeconds', 'isoTimestamp', 0, '1970-01-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', -1, '1969-12-31T23:59:59Z'],
      ['unixSeconds', 'isoTimestamp', -1001, '1969-12-31T23:43:19Z'],
      ['unixSeconds', 'isoTimestamp', -1000, '1969-12-31T23:43:20Z'],
      ['unixSeconds', 'isoTimestamp', 999, '1970-01-01T00:16:39Z'],
      ['unixSeconds', 'isoTimestamp', 1.9, '1970-01-01T00:00:01Z'],
      ['unixSeconds', 'isoTimestamp', -1.9, '1969-12-31T23:59:59Z'],
      ['unixSeconds', 'isoTimestamp', '+5', '1970-01-01T00:00:05Z'],
      ['unixSeconds', 'isoTimestamp', '-5', '1969-12-31T23:59:55Z'],
      ['unixSeconds', 'isoTimestamp', ' 5', ERR],
      ['unixSeconds', 'isoTimestamp', '5 ', ERR],
      ['unixSeconds', 'isoTimestamp', '1_000', ERR],
      ['unixSeconds', 'isoTimestamp', '0x10', ERR],
      ['unixSeconds', 'isoTimestamp', '007', '1970-01-01T00:00:07Z'],
      ['unixSeconds', 'isoTimestamp', '', ERR],
      ['unixSeconds', 'isoTimestamp', 'abc', ERR],
      ['unixSeconds', 'isoTimestamp', '1.5', ERR],
      ['unixSeconds', 'isoTimestamp', '1e3', ERR],
      ['unixSeconds', 'isoTimestamp', 100000000000000000000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', -100000000000000000000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', 1000000000000000, '31690708-07-05T01:46:40Z'],
      ['unixSeconds', 'isoTimestamp', '9223372036854775807', '292277026596-12-04T15:30:07Z'],
      ['unixSeconds', 'isoTimestamp', '9223372036854775808', ERR],
      ['unixSeconds', 'isoTimestamp', '-9223372036854775808', '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', 253402300800000, '8031969-04-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', 253402300799999, '8031969-03-31T23:59:59Z'],
      ['unixSeconds', 'isoTimestamp', -62135596800001, '-1967029-04-27T23:59:59Z'],
      ['unixSeconds', 'isoTimestamp', -62135596800000, '-1967029-04-28T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', -62167219200000, '-1968031-04-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', -62167219200001, '-1968031-03-31T23:59:59Z'],
      ['unixSeconds', 'isoTimestamp', 1000000000000000000, '31688740476-10-23T01:46:40Z'],
      ['unixSeconds', 'isoTimestamp', 100000000000000000, '3168875820-09-06T09:46:40Z'],
      ['unixSeconds', 'isoTimestamp', 9007199254740992, '285428751-11-12T07:36:32Z'],
      ['unixSeconds', 'isoTimestamp', true, ERR],
      ['unixSeconds', 'isoTimestamp', null, null],
      ['unixSeconds', 'unixMilliSeconds', 1715000889123, 1715000889123000],
      ['unixSeconds', 'unixMilliSeconds', '1715000889123', 1715000889123000],
      ['unixSeconds', 'unixMilliSeconds', 0, 0],
      ['unixSeconds', 'unixMilliSeconds', -1, -1000],
      ['unixSeconds', 'unixMilliSeconds', -1001, -1001000],
      ['unixSeconds', 'unixMilliSeconds', -1000, -1000000],
      ['unixSeconds', 'unixMilliSeconds', 999, 999000],
      ['unixSeconds', 'unixMilliSeconds', 1.9, 1000],
      ['unixSeconds', 'unixMilliSeconds', -1.9, -1000],
      ['unixSeconds', 'unixMilliSeconds', '+5', 5000],
      ['unixSeconds', 'unixMilliSeconds', '-5', -5000],
      ['unixSeconds', 'unixMilliSeconds', ' 5', ERR],
      ['unixSeconds', 'unixMilliSeconds', '5 ', ERR],
      ['unixSeconds', 'unixMilliSeconds', '1_000', ERR],
      ['unixSeconds', 'unixMilliSeconds', '0x10', ERR],
      ['unixSeconds', 'unixMilliSeconds', '007', 7000],
      ['unixSeconds', 'unixMilliSeconds', '', ERR],
      ['unixSeconds', 'unixMilliSeconds', 'abc', ERR],
      ['unixSeconds', 'unixMilliSeconds', '1.5', ERR],
      ['unixSeconds', 'unixMilliSeconds', '1e3', ERR],
      ['unixSeconds', 'unixMilliSeconds', 100000000000000000000, 0],
      ['unixSeconds', 'unixMilliSeconds', -100000000000000000000, 0],
      ['unixSeconds', 'unixMilliSeconds', 1000000000000000, 1000000000000000000],
      ['unixSeconds', 'unixMilliSeconds', '9223372036854775807', -1000],
      ['unixSeconds', 'unixMilliSeconds', '9223372036854775808', ERR],
      ['unixSeconds', 'unixMilliSeconds', '-9223372036854775808', 0],
      ['unixSeconds', 'unixMilliSeconds', 253402300800000, 253402300800000000],
      ['unixSeconds', 'unixMilliSeconds', 253402300799999, 253402300799999000],
      ['unixSeconds', 'unixMilliSeconds', -62135596800001, -62135596800001000],
      ['unixSeconds', 'unixMilliSeconds', -62135596800000, -62135596800000000],
      ['unixSeconds', 'unixMilliSeconds', -62167219200000, -62167219200000000],
      ['unixSeconds', 'unixMilliSeconds', -62167219200001, -62167219200001000],
      ['unixSeconds', 'unixMilliSeconds', 1000000000000000000, 3875820019684212700],
      ['unixSeconds', 'unixMilliSeconds', 100000000000000000, 7766279631452242000],
      ['unixSeconds', 'unixMilliSeconds', 9007199254740992, 9007199254740992000],
      ['unixSeconds', 'unixMilliSeconds', true, ERR],
      ['unixSeconds', 'unixMilliSeconds', null, null],
      ['boolean', 'zwaveContactState', true, 'Door/Window Closed'],
      ['boolean', 'zwaveContactState', false, 'Door/Window Open'],
      ['boolean', 'zwaveContactState', 'x', ERR],
      ['zwaveContactState', 'boolean', 'Door/Window Open', false],
      ['zwaveContactState', 'boolean', 'Door/Window Closed', true],
      ['zwaveContactState', 'boolean', 'Clear', false],
      ['zwaveContactState', 'boolean', 'clear', ERR],
      ['zwaveContactState', 'boolean', 'x', ERR],
      ['zwaveContactState', 'boolean', 5, ERR],
      ['exampleHex', 'exampleRgb', '#ff8800', { b: 0, g: 136, r: 255 }],
      ['exampleHex', 'exampleRgb', 'ff8800', ERR],
      ['exampleHex', 'exampleRgb', '#f80', { b: 0, g: 136, r: 255 }],
      ['exampleHex', 'exampleRgb', '#FF8800', { b: 0, g: 136, r: 255 }],
      ['exampleHex', 'exampleRgb', 5, ERR],
      ['exampleHex', 'exampleRgb', '', ERR],
      ['exampleRgb', 'exampleHex', { r: 255, g: 136, b: 0 }, '#ff8800'],
      ['exampleRgb', 'exampleHex', { r: 300, g: 0, b: 0 }, '#2c0000'],
      ['exampleRgb', 'exampleHex', { r: 1, g: 2 }, ERR],
      ['rgb', 'hex', { r: 4294967301, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 4294967296, g: 1, b: 2 }, '#000102'],
      ['rgb', 'hex', { r: 10000000000, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 2147483648, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 2147483653, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: 9223372036854776000, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: -2147483653, g: 0, b: 0 }, '#000000'],
      ['rgb', 'hex', { r: -4294967301, g: 0, b: 0 }, '#000000'],
      ['hsb', 'hex', { h: 30, s: 100, b: 1000000000000 }, '#000000'],
      ['hsb', 'hex', { h: 30, s: 1000000000000, b: 100 }, '#ff0000'],
      ['hsb', 'hex', { h: 1e+300, s: 100, b: 100 }, '#000000'],
      ['hsb', 'hex', { h: 30, s: 100, b: 10000000000 }, '#000000'],
      ['hsb', 'hex', { h: 30, s: 50, b: 5000000000 }, '#000000'],
      ['hex', 'hsb', '#ff 00 00', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '# ff0000', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#f 0 0', { b: 5, h: 0, s: 100 }],
      ['hex', 'hsb', '#ff\t00\t00', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#ff\n0000', ERR],
      ['hex', 'hsb', '#ff0000\n', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#FF0000', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#ff_000', ERR],
      ['hex', 'hsb', '#+f0000', ERR],
      ['hex', 'hsb', '#f 0', ERR],
      ['hex', 'hsb', '#abc', { b: 80, h: 210, s: 16 }],
      ['hex', 'hsb', '#ab', ERR],
      ['hex', 'hsb', '#ABCD', ERR],
      ['hex', 'hsb', '#fffffffff', { b: 100, h: 0, s: 0 }],
      ['hex', 'hsb', '#a b', ERR],
      ['hex', 'hsb', '#a\u00a0b c', { b: 4, h: 210, s: 16 }],
      ['hex', 'hsb', '#0 0 0', { b: 0, h: 0, s: 0 }],
      ['hex', 'hsb', '#000 000', { b: 0, h: 0, s: 0 }],
      ['hex', 'hsb', '#fg0', ERR],
      ['hex', 'hsb', '#fg0000', ERR],
      ['hex', 'hsb', '#ff0 0', { b: 100, h: 0, s: 100 }],
      ['hex', 'hsb', '#ff00 0', { b: 100, h: 0, s: 100 }],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+25:00', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+24:01', 1714892829],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+99:99', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09-24:00', 1715065689],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+00:61', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+0:00', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09+00:0', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.0Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.123456789012Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T7:08:09Z', 1714979289],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:8:09Z', ERR],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:9Z', ERR],
      ['unixSeconds', 'isoTimestamp', -9223372036854776000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', 9223372036854776000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', '-9223372036854775808', '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', '9223372036854775807', '292277026596-12-04T15:30:07Z'],
      ['unixSeconds', 'isoTimestamp', -9223372028741760000, '-292277022400-03-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', -9223372028741760000, '-292277022400-03-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', -9223372028741760000, '-292277022400-03-01T00:00:00Z'],
      ['unixSeconds', 'isoTimestamp', 9223372036, '2262-04-11T23:47:16Z'],
      ['unixSeconds', 'isoTimestamp', 10000000000000000000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', -10000000000000000000, '292277026596-12-04T15:30:08Z'],
      ['unixSeconds', 'isoTimestamp', -9300000000000000000, '292277026596-12-04T15:30:08Z'],
      ['unixMilliSeconds', 'isoTimestamp', '-9223372036854775808', '-292275055-05-16T16:47:04Z'],
      ['unixMilliSeconds', 'isoTimestamp', '9223372036854775807', '292278994-08-17T07:12:55Z'],
      ['unixMilliSeconds', 'isoTimestamp', -9223372036854776000, '-292275055-05-16T16:47:04Z'],
      ['unixNanoSeconds', 'isoTimestamp', '-9223372036854775808', '1677-09-21T00:12:43Z'],
      ['unixNanoSeconds', 'isoTimestamp', '9223372036854775807', '2262-04-11T23:47:16Z'],
    ];

    it('gives the Go result for every row', () => {
      expect(rows.length).toBeGreaterThan(500);
      for (const [from, to, input, expected] of rows) {
        const context = `${from} -> ${to} with ${JSON.stringify(input)}`;
        if (expected === ERR) {
          expect(() => convert(input, id(from), id(to))).withContext(context).toThrowError(ConversionError);
        } else {
          expect(convert(input, id(from), id(to))).withContext(context).toEqual(expected);
        }
      }
    });
  });

  describe('Go reference: paths, identity, null and cleanup', () => {
    const rows: Edge[] = [
      ['microGramPerCubicMeterCO', 'ppmCO', 1164.2, 1.0000000000000002],
      ['microGramPerCubicMeterCO', 'ppmCO', 0, 0],
      ['ppmCO', 'microGramPerCubicMeterCO', 1, 1164.1999999999998],
      ['rgb', 'hsb', { r: 255, g: 136, b: 0 }, { b: 100, h: 32, s: 100 }],
      ['rgb', 'hsb', { r: 0, g: 0, b: 0 }, { b: 0, h: 0, s: 0 }],
      ['hsb', 'rgb', { h: 32, s: 100, b: 100 }, { b: 0, g: 136, r: 255 }],
      ['onOff', 'binaryStatusCode', 'on', 1],
      ['onOff', 'binaryStatusCode', 'off', 0],
      ['binaryStatusCode', 'onOff', 1, 'on'],
      ['binaryStatusCode', 'onOff', 0, 'off'],
      ['anyClear', 'zwaveContactState', 'clear', 'Door/Window Open'],
      ['anyClear', 'zwaveContactState', 'not clear', 'Door/Window Closed'],
      ['zwaveContactState', 'anyClear', 'Door/Window Closed', 'not clear'],
      ['zwaveContactState', 'anyClear', 'Clear', 'clear'],
      ['zwaveContactState', 'anyClear', 'x', ERR],
      ['onOff', 'zwaveContactState', 'on', 'Door/Window Closed'],
      ['zwaveContactState', 'onOff', 'Door/Window Open', 'off'],
      ['binaryStatusCode', 'anyClear', 1, 'not clear'],
      ['unixSeconds', 'unixNanoSeconds', 1715000889, 1715000889000000000],
      ['unixSeconds', 'unixNanoSeconds', '1715000889', 1715000889000000000],
      ['unixSeconds', 'unixNanoSeconds', 10000000000, -8446744073709552000],
      ['unixSeconds', 'unixNanoSeconds', 1000000000000, 3875820019684212700],
      ['unixNanoSeconds', 'unixSeconds', 1715000889123456800, 1715000889],
      ['unixNanoSeconds', 'unixSeconds', 1715000890000000000, 1715000890],
      ['unixNanoSeconds', 'unixSeconds', -1, -1],
      ['unixMilliSeconds', 'unixSeconds', 1715000889123, 1715000889],
      ['unixMilliSeconds', 'unixSeconds', -1, -1],
      ['unixSeconds', 'unixMilliSeconds', 1715000889, 1715000889000],
      ['unixNanoSeconds', 'unixMilliSeconds', 1715000889123456800, 1715000889000],
      ['unixMilliSeconds', 'unixNanoSeconds', 1715000889123, 1715000889123000000],
      ['isoTimestamp', 'unixSeconds', '2024-05-06T07:08:09.999Z', 1714979289],
      ['seconds', 'minutes', 90, 1.5],
      ['seconds', 'minutes', 0.5, 0.008333333333333333],
      ['minutes', 'seconds', 1.5, 90],
      ['milliSeconds', 'minutes', 90000, 1.5],
      ['percentage', 'hex', 50, ERR],
      ['celsius', 'hPa', 5, ERR],
      ['hex', 'hsbH', '#ff0000', ERR],
      ['hsbH', 'hex', 1, ERR],
      ['nowhere', 'celsius', 1, ERR],
      ['celsius', 'nowhere', 1, ERR],
      ['kmh', 'celsius', 1, ERR],
      ['hex', 'exampleHex', '#ff0000', ERR],
      ['celsius', 'celsius', 5, 5],
      ['celsius', 'celsius', 'anything', 'anything'],
      ['celsius', 'celsius', null, null],
      ['celsius', 'celsius', { a: 1 }, { a: 1 }],
      ['celsius', 'celsius', [1, 2], [1, 2]],
      ['nowhere', 'nowhere', 5, 5],
      ['celsius', 'kelvin', null, null],
      ['nowhere', 'kelvin', null, null],
      ['celsius', 'nowhere', null, null],
      ['celsius', 'kelvin', 'x', ERR],
      ['celsius', 'kelvin', [1], ERR],
      ['celsius', 'kelvin', { a: 1 }, ERR],
      ['celsius', 'kelvin', true, ERR],
      ['hsb', 'hex', { h: 0, s: 100, b: 100, extra: [1, { z: null }] }, '#ff0000'],
    ];

    it('gives the Go result for every row', () => {
      expect(rows.length).toBeGreaterThan(40);
      for (const [from, to, input, expected] of rows) {
        const context = `${from} -> ${to} with ${JSON.stringify(input)}`;
        if (expected === ERR) {
          expect(() => convert(input, id(from), id(to))).withContext(context).toThrowError(ConversionError);
        } else {
          expect(convert(input, id(from), id(to))).withContext(context).toEqual(expected);
        }
      }
    });
  });

  describe('Go reference: extensions and the tests of the Go repository', () => {
    const rows: ExtensionRow[] = [
      ['celsius', 'urn:test:fahrenheit', 0, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 32],
      ['urn:test:fahrenheit', 'celsius', 0, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -17.77777777777778],
      ['urn:test:fahrenheit', 'kelvin', 0, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 255.3722222222222],
      ['kelvin', 'urn:test:fahrenheit', 0, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -459.66999999999996],
      ['celsius', 'urn:test:fahrenheit', 21.5, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 70.7],
      ['urn:test:fahrenheit', 'celsius', 21.5, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -5.833333333333333],
      ['urn:test:fahrenheit', 'kelvin', 21.5, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 267.31666666666666],
      ['kelvin', 'urn:test:fahrenheit', 21.5, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -420.96999999999997],
      ['celsius', 'urn:test:fahrenheit', -40, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -40],
      ['urn:test:fahrenheit', 'celsius', -40, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -40],
      ['urn:test:fahrenheit', 'kelvin', -40, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 233.14999999999998],
      ['kelvin', 'urn:test:fahrenheit', -40, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -531.67],
      ['celsius', 'urn:test:fahrenheit', 100, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 212],
      ['urn:test:fahrenheit', 'celsius', 100, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 37.77777777777778],
      ['urn:test:fahrenheit', 'kelvin', 100, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], 310.92777777777775],
      ['kelvin', 'urn:test:fahrenheit', 100, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['urn:test:fahrenheit', 'celsius', 0, '(x - 32) / 1.8', 'x']], -279.66999999999996],
      ['celsius', 'kelvin', 20, [['celsius', 'kelvin', 0, 't + 273', 't']], 293],
      ['microGramPerCubicMeterCO', 'ppmCO', 1164.2, [['microGramPerCubicMeterCO', 'ppmCO', -1, 'v / 1000 / 1.0', 'v']], 1.1642000000000001],
      ['urn:test:a', 'urn:test:b', 1, [['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:m', 1, 'x * 10', 'x'], ['urn:test:m', 'urn:test:b', 1, 'x * 10', 'x']], 2],
      ['urn:test:a', 'urn:test:b', 1, [['urn:test:a', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:m', 1, 'x * 10', 'x'], ['urn:test:m', 'urn:test:b', 1, 'x * 10', 'x']], 100],
      ['urn:test:a', 'urn:test:b', 1, [['urn:test:a', 'urn:test:m', 1, 'x * 10', 'x'], ['urn:test:m', 'urn:test:b', 1, 'x * 10', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x']], 2],
      ['rgb', 'urn:test:red', { r: 200, g: 1, b: 2 }, [['rgb', 'urn:test:red', 0, 'mapGet(c, \'r\')', 'c']], 200],
      ['hex', 'urn:test:red', '#c80102', [['rgb', 'urn:test:red', 0, 'mapGet(c, \'r\')', 'c']], 200],
      ['urn:test:a', 'urn:test:b', { k: true }, [['urn:test:a', 'urn:test:b', 0, 'mapSet(mapSet(x, \'v\', 1), \'w\', \'two\')', 'x']], { k: true, v: 1, w: 'two' }],
      ['urn:test:a', 'celsius', 1, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x']], ERR],
      ['urn:test:fahrenheit', 'celsius', 1, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 4, [['urn:test:a', 'urn:test:b', 0, '[my value] * 2', 'my value']], 8],
      ['urn:test:a', 'urn:test:b', 4, [['urn:test:a', 'urn:test:b', 0, 'x_1 * 2', 'x_1']], 8],
      ['urn:test:a', 'urn:test:b', 4, [['urn:test:a', 'urn:test:b', 0, 'y * 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 4, [['urn:test:a', 'urn:test:b', 0, '', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', '41', [['urn:test:a', 'urn:test:b', 0, 'atoi(x)', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 1', 'x']], 42],
      ['urn:test:a', 'urn:test:b', '41', [['urn:test:a', 'urn:test:b', 0, 'atoi(x)', 'x']], 41],
      ['celsius', 'urn:test:fahrenheit', 1, [['celsius', 'urn:test:fahrenheit', 0, 'x * 1.8 + 32', 'x'], ['celsius', 'urn:test:fahrenheit', 3, 'x', 'x']], 1],
      ['urn:test:foo', 'urn:test:bar', { b: 23, h: 246, s: 46 }, [['urn:test:foo', 'urn:test:bar', -1, '(mapSet(x, "b", (mapGet(x,"b")/100)*254))', 'x']], { b: 58.42, h: 246, s: 46 }],
      ['urn:test:foo', 'urn:test:bar', { b: 100, h: 32, s: 81 }, [['urn:test:foo', 'urn:test:bar', -1, '(mapSet(x, "b", (mapGet(x,"b")/100)*254))', 'x']], { b: 254, h: 32, s: 81 }],
      ['rgb', 'urn:test:foo', { r: 100, g: 32, b: 81 }, [['hsb', 'urn:test:foo', -1, '(mapSet(x, "b", (mapGet(x,"b")/100)*254))', 'x']], { b: 99.06, h: 316, s: 68 }],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 2],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 3],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 7],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 10],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 6],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 5],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'strlen(x)', 'x']], 0],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], -1],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], 1],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], 5],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], -1],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], -1],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], 2],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'strIndex(x, ".")', 'x']], -1],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], '0123456789'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], 'fooBAR'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'trimPrefix(x, "foo:")', 'x']], ''],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], 'foo'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], '0123456789'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], 'fooBAR'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'trimSuffix(x, ":4.2")', 'x']], ''],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], 'foo/4.2'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], '0123456789'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], 'fooBAR'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'replace(x, ":", "/")', 'x']], ''],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], 'o:'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], '23'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], 'oB'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], '.1'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'substr(x, 2, 4)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], 'FOO:4.2'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], '0123456789'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], 'FOOBAR'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'toUpperCase(x)', 'x']], ''],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], '4.2'],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], 'foo:4.2'],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], '0123456789'],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], 'foobar'],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'toLowerCase(x)', 'x']], ''],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], 123456789],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], 4.2],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], 123456789],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'atof(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], '42.13'],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], '42'],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x)', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'atof("42.13")', 'x']], 42.13],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(\'42\')', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], false],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], true],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'ntoa(x) == "42"', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'foo:4.2', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '0123456789', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 'fooBAR', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', '42.13', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42.13, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 42, [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', '', [['urn:test:foo', 'urn:test:bar', -1, 'atoi(ntoa(x))', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 638, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '10:38'],
      ['urn:test:foo', 'urn:test:bar', 68, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '01:08'],
      ['urn:test:foo', 'urn:test:bar', 0, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '00:00'],
      ['urn:test:foo', 'urn:test:bar', 59, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '00:59'],
      ['urn:test:foo', 'urn:test:bar', 3600, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '60:00'],
      ['urn:test:foo', 'urn:test:bar', -5, [['urn:test:foo', 'urn:test:bar', -1, '(((x-(x%60))/60) >= 10 ? "" : "0") + ntoa(((x-(x%60))/60)) + ":" + (((x%60 >= 10) ? "" : "0" ) + ntoa(x%60))', 'x']], '00:0-5'],
      ['urn:test:foo', 'urn:test:bar', { foo: 42 }, [['urn:test:foo', 'urn:test:bar', -1, 'mapDelete(mapSet(x, "bar", ntoa(mapGet(x, "foo")+1)), "foo")', 'x']], { bar: '43' }],
      ['urn:test:foo', 'urn:test:bar', 13, [['temp', 'urn:test:bar', -1, 'val - 10', 'val'], ['urn:test:foo', 'temp', -1, '4*x', 'x']], 42],
      ['urn:test:foo', 'urn:test:bar', 13, [['kelvin', 'urn:test:bar', -1, 'val - 10', 'val'], ['urn:test:foo', 'celsius', -1, '4*x', 'x']], 315.15],
      ['celsius', 'kelvin', 10, [['celsius', 'mid', -1, 'x * 2', 'x'], ['mid', 'kelvin', -1, 'x + 1', 'x']], 21],
      ['milliSeconds', 'seconds', 5000, [['milliSeconds', 'minutes', -1, 'x / 60000', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', true, [['urn:test:foo', 'urn:test:bar', -1, 'x ? 100 : 0', 'x']], 100],
      ['urn:test:foo', 'urn:test:bar', true, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2 ? 100 : 0', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', true, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', false, [['urn:test:foo', 'urn:test:bar', -1, 'x ? 100 : 0', 'x']], 0],
      ['urn:test:foo', 'urn:test:bar', false, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2 ? 100 : 0', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', false, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 5, [['urn:test:foo', 'urn:test:bar', -1, 'x ? 100 : 0', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 5, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2 ? 100 : 0', 'x']], 100],
      ['urn:test:foo', 'urn:test:bar', 5, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2', 'x']], true],
      ['urn:test:foo', 'urn:test:bar', 1, [['urn:test:foo', 'urn:test:bar', -1, 'x ? 100 : 0', 'x']], ERR],
      ['urn:test:foo', 'urn:test:bar', 1, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2 ? 100 : 0', 'x']], 0],
      ['urn:test:foo', 'urn:test:bar', 1, [['urn:test:foo', 'urn:test:bar', -1, 'x > 2', 'x']], false],
    ];

    it('gives the Go result for every row', () => {
      expect(rows.length).toBeGreaterThan(150);
      for (const [from, to, input, extensions, expected] of rows) {
        const context = `${from} -> ${to} with ${JSON.stringify(input)} and ${JSON.stringify(extensions)}`;
        if (expected === ERR) {
          expect(() => convert(input, id(from), id(to), extensionsOf(extensions))).withContext(context).toThrowError(ConversionError);
        } else {
          expect(convert(input, id(from), id(to), extensionsOf(extensions))).withContext(context).toEqual(expected);
        }
      }
    });
  });

  describe('Go reference: random extension graphs (negative distances, replaced edges, unreachable nodes)', () => {
    const rows: ExtensionRow[] = [
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:b', 'urn:test:d', -3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 2', 'x']], 0],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:b', 'urn:test:a', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 16', 'x']], 0],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:e', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 4', 'x']], ERR],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:b', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 16', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 32', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 64', 'x']], ERR],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:b', 'urn:test:e', -3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 8', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:a', 'urn:test:e', -8, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 6, 'x + 8', 'x']], 1],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 2', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 4, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:e', 'urn:test:e', 1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 8', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:b', 'urn:test:c', 1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 8', 'x']], 8],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:e', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 16', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 32', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:d', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 32', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:c', 'urn:test:c', 3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 0, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 8, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 16', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 32', 'x']], 0],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:d', 'urn:test:d', 0, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 4', 'x']], 0],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 2', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 4', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 8', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 16', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:b', 'urn:test:d', -1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 2', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:d', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:b', 'urn:test:d', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 8', 'x']], 1],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -6, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:c', 2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 8', 'x']], 0],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 8', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 16', 'x']], 0],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:a', 'urn:test:d', -5, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 16', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 32', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 64', 'x']], 16],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:b', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:e', 'urn:test:e', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 16', 'x']], 4],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:d', 'urn:test:c', 3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 1, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 7, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', 0, 'x + 16', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 32', 'x'], ['urn:test:b', 'urn:test:e', -3, 'x + 64', 'x']], 0],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:a', 'urn:test:a', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 8', 'x']], 12],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:d', 'urn:test:b', 5, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:c', 8, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 16', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 32', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:b', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 32', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 64', 'x']], 4],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:b', 'urn:test:d', -2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 16', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 32', 'x']], 32],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:e', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 8', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:d', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:b', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 4', 'x']], 5],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:b', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:c', 3, 'x + 8', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 32', 'x']], 32],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:a', 'urn:test:e', -7, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:d', 'urn:test:d', 4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 8', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 16', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 32', 'x']], 32],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:d', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 4', 'x'], ['urn:test:a', 'urn:test:b', 2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:c', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 4', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:b', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 8', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:c', 'urn:test:d', -2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 2', 'x']], 0],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:c', 'urn:test:d', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 4', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 8', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 32', 'x'], ['urn:test:d', 'urn:test:a', 7, 'x + 64', 'x']], 0],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:c', 'urn:test:d', 1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:c', 'urn:test:d', 0, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 4', 'x']], 0],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:a', 'urn:test:d', -6, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 11, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 4, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 16', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 32', 'x'], ['urn:test:d', 'urn:test:b', 4, 'x + 64', 'x']], 16],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:a', 'urn:test:e', -7, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 2', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 4', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 8', 'x']], 1],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:d', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 4', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:b', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 2', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:c', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -3, 'x + 2', 'x']], 0],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:e', 'urn:test:e', 3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 8', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 16', 'x']], ERR],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:a', 'urn:test:a', 1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 16', 'x']], 0],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:b', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 16', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 32', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 4', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 8', 'x']], 9],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 2', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:a', 'urn:test:d', -6, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:c', 'urn:test:c', 0, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 8', 'x']], 0],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:a', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 8', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:a', 'urn:test:c', 0, 'x + 1', 'x'], ['urn:test:e', 'urn:test:e', 3, 'x + 2', 'x'], ['urn:test:a', 'urn:test:a', 3, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 8', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 16', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 32', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 64', 'x']], 0],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:b', 'urn:test:d', -2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 8', 'x']], ERR],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:d', 'urn:test:c', 3, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 4', 'x']], 0],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:d', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 2', 'x']], 0],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:e', 'urn:test:a', 8, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 16', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 32', 'x']], 36],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:d', 'urn:test:a', 9, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 0, 'x + 8', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 16', 'x']], 0],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:e', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x']], 0],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:d', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 8', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 16', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 32', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 4', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 8', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 16', 'x'], ['urn:test:a', 'urn:test:a', 1, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:e', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 4', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 4, 'x + 16', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 32', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 64', 'x']], 0],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:a', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', 0, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 16', 'x'], ['urn:test:a', 'urn:test:d', -5, 'x + 32', 'x']], 10],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:e', 'urn:test:c', 7, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 8', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 16', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 32', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 64', 'x']], 0],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:b', 'urn:test:d', -4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:b', 'urn:test:b', 2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 32', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:e', 'urn:test:e', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 7, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 8, 'x + 16', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 32', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 64', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:d', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 16', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 32', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:d', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 4', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 32', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 64', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 4', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:b', 'urn:test:c', -2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 1, 'x + 4', 'x']], 0],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:a', 'urn:test:d', -6, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 16', 'x'], ['urn:test:c', 'urn:test:c', 4, 'x + 32', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 4', 'x']], 5],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:d', 'urn:test:a', 9, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -5, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:e', 'urn:test:c', 6, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 6, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:d', 'urn:test:e', 1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 3, 'x + 4', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:a', 'urn:test:d', -5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 8, 'x + 2', 'x']], ERR],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:b', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:e', 'urn:test:c', 7, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 8', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 32', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 64', 'x']], 0],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:d', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:a', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:b', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 3, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 8', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 16', 'x']], ERR],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:b', 'urn:test:c', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 4, 'x + 16', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 32', 'x']], 0],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:a', 'urn:test:b', 0, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 4', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:b', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 16', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 32', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 64', 'x']], 48],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 2', 'x']], 0],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:c', 'urn:test:c', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 6, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:a', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 4', 'x']], 4],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:e', 'urn:test:b', 7, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 4', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 8', 'x']], 0],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:e', 'urn:test:d', 4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 0, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 16', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 32', 'x']], 1],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:b', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 5, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 8', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 16', 'x']], 8],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:c', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 16', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 32', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 64', 'x']], 2],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:c', 'urn:test:e', -1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:e', 'urn:test:b', 6, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 4', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 8', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:b', 'urn:test:b', 0, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', 0, 'x + 8', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 16', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 32', 'x']], 24],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:a', 'urn:test:d', -4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:b', 'urn:test:c', 2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 11, 'x + 8', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 16', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 32', 'x']], 9],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:a', 'urn:test:d', -3, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 4', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 16', 'x']], 0],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:c', 'urn:test:e', -3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:a', 'urn:test:b', 0, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:e', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 16', 'x']], ERR],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:e', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:b', 'urn:test:d', -3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', -2, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:a', 'urn:test:a', 3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 1, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:c', 'urn:test:d', -1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 5, 'x + 4', 'x']], 4],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 3, 'x + 8', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:b', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:b', 'urn:test:c', 0, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 4', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 8', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 16', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 32', 'x']], 19],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:c', 'urn:test:d', 0, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:d', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:c', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 4', 'x']], 0],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:e', 'urn:test:b', 10, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 2', 'x']], 1],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 4', 'x'], ['urn:test:b', 'urn:test:c', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 16', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 32', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 64', 'x']], 64],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:a', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 4', 'x']], 1],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:a', 'urn:test:c', -3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 8, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:b', 'urn:test:a', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 4', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:e', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 8, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -8, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', 0, 'x + 16', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 32', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 64', 'x']], 0],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 8', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 16', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:b', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 4', 'x']], ERR],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:d', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 16', 'x']], 6],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 7, 'x + 16', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 32', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 64', 'x']], 32],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:d', 'urn:test:b', 5, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 2', 'x']], 0],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:d', 'urn:test:b', 7, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 16', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:c', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 16', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 32', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:a', 'urn:test:c', -1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 16', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 32', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 64', 'x']], 0],
      ['urn:test:a', 'urn:test:a', 0, [['urn:test:d', 'urn:test:d', 1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 4', 'x']], 0],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:a', 'urn:test:c', -2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 16', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:d', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:b', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 8, 'x + 16', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 32', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 4', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 8', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -3, 'x + 32', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:e', 'urn:test:e', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 4', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -5, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 6, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 6, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -5, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 16', 'x']], 10],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:d', 'urn:test:c', 5, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 4', 'x'], ['urn:test:c', 'urn:test:a', 8, 'x + 8', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 16', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:d', 'urn:test:a', 8, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 6, 'x + 4', 'x']], ERR],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:a', 'urn:test:c', -4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 8', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 32', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 64', 'x']], 41],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:b', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 4, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 4', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', -1, 'x + 16', 'x']], 0],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:d', 'urn:test:a', 8, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:d', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:b', 'urn:test:c', -2, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:e', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:a', 6, 'x + 8', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:d', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 4', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:c', -1, 'x + 16', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 32', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:c', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 4', 'x']], 1],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:a', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 7, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:b', 'urn:test:a', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 4', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 8', 'x']], 1],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:c', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 8', 'x']], 3],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:a', 'urn:test:a', 0, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 2', 'x']], 0],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:c', 'urn:test:a', 5, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 4', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:c', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 8', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -6, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -1, 'x + 4', 'x']], ERR],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 8', 'x'], ['urn:test:b', 'urn:test:b', 0, 'x + 16', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 32', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:a', 'urn:test:c', -3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 4', 'x']], 0],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:e', 'urn:test:e', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -8, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 16', 'x'], ['urn:test:c', 'urn:test:b', 2, 'x + 32', 'x']], 32],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:b', 'urn:test:b', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 4', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 8', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 32', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 64', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:a', 'urn:test:d', -4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:a', 'urn:test:a', 3, 'x + 4', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 16', 'x']], ERR],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:c', 'urn:test:d', -1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 4', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:e', 'urn:test:b', 6, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 4', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 8', 'x'], ['urn:test:c', 'urn:test:e', -1, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 32', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 64', 'x']], 96],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:c', 'urn:test:c', 1, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 4, 'x + 4', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 3, 'x + 2', 'x']], 0],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:c', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:a', 'urn:test:d', -3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 16', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 32', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 64', 'x']], 0],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:c', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 8', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 4', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 16', 'x'], ['urn:test:c', 'urn:test:a', 5, 'x + 32', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:e', 'urn:test:c', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:c', 8, 'x + 4', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 8', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 16', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 32', 'x']], 0],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:a', 'urn:test:c', -1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:c', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 11, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:e', 'urn:test:c', 7, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:b', 'urn:test:d', -3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 7, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 16', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 32', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:d', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 2', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:b', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:c', 'urn:test:d', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 8', 'x'], ['urn:test:a', 'urn:test:a', 1, 'x + 16', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 32', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 64', 'x']], 0],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:d', 'urn:test:b', 7, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 8', 'x']], 2],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:d', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 6, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 16', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 32', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:c', 'urn:test:c', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 8', 'x']], ERR],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:a', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 2', 'x']], ERR],
      ['urn:test:c', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 6, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 2', 'x'], ['urn:test:c', 'urn:test:d', 2, 'x + 4', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 32', 'x'], ['urn:test:c', 'urn:test:e', 0, 'x + 64', 'x']], 0],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:e', 'urn:test:b', 10, 'x + 1', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 8', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 16', 'x']], 18],
      ['urn:test:a', 'urn:test:c', 0, [['urn:test:d', 'urn:test:b', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:b', 'urn:test:a', 5, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 8, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 8', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 16', 'x']], 0],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:c', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:e', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 7, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 4, 'x + 8', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 32', 'x'], ['urn:test:d', 'urn:test:b', 8, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:b', 'urn:test:d', -1, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 2', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 32', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 64', 'x']], 16],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:a', 'urn:test:d', -4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:c', 'urn:test:c', 3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:b', 6, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 7, 'x + 16', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 32', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 64', 'x']], 96],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:e', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:e', 'urn:test:c', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:e', 3, 'x + 8', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 16', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 32', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:c', 'urn:test:d', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:c', 4, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:e', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 8, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:e', 'urn:test:a', 11, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 9, 'x + 2', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 4', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:b', 'urn:test:b', 3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 4', 'x']], 0],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -6, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:d', 'urn:test:b', 6, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 0, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 0, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:d', 0, [['urn:test:d', 'urn:test:e', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 8', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 16', 'x']], 0],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -3, 'x + 2', 'x']], 0],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 2', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:a', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 4, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:d', -4, 'x + 16', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 32', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:b', 0, [['urn:test:a', 'urn:test:a', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:a', 'urn:test:a', 1, 'x + 4', 'x'], ['urn:test:b', 'urn:test:a', 4, 'x + 8', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 16', 'x']], 16],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:b', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 16', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:a', 'urn:test:a', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 8', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 16', 'x']], ERR],
      ['urn:test:c', 'urn:test:b', 0, [['urn:test:e', 'urn:test:c', 7, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 11, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 32', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:d', 'urn:test:c', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:c', 1, 'x + 4', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:e', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:c', 'urn:test:d', -1, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', 0, 'x + 8', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 16', 'x'], ['urn:test:b', 'urn:test:c', -1, 'x + 32', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 64', 'x']], ERR],
      ['urn:test:d', 'urn:test:e', 0, [['urn:test:d', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 2, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 0, 'x + 8', 'x']], ERR],
      ['urn:test:e', 'urn:test:a', 0, [['urn:test:e', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:e', 'urn:test:a', 10, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 6, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -7, 'x + 4', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:a', 'urn:test:c', -2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:e', 'urn:test:e', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', 2, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', -1, 'x + 16', 'x'], ['urn:test:a', 'urn:test:d', -6, 'x + 32', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 2', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 16', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:e', 'urn:test:e', 0, 'x + 1', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 2', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:b', 3, 'x + 8', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 16', 'x'], ['urn:test:b', 'urn:test:e', -6, 'x + 32', 'x']], 0],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:e', 'urn:test:c', 5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:e', -2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:c', 'urn:test:e', -3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:a', 8, 'x + 16', 'x'], ['urn:test:e', 'urn:test:a', 11, 'x + 32', 'x']], ERR],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:c', 'urn:test:d', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 2', 'x'], ['urn:test:e', 'urn:test:c', 7, 'x + 4', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:c', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 0, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:e', -4, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:b', 'urn:test:c', 1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:d', -2, 'x + 8', 'x']], 0],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:e', 'urn:test:d', 3, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 4', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 8', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:a', 'urn:test:d', -6, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 2', 'x']], 0],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:b', 'urn:test:e', -6, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 4, 'x + 4', 'x'], ['urn:test:b', 'urn:test:d', -3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 6, 'x + 16', 'x'], ['urn:test:a', 'urn:test:e', -8, 'x + 32', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 64', 'x']], 56],
      ['urn:test:d', 'urn:test:a', 0, [['urn:test:d', 'urn:test:b', 8, 'x + 1', 'x'], ['urn:test:e', 'urn:test:e', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 4', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 16', 'x'], ['urn:test:a', 'urn:test:a', 1, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:c', 'urn:test:c', 1, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:b', 'urn:test:e', -5, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:b', 'urn:test:c', -1, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', 0, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 8', 'x'], ['urn:test:a', 'urn:test:c', -3, 'x + 16', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 32', 'x']], ERR],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:d', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 4', 'x'], ['urn:test:a', 'urn:test:e', -8, 'x + 8', 'x']], 2],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:e', 'urn:test:b', 7, 'x + 1', 'x'], ['urn:test:a', 'urn:test:e', -4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 8', 'x']], 2],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:c', 'urn:test:e', -1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:a', 8, 'x + 2', 'x'], ['urn:test:b', 'urn:test:a', 3, 'x + 4', 'x'], ['urn:test:d', 'urn:test:e', -2, 'x + 8', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 16', 'x']], ERR],
      ['urn:test:e', 'urn:test:c', 0, [['urn:test:a', 'urn:test:a', 1, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', 0, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -5, 'x + 4', 'x'], ['urn:test:e', 'urn:test:c', 7, 'x + 8', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 16', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 32', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 64', 'x']], 8],
      ['urn:test:a', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 6, 'x + 1', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 5, 'x + 4', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 8', 'x'], ['urn:test:a', 'urn:test:d', -2, 'x + 16', 'x']], ERR],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:e', 'urn:test:d', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:a', 'urn:test:e', -5, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 4, 'x + 2', 'x']], ERR],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:b', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:e', -2, 'x + 2', 'x'], ['urn:test:c', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 12, 'x + 8', 'x'], ['urn:test:e', 'urn:test:c', 6, 'x + 16', 'x']], ERR],
      ['urn:test:a', 'urn:test:b', 0, [['urn:test:e', 'urn:test:c', 8, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 0, 'x + 2', 'x'], ['urn:test:a', 'urn:test:e', -6, 'x + 4', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 8', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 16', 'x'], ['urn:test:e', 'urn:test:d', 5, 'x + 32', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 64', 'x']], 64],
      ['urn:test:b', 'urn:test:e', 0, [['urn:test:c', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:a', 5, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:c', 2, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 16', 'x'], ['urn:test:b', 'urn:test:c', 0, 'x + 32', 'x'], ['urn:test:e', 'urn:test:b', 10, 'x + 64', 'x']], ERR],
      ['urn:test:e', 'urn:test:b', 0, [['urn:test:b', 'urn:test:e', -3, 'x + 1', 'x'], ['urn:test:d', 'urn:test:c', 4, 'x + 2', 'x'], ['urn:test:c', 'urn:test:b', 3, 'x + 4', 'x'], ['urn:test:a', 'urn:test:c', 0, 'x + 8', 'x'], ['urn:test:c', 'urn:test:d', -1, 'x + 16', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 32', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 64', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:c', 'urn:test:d', -2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:b', 2, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 8', 'x']], 0],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:d', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 2', 'x']], ERR],
      ['urn:test:b', 'urn:test:d', 0, [['urn:test:c', 'urn:test:b', 4, 'x + 1', 'x'], ['urn:test:a', 'urn:test:b', -1, 'x + 2', 'x'], ['urn:test:d', 'urn:test:d', 1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:a', 4, 'x + 8', 'x'], ['urn:test:c', 'urn:test:c', 0, 'x + 16', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 32', 'x'], ['urn:test:d', 'urn:test:a', 9, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:b', 0, [['urn:test:a', 'urn:test:e', -4, 'x + 1', 'x'], ['urn:test:c', 'urn:test:d', 1, 'x + 2', 'x']], 0],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:b', 'urn:test:b', 2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 4, 'x + 2', 'x'], ['urn:test:a', 'urn:test:b', 1, 'x + 4', 'x'], ['urn:test:a', 'urn:test:c', -1, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 16', 'x'], ['urn:test:a', 'urn:test:a', 3, 'x + 32', 'x']], ERR],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:c', 'urn:test:a', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:d', 2, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 4, 'x + 8', 'x'], ['urn:test:a', 'urn:test:b', 0, 'x + 16', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 32', 'x'], ['urn:test:b', 'urn:test:a', 5, 'x + 64', 'x']], ERR],
      ['urn:test:e', 'urn:test:e', 0, [['urn:test:c', 'urn:test:c', 4, 'x + 1', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 2', 'x']], 0],
      ['urn:test:e', 'urn:test:d', 0, [['urn:test:c', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 5, 'x + 2', 'x'], ['urn:test:d', 'urn:test:a', 6, 'x + 4', 'x'], ['urn:test:d', 'urn:test:d', 3, 'x + 8', 'x'], ['urn:test:a', 'urn:test:a', 2, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 5, 'x + 32', 'x']], ERR],
      ['urn:test:b', 'urn:test:c', 0, [['urn:test:d', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:b', 7, 'x + 2', 'x'], ['urn:test:c', 'urn:test:e', -4, 'x + 4', 'x'], ['urn:test:d', 'urn:test:b', 6, 'x + 8', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 16', 'x'], ['urn:test:a', 'urn:test:b', -2, 'x + 32', 'x']], ERR],
      ['urn:test:c', 'urn:test:a', 0, [['urn:test:b', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', 1, 'x + 2', 'x'], ['urn:test:b', 'urn:test:b', 1, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:d', 0, [['urn:test:d', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:a', 'urn:test:a', 1, 'x + 2', 'x']], ERR],
      ['urn:test:a', 'urn:test:d', 0, [['urn:test:d', 'urn:test:c', 2, 'x + 1', 'x'], ['urn:test:c', 'urn:test:c', 2, 'x + 2', 'x'], ['urn:test:d', 'urn:test:e', 2, 'x + 4', 'x'], ['urn:test:e', 'urn:test:a', 10, 'x + 8', 'x'], ['urn:test:d', 'urn:test:a', 10, 'x + 16', 'x'], ['urn:test:d', 'urn:test:c', 6, 'x + 32', 'x'], ['urn:test:c', 'urn:test:c', 3, 'x + 64', 'x']], ERR],
      ['urn:test:b', 'urn:test:a', 0, [['urn:test:d', 'urn:test:a', 7, 'x + 1', 'x'], ['urn:test:b', 'urn:test:c', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 1, 'x + 4', 'x']], ERR],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:c', 'urn:test:e', -2, 'x + 1', 'x'], ['urn:test:d', 'urn:test:e', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:e', 4, 'x + 4', 'x']], 1],
      ['urn:test:c', 'urn:test:e', 0, [['urn:test:c', 'urn:test:d', 2, 'x + 1', 'x'], ['urn:test:e', 'urn:test:d', 3, 'x + 2', 'x'], ['urn:test:a', 'urn:test:d', -4, 'x + 4', 'x'], ['urn:test:b', 'urn:test:a', 2, 'x + 8', 'x']], ERR],
      ['urn:test:d', 'urn:test:c', 0, [['urn:test:c', 'urn:test:a', 6, 'x + 1', 'x'], ['urn:test:b', 'urn:test:d', -1, 'x + 2', 'x'], ['urn:test:e', 'urn:test:b', 9, 'x + 4', 'x']], ERR],
    ];

    it('every edge adds its own power of two to the result, so the sum names the path Go took', () => {
      expect(rows.length).toBeGreaterThan(100);
      for (const [from, to, input, extensions, expected] of rows) {
        const context = `${from} -> ${to} with ${JSON.stringify(extensions)}`;
        if (expected === ERR) {
          expect(() => convert(input, id(from), id(to), extensionsOf(extensions))).withContext(context).toThrowError(ConversionError);
        } else {
          expect(convert(input, id(from), id(to), extensionsOf(extensions))).withContext(context).toEqual(expected);
        }
      }
    });
  });

  describe('conversionPath', () => {
    // [from, ..., to] of every ordered pair of the fixed graph that has a path
    const paths: string[][] = [
      ['exampleHex', 'exampleRgb'],
      ['exampleRgb', 'exampleHex'],
      ['lux', 'wattPerSquareMeter'],
      ['metersPerSecond', 'kmh'],
      ['hex', 'rgb'],
      ['hex', 'hsb'],
      ['ppmCO', 'milliGramPerCubicMeterCO', 'microGramPerCubicMeterCO'],
      ['ppmCO', 'milliGramPerCubicMeterCO'],
      ['milliSeconds', 'seconds'],
      ['milliSeconds', 'minutes'],
      ['microGramPerCubicMeterCO', 'milliGramPerCubicMeterCO', 'ppmCO'],
      ['microGramPerCubicMeterCO', 'milliGramPerCubicMeterCO'],
      ['bar', 'hPa'],
      ['rgb', 'hex'],
      ['rgb', 'hex', 'hsb'],
      ['celsius', 'kelvin'],
      ['percentage', 'oneToTen'],
      ['unixMilliSeconds', 'isoTimestamp'],
      ['unixMilliSeconds', 'isoTimestamp', 'unixSeconds'],
      ['unixMilliSeconds', 'unixNanoSeconds'],
      ['hsb', 'hex'],
      ['hsb', 'hex', 'rgb'],
      ['zwaveContactState', 'boolean', 'onOff'],
      ['zwaveContactState', 'boolean'],
      ['zwaveContactState', 'boolean', 'anyClear'],
      ['zwaveContactState', 'boolean', 'binaryStatusCode'],
      ['isoTimestamp', 'unixMilliSeconds'],
      ['isoTimestamp', 'unixSeconds'],
      ['isoTimestamp', 'unixNanoSeconds'],
      ['kelvin', 'celsius'],
      ['onOff', 'boolean', 'zwaveContactState'],
      ['onOff', 'boolean'],
      ['onOff', 'boolean', 'anyClear'],
      ['onOff', 'boolean', 'binaryStatusCode'],
      ['boolean', 'zwaveContactState'],
      ['boolean', 'onOff'],
      ['boolean', 'anyClear'],
      ['boolean', 'binaryStatusCode'],
      ['unixSeconds', 'unixMilliSeconds'],
      ['unixSeconds', 'isoTimestamp'],
      ['unixSeconds', 'unixMilliSeconds', 'unixNanoSeconds'],
      ['anyClear', 'boolean', 'zwaveContactState'],
      ['anyClear', 'boolean', 'onOff'],
      ['anyClear', 'boolean'],
      ['anyClear', 'boolean', 'binaryStatusCode'],
      ['seconds', 'milliSeconds'],
      ['seconds', 'milliSeconds', 'minutes'],
      ['wattPerSquareMeter', 'lux'],
      ['oneToTen', 'percentage'],
      ['minutes', 'milliSeconds'],
      ['minutes', 'milliSeconds', 'seconds'],
      ['kmh', 'metersPerSecond'],
      ['binaryStatusCode', 'boolean', 'zwaveContactState'],
      ['binaryStatusCode', 'boolean', 'onOff'],
      ['binaryStatusCode', 'boolean'],
      ['binaryStatusCode', 'boolean', 'anyClear'],
      ['unixNanoSeconds', 'isoTimestamp', 'unixMilliSeconds'],
      ['unixNanoSeconds', 'isoTimestamp'],
      ['unixNanoSeconds', 'isoTimestamp', 'unixSeconds'],
      ['milliGramPerCubicMeterCO', 'ppmCO'],
      ['milliGramPerCubicMeterCO', 'microGramPerCubicMeterCO'],
      ['hPa', 'bar'],
    ];

    it('chooses the path of the Go register', () => {
      expect(paths.length).toBeGreaterThan(50);
      for (const path of paths) {
        const [from, to] = [path[0], path[path.length - 1]];
        expect(conversionPath(id(from), id(to))).withContext(`${from} -> ${to}`).toEqual(path.map(id));
      }
    });

    it('has no path for any other ordered pair of the fixed graph', () => {
      const known = new Set(paths.map(p => `${p[0]}>${p[p.length - 1]}`));
      const nodes = [...new Set(builtInCasts.flatMap(e => [e.from, e.to]))];
      const alias = (node: string): string => Object.keys(C).find(k => (C as Record<string, string>)[k] === node) ?? node;
      let checked = 0;
      for (const from of nodes) {
        for (const to of nodes) {
          if (from !== to && !known.has(`${alias(from)}>${alias(to)}`)) {
            expect(() => conversionPath(from, to)).withContext(`${alias(from)} -> ${alias(to)}`).toThrowError(ConversionError);
            checked++;
          }
        }
      }
      expect(checked + paths.length).toBe(nodes.length * (nodes.length - 1));
    });

    it('is empty for the same characteristic', () => {
      expect(conversionPath(C.celsius, C.celsius)).toEqual([]);
    });
  });
});
