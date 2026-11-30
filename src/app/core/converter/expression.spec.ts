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

import { CHARACTERISTICS as C } from './casts';
import {
  ConversionError,
  Expression,
  FUNCTIONS,
  goFormatPlain,
  goFormatValue,
  goInt64,
  goPow,
  goSprint,
  goUint64,
  newMap,
} from './expression';
import { convert } from './converter';

// The formula language of the converter extensions. The tables hold results
// of the Go service: converter.New().CastWithExtension with one extension
// edge whose formula is evaluated by govaluate v3.0.0 and the custom functions
// of the service (Go 1.27, amd64, TZ=UTC). Generator, not part of the
// repository (go run . <reference.json> <paths.json>):
// /tmp/claude-1000/-home-jonah-dev-ses-senergy-web-ui/8d3ba502-e8d7-45a8-8d75-c69be1b66006/scratchpad/converter-reference/main.go
// with the cases in cases.go and the random formulas in fuzz.go (seeds 20260527, 7).

/** The expression is rejected or fails in Go too. */
const ERR = Symbol('error');
/** Go computes a number that is not finite; it has no JSON form. */
const NON_FINITE = Symbol('non-finite');

type Expected = unknown;
/** [formula, parameter x, Go result] */
type FormulaRow = [string, unknown, Expected];

const FROM = 'urn:test:a';
const TO = 'urn:test:b';

function viaConverter(formula: string, x: unknown): unknown {
  return convert(x, FROM, TO, [{ from: FROM, to: TO, distance: 0, formula, placeholder_name: 'x' }]);
}

function evaluate(formula: string, x?: unknown): unknown {
  return Expression.parse(formula).evaluate(new Map<string, unknown>([['x', x]]));
}

function rejects(formula: string, x?: unknown): void {
  expect(() => evaluate(formula, x))
    .withContext(formula)
    .toThrowError(ConversionError);
}

/**
 * A fractional exponent goes through Go's own Exp and Log, which can differ
 * from Math.exp and Math.log in the last digit. This is the one place where
 * the port is compared with a tolerance.
 */
const FRACTIONAL_POWER = /\*\*\s*-?\d+\.\d*[1-9]/;

function checkRows(rows: FormulaRow[]): void {
  for (const [formula, x, expected] of rows) {
    const context = `${formula} with x = ${JSON.stringify(x)}`;
    if (typeof expected === 'number' && FRACTIONAL_POWER.test(formula)) {
      const got = viaConverter(formula, x) as number;
      expect(Math.abs(got - expected)).withContext(context).toBeLessThanOrEqual(1e-13 * Math.abs(expected));
    } else if (expected === ERR) {
      expect(() => viaConverter(formula, x))
        .withContext(context)
        .toThrowError(ConversionError);
    } else if (expected === NON_FINITE) {
      expect(() => viaConverter(formula, x))
        .withContext(context)
        .toThrowError(ConversionError, /finite/);
    } else {
      expect(viaConverter(formula, x)).withContext(context).toEqual(expected);
    }
  }
}

describe('expression', () => {
  describe('number formatting as Go prints it', () => {
    it('Sprint of a float64: shortest digits, exponent form below 1e-4 and from 1e6', () => {
      const table: [number, string][] = [
        [5, '5'],
        [0.5, '0.5'],
        [100000, '100000'],
        [1000000, '1e+06'],
        [123456789, '1.23456789e+08'],
        [1234567, '1.234567e+06'],
        [0.0001, '0.0001'],
        [0.00001, '1e-05'],
        [1.5e300, '1.5e+300'],
        [-3, '-3'],
        [1e21, '1e+21'],
        [0, '0'],
        [-0, '-0'],
        [0.1, '0.1'],
        [-0.5, '-0.5'],
        [NaN, 'NaN'],
        [Infinity, '+Inf'],
        [-Infinity, '-Inf'],
      ];
      for (const [value, text] of table) {
        expect(goFormatValue(value)).withContext(String(value)).toBe(text);
      }
    });

    it('ntoa: no exponent, shortest digits', () => {
      const table: [number, string][] = [
        [3, '3'],
        [3.5, '3.5'],
        [-0.000001, '-0.000001'],
        [1e21, '1000000000000000000000'],
        [1e-7, '0.0000001'],
        [123456789.125, '123456789.125'],
        [1e100, '1' + '0'.repeat(100)],
        [0.1, '0.1'],
        [-0, '-0'],
        [0, '0'],
        [1234567.5, '1234567.5'],
        [0.30000000000000004, '0.30000000000000004'],
      ];
      for (const [value, text] of table) {
        expect(goFormatPlain(value)).withContext(String(value)).toBe(text);
      }
    });

    it('formats values like fmt.Sprint', () => {
      const map = newMap();
      map['b'] = 1;
      map['a'] = 2.5;
      expect(goSprint(map)).toBe('map[a:2.5 b:1]');
      expect(goSprint([1, 'b', true, null])).toBe('[1 b true <nil>]');
      expect(goSprint(null)).toBe('<nil>');
      expect(goSprint(12n)).toBe('12');
    });
  });

  describe('Go integer conversions on amd64', () => {
    it('int64(float64): truncation, the minimum for NaN and out of range', () => {
      expect(goInt64(1.9)).toBe(1n);
      expect(goInt64(-1.9)).toBe(-1n);
      expect(goInt64(NaN)).toBe(-(2n ** 63n));
      expect(goInt64(1e30)).toBe(-(2n ** 63n));
      expect(goInt64(-1e30)).toBe(-(2n ** 63n));
      expect(goInt64(9007199254740992)).toBe(9007199254740992n);
    });

    it('uint64(float64): negative values wrap, from 2^63 the upper half is added', () => {
      expect(goUint64(3)).toBe(3n);
      expect(goUint64(-3)).toBe(2n ** 64n - 3n);
      expect(goUint64(9223372036854775808)).toBe(2n ** 63n);
      expect(goUint64(1e19)).toBe(10000000000000000000n);
      expect(goUint64(1e30)).toBe(2n ** 63n);
      expect(goUint64(NaN)).toBe(2n ** 63n);
    });
  });

  describe('goPow', () => {
    it('computes integer powers by squaring, like math.Pow', () => {
      expect(goPow(1.1, 3)).toBe(1.3310000000000004);
      expect(goPow(3, 40)).toBe(12157665459056929000);
      expect(goPow(2, 10)).toBe(1024);
      expect(goPow(-8, 3)).toBe(-512);
      expect(goPow(2, -1074)).toBe(5e-324);
      expect(goPow(2, -1075)).toBe(0);
      expect(goPow(2, 1024)).toBe(Infinity);
    });

    it('follows the special cases of math.Pow', () => {
      expect(goPow(NaN, 0)).toBe(1);
      expect(goPow(1, NaN)).toBe(1);
      expect(goPow(-1, Infinity)).toBe(1);
      expect(goPow(-1, -Infinity)).toBe(1);
      expect(goPow(0, -1)).toBe(Infinity);
      expect(goPow(-0, -3)).toBe(-Infinity);
      expect(goPow(-0, 3)).toBe(-0);
      expect(goPow(0.5, Infinity)).toBe(0);
      expect(goPow(2, -Infinity)).toBe(0);
      expect(goPow(-Infinity, 3)).toBe(-Infinity);
      expect(goPow(-Infinity, -3)).toBe(-0);
      expect(goPow(-8, 0.5)).toBeNaN();
      expect(goPow(-8, 2.5)).toBeNaN();
      expect(goPow(16, 0.5)).toBe(4);
      expect(goPow(4, -0.5)).toBe(0.5);
    });
  });

  describe('operators', () => {
    it('arithmetic', () => {
      expect(evaluate('x + 1', 2)).toBe(3);
      expect(evaluate('x - 1', 2)).toBe(1);
      expect(evaluate('x * 3', 2)).toBe(6);
      expect(evaluate('x / 4', 2)).toBe(0.5);
      expect(evaluate('x % 3', 7)).toBe(1);
      expect(evaluate('-7 % 3')).toBe(-1);
      expect(evaluate('7 % -3')).toBe(1);
      expect(evaluate('x ** 3', 2)).toBe(8);
      expect(evaluate('2 ** 3 ** 2')).toBe(64);
      expect(evaluate('10 - 3 - 2')).toBe(5);
      expect(evaluate('1 + 2 * 3')).toBe(7);
      expect(evaluate('(1 + 2) * 3')).toBe(9);
      expect(evaluate('-x ** 2', 3)).toBe(9);
      expect(evaluate('2 * -x', 3)).toBe(-6);
      expect(evaluate('x / 0', 5)).toBe(Infinity);
      expect(evaluate('x % 0', 5)).toBeNaN();
    });

    it('numbers are float64', () => {
      expect(evaluate('1 + 2')).toBe(3);
      expect(evaluate('.5 + 1')).toBe(1.5);
      expect(evaluate('5. + 1')).toBe(6);
      expect(evaluate('007 + 1')).toBe(8);
    });

    it('comparisons', () => {
      expect(evaluate('x < 2', 1)).toBe(true);
      expect(evaluate('x <= 1', 1)).toBe(true);
      expect(evaluate('x > 2', 1)).toBe(false);
      expect(evaluate('x >= 1', 1)).toBe(true);
      expect(evaluate('x == 1', 1)).toBe(true);
      expect(evaluate('x != 1', 1)).toBe(false);
      expect(evaluate('"a" < "b"')).toBe(true);
      expect(evaluate('"é" > "z"')).toBe(true);
      expect(evaluate('"abc" >= "abd"')).toBe(false);
      // byte order of UTF-8, not UTF-16 code units
      expect(evaluate('"\u{10000}" > "￿"')).toBe(true);
      rejects('"a" < 1');
    });

    it('logic short-circuits only on a bool', () => {
      expect(evaluate('x && true', true)).toBe(true);
      expect(evaluate('x || false', false)).toBe(false);
      expect(evaluate('!x', true)).toBe(false);
      expect(evaluate('false && x', 5)).toBe(false);
      expect(evaluate('true || x', 5)).toBe(true);
      expect(evaluate('false && 5')).toBe(false);
      rejects('x && true', 5);
      rejects('x || true', 5);
      rejects('!x', 5);
      rejects('true && 5');
    });

    it('ternary and coalesce', () => {
      expect(evaluate('x ? 1 : 2', true)).toBe(1);
      expect(evaluate('x ? 1 : 2', false)).toBe(2);
      expect(evaluate('x ? 1', false)).toBeNull();
      expect(evaluate('x ?? 5')).toBe(5);
      expect(evaluate('x ?? 5', 3)).toBe(3);
      expect(evaluate('true ? 1 : x', 5)).toBe(1);
      expect(evaluate('false ? x : 3', 5)).toBe(3);
      expect(evaluate('x ? false : true', true)).toBe(false);
      rejects('1 ? 2 : 3');
    });

    it('chained ternary groups from the left, as in Go', () => {
      expect(evaluate('false ? 1 : true ? 2 : 3')).toBe(2);
      expect(evaluate('false ? 1 : false ? 2 : 3')).toBe(3);
      rejects('true ? 1 : false ? 2 : 3');
      rejects('x == 0 ? "off" : x == 1 ? "on" : "other"', 0);
      expect(evaluate('x == 0 ? "off" : (x == 1 ? "on" : "other")', 1)).toBe('on');
    });

    it('string concatenation uses Go number formatting', () => {
      expect(evaluate('"a" + x', 1000000)).toBe('a1e+06');
      expect(evaluate('"a" + x', 123456)).toBe('a123456');
      expect(evaluate('"a" + x', 1234567)).toBe('a1.234567e+06');
      expect(evaluate('"a" + x', 0.00001)).toBe('a1e-05');
      expect(evaluate('"a" + x', -0.5)).toBe('a-0.5');
      expect(evaluate('"a" + x', true)).toBe('atrue');
      expect(evaluate('x + "b"', 1)).toBe('1b');
      expect(evaluate('"v=" + x', -0)).toBe('v=-0');
      expect(evaluate('"a" + x', null)).toBe('a<nil>');
      expect(evaluate('"a" + ()')).toBe('a<nil>');
      rejects('1 + true');
    });

    it('equality is deep and kind-sensitive', () => {
      const map = newMap();
      map['a'] = 1;
      expect(evaluate('x == x', map)).toBe(true);
      expect(evaluate('x != x', [1, 2])).toBe(false);
      expect(evaluate('1 == "1"')).toBe(false);
      expect(evaluate('atoi("42") == 42')).toBe(false);
      expect(evaluate('atof("3") == 3')).toBe(true);
      expect(evaluate('strlen(x) == 2', 'ab')).toBe(false);
      expect(evaluate('strlen(x) == strlen(x)', 'ab')).toBe(true);
      expect(evaluate('mapSet(x, "b", 2) == mapSet(x, "b", 2)', map)).toBe(true);
      expect(evaluate('(1, 2) == (1, 2)')).toBe(true);
    });

    it('integer function results do not do arithmetic', () => {
      rejects('strlen(x) + 1', 'ab');
      rejects('atoi("12") + 1');
      rejects('strlen(x) > 1', 'ab');
      rejects('-strlen(x)', 'ab');
      rejects('substr(x, strlen(x) - 2, strlen(x))', 'hello');
      expect(evaluate('strlen(x) ?? 4', 'ab')).toBe(2n);
      expect(evaluate('strlen(x) + "a"', 'ab')).toBe('2a');
    });

    it('bit operators work through int64 and uint64', () => {
      expect(evaluate('x & 6', 3)).toBe(2);
      expect(evaluate('x | 6', 3)).toBe(7);
      expect(evaluate('x ^ 6', 3)).toBe(5);
      expect(evaluate('x << 2', 3)).toBe(12);
      expect(evaluate('x >> 1', 3)).toBe(1);
      expect(evaluate('~x', 1)).toBe(-2);
      expect(evaluate('x << 64', 1)).toBe(0);
      expect(evaluate('x << 63', 1)).toBe(9223372036854775808);
      expect(evaluate('x >> 1', -3)).toBe(9223372036854775808);
      expect(evaluate('x & 1.9', 3)).toBe(1);
      rejects('x & "a"', 3);
      rejects('~x', 'a');
      // & | ^ share one level, below << >>, above comparison
      expect(evaluate('x | 1 & 6', 3)).toBe(2);
      expect(evaluate('x & 1 << 2', 7)).toBe(4);
      expect(evaluate('x & 3 == 3', 3)).toBe(true);
    });

    it('in compares like Go interface values', () => {
      expect(evaluate('x in (1, 2, 3)', 2)).toBe(true);
      expect(evaluate('x IN (1, 2, 3)', 4)).toBe(false);
      expect(evaluate('x in (1, "a")', 'a')).toBe(true);
      expect(evaluate('x in (atoi("1"), 2)', 1)).toBe(false);
      rejects('x in (1)', 1);
      rejects('x in 1', 1);
      const map = newMap();
      // two maps cannot be compared
      rejects('x in (1, x)', map);
      expect(evaluate('x in (1, x)', 1)).toBe(true);
    });

    it('a comma builds an array that a call spreads into its arguments', () => {
      expect(evaluate('1, 2, 3')).toEqual([1, 2, 3]);
      expect(evaluate('(1, 2), 3')).toEqual([1, 2, 3]);
      expect(evaluate('1, (2, 3)')).toEqual([1, [2, 3]]);
      expect(evaluate('1, 2 + 3')).toEqual([1, 5]);
      const map = newMap();
      map['a'] = 1;
      expect(evaluate('mapGet((x, "a"))', map)).toBe(1);
      expect(evaluate('replace((x, "a", "b"))', 'abc')).toBe('bbc');
      rejects('strlen((x, "b"))', 'abc');
      rejects('replace(x, "a", "b", )', 'abc');
    });

    it('a missing operand is nil', () => {
      expect(evaluate('()')).toBeNull();
      expect(evaluate('() ?? 3')).toBe(3);
      expect(evaluate('() == ()')).toBe(true);
      expect(evaluate('(x == )', 1)).toBe(false);
      expect(evaluate('"a" + ()')).toBe('a<nil>');
      expect(evaluate('(false && )')).toBe(false);
      rejects('1 + ()');
      rejects('-()');
      rejects('(true && )');
    });

    it('string literals that match a date layout are float64 Unix seconds', () => {
      expect(evaluate('"2024-05-06"')).toBe(1714953600);
      expect(evaluate('"2024-05-06T07:08:09Z" + 1')).toBe(1714979290);
      expect(evaluate('x < "2024-05-06"', 1)).toBe(true);
      expect(evaluate('"2024-05-06" + "a"')).toBe('1.7149536e+09a');
      // a date has no ternary transition and does not follow a modifier
      rejects('"2024-05-06" ? 1 : 2');
      rejects('1 - "2024-05-06"');
      // but a string that only resembles a date stays a string
      expect(evaluate('"12:30"')).toBe('12:30');
      expect(evaluate('"2014-13-45x"')).toBe('2014-13-45x');
    });

    it('literals, brackets and quoting', () => {
      expect(evaluate('[x] * 2', 4)).toBe(8);
      expect(evaluate('"a\\"b"')).toBe('a"b');
      expect(evaluate("'a\\'b'")).toBe("a'b");
      rejects('"it\'s"');
      expect(evaluate('true')).toBe(true);
      expect(evaluate('false')).toBe(false);
      rejects('é + 1');
    });

    it('reads a parameter by the name of its placeholder, brackets included', () => {
      const expression = Expression.parse('[my value] * 2');
      expect(expression.evaluate(new Map([['my value', 4]]))).toBe(8);
      expect(() => expression.evaluate(new Map())).toThrowError(ConversionError);
    });

    it('syntax errors', () => {
      for (const bad of [
        '',
        ' ',
        'x +',
        '(x',
        'x)',
        'x y',
        'x 1',
        '1 2',
        'x==-1',
        'x*-1',
        'x[0]',
        'foo(x)',
        'x(1)',
        '1e5',
        '1.5.2',
        'strlen()',
        'strlen("a", )',
        'x ,',
        '- -x',
        '--x',
        '!!x',
        '~~x',
        '"unclosed',
        'x === 1',
        'x = 1',
        '? 1',
        'x ?',
        'x ? 1 :',
        'x ?? ?? 1',
        'substr(, 0, 1)',
        'substr',
      ]) {
        rejects(bad, 5);
      }
    });

    it('reports a missing parameter and an unknown null name', () => {
      rejects('y + 1', 1);
      rejects('null', 1);
      rejects('nil', 1);
      rejects('TRUE', 1);
    });
  });

  describe('not supported, rejected instead of evaluated', () => {
    // formula, parameter, what Go returns
    const rows: [string, unknown, unknown][] = [
      ['x =~ \'a\'', 'a', true],
      ['x !~ \'a\'', 'a', false],
      ['substr(x, 0, 1)', 'éa', '�'],
      ['substr(x, 1, 3)', 'éa', '�a'],
      ['atof(x)', '0x1p-2', 0.25],
      ['substr(x, 0, 1) (2)', 'abc', 'a'],
      ['(x) ()', 1, 1],
      ['(x) (2)', 1, 1],
      ['(x) 2', 1, 1],
      ['(x) x', 1, 1],
      ['(x) \'a\'', 1, 1],
      ['(x) true', 1, 1],
      ['((x) 2)', 1, 1],
      ['(x)(2)', 1, 1],
      ['strlen(x) 2', 'abc', 3],
      ['(1) (2) (3)', 1, 1],
      ['mapGet(x, \'a\') (2)', { a: 1 }, 1],
    ];
    for (const [formula, x, goResult] of rows) {
      it(`${formula} (Go: ${JSON.stringify(goResult)})`, () => {
        rejects(formula, x);
      });
    }

    it('a token right after a complete operand', () => {
      rejects('(x) 2', 1);
      rejects('(x)(2)', 1);
      rejects('strlen(x) 2', 'abc');
    });
  });

  describe('custom functions', () => {
    it('substr counts bytes', () => {
      expect(evaluate('substr(x, 1, 3)', 'héllo')).toBe('é');
      expect(evaluate('substr(x, 1.9, 3.2)', 'hello')).toBe('el');
      expect(evaluate('substr(x, 0, 0)', 'hello')).toBe('');
      expect(evaluate('substr(x, 5, 5)', 'hello')).toBe('');
      rejects('substr(x, 0, 2)', 'héllo');
      rejects('substr(x, 2, 1)', 'hello');
      rejects('substr(x, 0, 9)', 'hello');
      rejects('substr(x, -1, 2)', 'hello');
      rejects('substr(x)', 'hello');
      rejects('substr(x, 0, 1)', 5);
      rejects('substr(x, "0", 1)', 'hello');
    });

    it('replace', () => {
      expect(evaluate('replace(x, "l", "L")', 'hello')).toBe('heLLo');
      expect(evaluate('replace(x, "", "-")', 'abc')).toBe('-a-b-c-');
      expect(evaluate('replace(x, "", "-")', '')).toBe('-');
      expect(evaluate('replace(x, "", "-")', 'é😀')).toBe('-é-😀-');
      expect(evaluate('replace(x, "an", "")', 'banana')).toBe('ba');
      rejects('replace(x, "l")', 'hello');
      rejects('replace(x, "l", 1)', 'hello');
    });

    it('trimSuffix and trimPrefix', () => {
      expect(evaluate('trimSuffix(x, "ghz")', '2.4ghz')).toBe('2.4');
      expect(evaluate('trimSuffix(x, "")', 'abc')).toBe('abc');
      expect(evaluate('trimSuffix(x, "zz")', 'abc')).toBe('abc');
      expect(evaluate('trimSuffix(x, "°C")', '21.5°C')).toBe('21.5');
      expect(evaluate('trimPrefix(x, "ab")', 'abc')).toBe('c');
      expect(evaluate('trimPrefix(x, "zz")', 'abc')).toBe('abc');
      expect(evaluate('trimPrefix(x, "")', 'abc')).toBe('abc');
      rejects('trimPrefix(x, 5)', 'abc');
    });

    it('strIndex returns a byte index as an int', () => {
      expect(evaluate('strIndex(x, "l")', 'hello')).toBe(2n);
      expect(evaluate('strIndex(x, "z")', 'hello')).toBe(-1n);
      expect(evaluate('strIndex(x, "")', 'hello')).toBe(0n);
      expect(evaluate('strIndex(x, "c")', 'éc')).toBe(2n);
      expect(evaluate('strIndex(x, "c")', '😀c')).toBe(4n);
    });

    it('strlen counts bytes and returns an int', () => {
      expect(evaluate('strlen(x)', 'héllo')).toBe(6n);
      expect(evaluate('strlen(x)', '')).toBe(0n);
      expect(evaluate('strlen(x)', '😀')).toBe(4n);
      rejects('strlen(x)', 5);
      rejects('strlen(x, 1)', 'a');
      rejects('strlen()', 'a');
    });

    it('toUpperCase and toLowerCase map rune by rune', () => {
      expect(evaluate('toUpperCase(x)', 'äbc')).toBe('ÄBC');
      expect(evaluate('toLowerCase(x)', 'ÄBC')).toBe('äbc');
      // no one-to-one mapping: the rune stays, as in Go
      expect(evaluate('toUpperCase(x)', 'straße')).toBe('STRAßE');
      expect(evaluate('toUpperCase(x)', 'ŉ')).toBe('ŉ');
      expect(evaluate('toUpperCase(x)', 'ǆ')).toBe('Ǆ');
      expect(evaluate('toLowerCase(x)', 'İ')).toBe('i');
      expect(evaluate('toLowerCase(x)', 'ΑΣ')).toBe('ασ');
      expect(evaluate('toLowerCase(x)', 'ẞ')).toBe('ß');
      rejects('toUpperCase(x)', 5);
    });

    it('atoi is ParseInt(base 10, 64 bit) and returns an int', () => {
      expect(evaluate('atoi(x)', '42')).toBe(42n);
      expect(evaluate('atoi(x)', '+42')).toBe(42n);
      expect(evaluate('atoi(x)', '-7')).toBe(-7n);
      expect(evaluate('atoi(x)', '007')).toBe(7n);
      expect(evaluate('atoi(x)', '9223372036854775807')).toBe(9223372036854775807n);
      expect(evaluate('atoi(x)', '-9223372036854775808')).toBe(-9223372036854775808n);
      for (const bad of ['4_2', ' 42', '4 ', '4.2', '', 'x', '9223372036854775808', '0x10', '1_000']) {
        rejects('atoi(x)', bad);
      }
      rejects('atoi(x)', 4);
    });

    it('atof is ParseFloat(64 bit)', () => {
      expect(evaluate('atof(x)', '1e3')).toBe(1000);
      expect(evaluate('atof(x)', '1E3')).toBe(1000);
      expect(evaluate('atof(x)', '1e+3')).toBe(1000);
      expect(evaluate('atof(x)', '.5')).toBe(0.5);
      expect(evaluate('atof(x)', '5.')).toBe(5);
      expect(evaluate('atof(x)', '007')).toBe(7);
      expect(evaluate('atof(x)', '1_000.5')).toBe(1000.5);
      expect(evaluate('atof(x)', '1e-400')).toBe(0);
      expect(evaluate('atof(x)', '4.9e-324')).toBe(5e-324);
      expect(evaluate('atof(x)', 'inf')).toBe(Infinity);
      expect(evaluate('atof(x)', '-Infinity')).toBe(-Infinity);
      expect(evaluate('atof(x)', 'NaN')).toBeNaN();
      expect(evaluate('atof(trimSuffix(x, "ghz"))*1000000000', '2.4ghz')).toBe(2400000000);
      for (const bad of [' 1', '1 ', '1e400', '-1e400', '', 'abc', '1__0', '_1', '1_', '1.2.3', '1e', '.', '-', '1d3', '0b11', '0x10']) {
        rejects('atof(x)', bad);
      }
      rejects('atof(x)', 5);
    });

    it('mapGet', () => {
      const map = newMap();
      map['a'] = 1;
      expect(evaluate('mapGet(x, "a")', map)).toBe(1);
      expect(evaluate('mapGet(x, "a")', { a: null })).toBeNull();
      rejects('mapGet(x, "b")', map);
      rejects('mapGet(x, "a")', 's');
      rejects('mapGet(x, "a")', [1]);
      rejects('mapGet(x, 1)', map);
    });

    it('mapSet and mapDelete return copies', () => {
      const original = { a: 1 };
      expect(evaluate('mapSet(x, "b", 2)', original)).toEqual({ a: 1, b: 2 } as never);
      expect(evaluate('mapDelete(x, "a")', { a: 1, b: 2 })).toEqual({ b: 2 } as never);
      expect(evaluate('mapDelete(x, "zz")', original)).toEqual({ a: 1 } as never);
      expect(original).toEqual({ a: 1 });
      rejects('mapSet(x, 1, 2)', original);
      rejects('mapSet(x, "a", 1)', 's');
    });

    it('a null map argument is an empty map, as with Go\'s ensureMap', () => {
      expect(evaluate('mapSet(mapGet(x, "n"), "k", 1)', { n: null })).toEqual({ k: 1 } as never);
    });

    it('map keys that Object.prototype knows are plain keys', () => {
      const result = evaluate('mapSet(x, "__proto__", 1)', {}) as Record<string, unknown>;
      expect(Object.keys(result)).toEqual(['__proto__']);
      expect(Object.getPrototypeOf(result)).toBeNull();
      rejects('mapGet(x, "toString")', {});
    });

    it('ntoa takes numbers and ints', () => {
      expect(evaluate('ntoa(x)', 42.13)).toBe('42.13');
      expect(evaluate('ntoa(x)', 42)).toBe('42');
      expect(evaluate('ntoa(strlen(x))', 'abc')).toBe('3');
      expect(evaluate('ntoa(atoi("12"))')).toBe('12');
      rejects('ntoa(x)', 's');
      rejects('ntoa(x)', true);
      rejects('ntoa()', 1);
    });

    it('exposes the functions of the service', () => {
      expect(Object.keys(FUNCTIONS).sort()).toEqual([
        'atof',
        'atoi',
        'mapDelete',
        'mapGet',
        'mapSet',
        'ntoa',
        'replace',
        'strIndex',
        'strlen',
        'substr',
        'toLowerCase',
        'toUpperCase',
        'trimPrefix',
        'trimSuffix',
      ]);
    });

    it('the platform formulas', () => {
      expect(evaluate('x * 1.609344', 5)).toBe(8.04672);
      expect(evaluate('(x/254)*100', 127)).toBe(50);
      expect(evaluate('x == "1" || x == "on"', 'on')).toBe(true);
      expect(evaluate('x == "1" || x == "on"', 'off')).toBe(false);
      const level = 'x == 0 ? "off" : (x < 16.7 ? "min" : "low")';
      expect(evaluate(level, 0)).toBe('off');
      expect(evaluate(level, 10)).toBe('min');
      expect(evaluate(level, 20)).toBe('low');
    });
  });

  describe('Go reference: formulas', () => {
    const rows: FormulaRow[] = [
      ['x * 1.8 + 32', 0, 32],
      ['x * 1.8 + 32', 21.5, 70.7],
      ['x * 1.8 + 32', -40, -40],
      ['x * 1.8 + 32', 'a', ERR],
      ['x * 1.8 + 32', true, ERR],
      ['(x - 32) / 1.8', 212, 100],
      ['x ** 2', 3, 9],
      ['x ** 2', -2, 4],
      ['x ** 2', 0.5, 0.25],
      ['x ** 2', 10, 100],
      ['x ** 0.5', 2, 1.4142135623730951],
      ['x ** 0.5', 16, 4],
      ['x ** 0.5', -4, NON_FINITE],
      ['2 ** 3 ** 2', 0, 64],
      ['x ** -1', 4, 0.25],
      ['x ** (-1)', 4, 0.25],
      ['-x ** 2', 3, 9],
      ['x % 3', 10, 1],
      ['x % 3', -10, -1],
      ['x % 3', 5.5, 2.5],
      ['x % 3', 3, 0],
      ['x % 3', 0, 0],
      ['x % 0', 5, NON_FINITE],
      ['-x', 4, -4],
      ['-x', -0, 0],
      ['-x', 0, -0],
      ['- -x', 4, ERR],
      ['--x', 4, ERR],
      ['-(-x)', 4, 4],
      ['!x', true, false],
      ['!x', false, true],
      ['!x', 1, ERR],
      ['!!x', true, ERR],
      ['x - -1', 4, 5],
      ['x*-1', 4, ERR],
      ['x * -1', 4, -4],
      ['x==-1', 4, ERR],
      ['x == -1', -1, true],
      ['1/0', 1, NON_FINITE],
      ['x / 0', 5, NON_FINITE],
      ['x / 0', 0, NON_FINITE],
      ['0/0', 1, NON_FINITE],
      ['-1/0', 1, NON_FINITE],
      ['2 ** 10000', 1, NON_FINITE],
      ['2 ** 1000', 1, 1.0715086071862673e+301],
      ['1e3', 1, ERR],
      ['.5 + x', 1, 1.5],
      ['5. + x', 1, 6],
      ['1.2.3', 1, ERR],
      ['0.1 + 0.2', 1, 0.30000000000000004],
      ['x + 0.1 + 0.2', 0, 0.30000000000000004],
      ['007 + x', 1, 8],
      ['x * 3 - 2 / 4 + 7 % 4', 1.5, 7],
      ['1 + 2 * 3 ** 2 - 4 / 2', 1, 17],
      ['x + 1', '5', '51'],
      ['x + 1', 5, 6],
      ['x + 1', true, ERR],
      ['x + 1', null, null],
      ['1 + x', '5', '15'],
      ['x + x', 'ab', 'abab'],
      ['x + x', 2, 4],
      ['x - 1', '5', ERR],
      ['x * 1', '5', ERR],
      ['x * 1', true, ERR],
      ['x / 2', '5', ERR],
      ['x ** 2', '5', ERR],
      ['x > 5', 6, true],
      ['x > 5', 5, false],
      ['x > 5', 4, false],
      ['x > 5', 'a', ERR],
      ['x > 5', true, ERR],
      ['x >= 5', 5, true],
      ['x >= 5', 4.999, false],
      ['x < 5', 4, true],
      ['x <= 5', 5, true],
      ['x == 5', 5, true],
      ['x == 5', 6, false],
      ['x == 5', '5', false],
      ['x == 5', true, false],
      ['x == 5', null, null],
      ['x != 5', 5, false],
      ['x != 5', 6, true],
      ['x != 5', '5', true],
      ['x == \'on\'', 'on', true],
      ['x == \'on\'', 'ON', false],
      ['x == \'on\'', 'off', false],
      ['x == \'on\'', 5, false],
      ['x != \'on\'', 'on', false],
      ['x != \'on\'', 'ON', true],
      ['x > \'a\'', 'b', true],
      ['x > \'a\'', 'a', false],
      ['x > \'a\'', 'A', false],
      ['x > \'a\'', 5, ERR],
      ['x < \'b\'', 'a', true],
      ['x < \'b\'', 'ä', false],
      ['x >= \'b\'', 'b', true],
      ['x == true', true, true],
      ['x == true', false, false],
      ['x == true', 1, false],
      ['x == null', null, null],
      ['x == y', 1, ERR],
      ['x == x', { a: 1 }, true],
      ['x == x', [1, 2], true],
      ['x == x', 1, true],
      ['x != x', { a: 1 }, false],
      ['x >= 5 && x < 10', 5, true],
      ['x >= 5 && x < 10', 10, false],
      ['x >= 5 && x < 10', 7, true],
      ['x >= 5 && x < 10', 'a', ERR],
      ['x < 0 || x > 100', -1, true],
      ['x < 0 || x > 100', 50, false],
      ['x < 0 || x > 100', 101, true],
      ['true && x', true, true],
      ['true && x', false, false],
      ['true && x', 1, ERR],
      ['false && x', 1, false],
      ['false && x', true, false],
      ['false && 5', 1, false],
      ['true || x', 1, true],
      ['true || 5', 1, true],
      ['false || x', true, true],
      ['false || x', 1, ERR],
      ['x && true', 1, ERR],
      ['x && true', true, true],
      ['1 && true', 1, ERR],
      ['x || x', true, true],
      ['x || x', false, false],
      ['x || x', 0, ERR],
      ['x > 1 && x < 5 || x > 10', 3, true],
      ['x > 1 && x < 5 || x > 10', 20, true],
      ['x > 1 && x < 5 || x > 10', 7, false],
      ['x > 1 || x < 5 && x > 10', 0, false],
      ['x > 1 || x < 5 && x > 10', 3, true],
      ['!(x > 5)', 6, false],
      ['!(x > 5)', 4, true],
      ['!(x > 5) && !(x < 0)', 3, true],
      ['x > 5 ? 1 : 0', 6, 1],
      ['x > 5 ? 1 : 0', 5, 0],
      ['x > 5 ? 1 : 0', 's', ERR],
      ['x > 5 ? \'hot\' : \'cold\'', 6, 'hot'],
      ['x > 5 ? \'hot\' : \'cold\'', 5, 'cold'],
      ['x > 0 ? x : 0', -5, 0],
      ['x > 0 ? x : 0', 5, 5],
      ['x > 5 ? 1 : x < 0 ? 2 : 3', 6, ERR],
      ['x > 5 ? 1 : x < 0 ? 2 : 3', -1, 2],
      ['x > 5 ? 1 : x < 0 ? 2 : 3', 3, 3],
      ['(x > 5 ? 1 : (x < 0 ? 2 : 3))', 6, 1],
      ['(x > 5 ? 1 : (x < 0 ? 2 : 3))', -1, 2],
      ['(x > 5 ? 1 : (x < 0 ? 2 : 3))', 3, 3],
      ['x > 5 ? (x > 10 ? \'big\' : \'mid\') : \'small\'', 11, 'big'],
      ['x > 5 ? (x > 10 ? \'big\' : \'mid\') : \'small\'', 6, 'mid'],
      ['x > 5 ? (x > 10 ? \'big\' : \'mid\') : \'small\'', 1, 'small'],
      ['x > 5 ? 1', 6, 1],
      ['x > 5 ? 1', 1, null],
      ['x > 5 : 1', 6, true],
      ['x ? 1 : 2', 1, ERR],
      ['x ? 1 : 2', true, 1],
      ['x ?? 5', 1, 1],
      ['x ?? 5', null, null],
      ['x ?? 5', 'a', 'a'],
      ['(x > 5 ? 1) ?? 7', 6, 1],
      ['(x > 5 ? 1) ?? 7', 1, 7],
      ['x > 5 ? null : 1', 6, ERR],
      ['x > 5 ? null : 1', 1, 1],
      ['x > 5 ? 1 : null', 6, 1],
      ['x > 5 ? 1 : null', 1, ERR],
      ['1 ? 2 : 3', 1, ERR],
      ['true ? \'a\' : \'b\'', 1, 'a'],
      ['x >= 0 ? x : -x', -3, 3],
      ['x >= 0 ? x : -x', 3, 3],
      ['x >= 0 ? x : -x', 0, 0],
      ['x > 0 ? \'positive\' : x < 0 ? \'negative\' : \'zero\'', 1, ERR],
      ['\'a\' + \'b\'', 1, 'ab'],
      ['x + \' units\'', 5, '5 units'],
      ['x + \' units\'', 0.5, '0.5 units'],
      ['x + \' units\'', 1000000, '1e+06 units'],
      ['x + \' units\'', 100000, '100000 units'],
      ['x + \' units\'', 0.00001, '1e-05 units'],
      ['x + \' units\'', 0.0001, '0.0001 units'],
      ['x + \' units\'', 123456789, '1.23456789e+08 units'],
      ['x + \' units\'', 1.5e+300, '1.5e+300 units'],
      ['x + \' units\'', -3, '-3 units'],
      ['x + \' units\'', 1e+21, '1e+21 units'],
      ['x + \' units\'', 's', 's units'],
      ['x + \' units\'', true, 'true units'],
      ['x + \' units\'', -0, '-0 units'],
      ['\'v=\' + x', 5, 'v=5'],
      ['\'v=\' + x', true, 'v=true'],
      ['\'v=\' + x', null, null],
      ['\'v=\' + x', { b: 2, a: 1 }, 'v=map[a:1 b:2]'],
      ['\'v=\' + x', [1, 'x', true], 'v=[1 x true]'],
      ['\'v=\' + x', { n: { z: 1.5 } }, 'v=map[n:map[z:1.5]]'],
      ['x + 1 + \' a\'', '5', '51 a'],
      ['x + 1 + \' a\'', 5, '6 a'],
      ['\'a\' + 1 + 2', 1, 'a12'],
      ['1 + 2 + \'a\'', 1, '3a'],
      ['\'a\' - \'b\'', 1, ERR],
      ['\'a\' * 2', 1, ERR],
      ['x + \'it\' + "s"', 'q', 'qits'],
      ['\'it\'s\'', 1, ERR],
      ['"it\'s"', 1, ERR],
      ['\'it\\\'s\'', 1, 'it\'s'],
      ['\'a\\\\b\'', 1, 'a\\b'],
      ['\'unclosed', 1, ERR],
      ['x + \'\'', 5, '5'],
      ['\'\'', 1, ''],
      ['\'  spaced  \'', 1, '  spaced  '],
      ['\'tab\there\'', 1, 'tab\there'],
      ['x(1)', 1, ERR],
      ['foo(1)', 1, ERR],
      ['x y', 1, ERR],
      ['x 1', 1, ERR],
      ['1 x', 1, ERR],
      ['(x', 1, ERR],
      ['x)', 1, ERR],
      ['()', 1, null],
      ['(x)', 1, 1],
      ['((x))', 1, 1],
      ['x +', 1, ERR],
      ['+ x', 1, ERR],
      ['* x', 1, ERR],
      ['x ,', 1, ERR],
      ['x, 1', 1, [1, 1]],
      ['(x, 1)', 1, [1, 1]],
      ['x === 1', 1, ERR],
      ['x = 1', 1, ERR],
      ['x & 1', 1, 1],
      ['x | 1', 1, 1],
      ['x ^ 1', 1, 0],
      ['x << 1', 1, 2],
      ['x >> 1', 1, 0],
      ['~x', 1, -2],
      ['x in (1, 2)', 1, true],
      ['x IN (1, 2)', 1, true],
      ['true', 1, true],
      ['false', 1, false],
      ['TRUE', 1, ERR],
      ['True', 1, ERR],
      ['1', 'a', 1],
      ['x', 1, 1],
      ['x', 'a', 'a'],
      ['x', true, true],
      ['x', null, null],
      ['x', { a: [1, { b: null }] }, { a: [1, { b: null }] }],
      ['x', [1, 2], [1, 2]],
      ['x != null', 1, ERR],
      ['x != null', null, null],
      ['null', 1, ERR],
      ['nil', 1, ERR],
      ['\'2024-05-06\'', 1, 1714953600],
      ['\'2024-05-06T07:08:09Z\'', 1, 1714979289],
      ['x == \'2024-05-06\'', '2024-05-06', false],
      ['\'2024-05-06 07:08\'', 1, 1714979280],
      ['\'Mon Jan 2 15:04:05 2006\'', 1, 1136214245],
      ['x < \'2024-05-06\'', 1, true],
      ['\'12:00PM\'', 1, -62167176000],
      ['\'2024-13-45\'', 1, '2024-13-45'],
      ['\'20240506\'', 1, '20240506'],
      ['\'2024-05-06T07:08:09+0200\'', 1, 1714972089],
      ['x + \'2024-05-06\'', 1, ERR],
      ['[a b] + 1', 1, ERR],
      ['[x] + 1', 1, 2],
      ['[x', 1, ERR],
      ['[ x ] + 1', 1, ERR],
      ['é + 1', 1, ERR],
      ['x\u00a0+ 1', 1, 2],
      ['x\n+\t1', 1, 2],
      ['x\\ y + 1', 1, ERR],
      ['x\\+1', 1, ERR],
      ['1 +\\ 1', 1, ERR],
      ['  x  ', 1, 1],
      ['substr(x, 0, 3)', 'abcdef', 'abc'],
      ['substr(x, 0, 3)', 'ab', ERR],
      ['substr(x, 0, 3)', 'é', ERR],
      ['substr(x, 0, 3)', 1, ERR],
      ['substr(x, 2, 10)', 'abcdef', ERR],
      ['substr(x, 3, 2)', 'abcdef', ERR],
      ['substr(x, -1, 2)', 'abcdef', ERR],
      ['substr(x, 1.9, 3.9)', 'abcdef', 'bc'],
      ['substr(x, 0, 0)', 'abcdef', ''],
      ['substr(x, 6, 6)', 'abcdef', ''],
      ['substr(x, 0, 2)', 'éa', 'é'],
      ['substr(x, 0)', 'abc', ERR],
      ['substr(x, 0, 1, 2)', 'abc', ERR],
      ['substr(x, \'0\', 1)', 'abc', ERR],
      ['substr(strlen(x), 0, 1)', 'abc', ERR],
      ['substr(x, strlen(x) - 1, 2)', 'abc', ERR],
      ['substr(x, 1, strlen(x))', 'abc', 'bc'],
      ['substr(x, atoi(\'1\'), 3)', 'abc', 'bc'],
      ['substr(x, 1e30, 3)', 'abc', ERR],
      ['replace(x, \'a\', \'b\')', 'banana', 'bbnbnb'],
      ['replace(x, \'a\', \'b\')', 'xyz', 'xyz'],
      ['replace(x, \'a\', \'b\')', 5, ERR],
      ['replace(x, \'\', \'-\')', 'ab', '-a-b-'],
      ['replace(x, \'\', \'-\')', 'é😀', '-é-😀-'],
      ['replace(x, \'\', \'-\')', '', '-'],
      ['replace(x, \'an\', \'\')', 'banana', 'ba'],
      ['replace(x, \'a\', 1)', 'banana', ERR],
      ['replace(x)', 'banana', ERR],
      ['trimSuffix(x, \'°C\')', '21.5°C', '21.5'],
      ['trimSuffix(x, \'°C\')', '21.5', '21.5'],
      ['trimSuffix(x, \'°C\')', '°C', ''],
      ['trimSuffix(x, \'\')', '21.5', '21.5'],
      ['trimPrefix(x, \'#\')', '#21', '21'],
      ['trimPrefix(x, \'#\')', '21', '21'],
      ['trimPrefix(x, \'\')', '21', '21'],
      ['trimPrefix(x, 5)', '21', ERR],
      ['strIndex(x, \'c\')', 'abc', 2],
      ['strIndex(x, \'c\')', 'xyz', -1],
      ['strIndex(x, \'c\')', 'éc', 2],
      ['strIndex(x, \'c\')', '😀c', 4],
      ['strIndex(x, \'\')', 'abc', 0],
      ['strIndex(x, \'c\') + 1', 'abc', ERR],
      ['strIndex(x, \'c\') == 2', 'abc', false],
      ['strIndex(x, \'c\') >= 0', 'abc', ERR],
      ['strIndex(x, \'c\') < 0', 'abc', ERR],
      ['strlen(x)', 'abc', 3],
      ['strlen(x)', 'héllo', 6],
      ['strlen(x)', '', 0],
      ['strlen(x)', '😀', 4],
      ['strlen(x)', 5, ERR],
      ['strlen(x) + 1', 'abc', ERR],
      ['strlen(x) * 2', 'abc', ERR],
      ['strlen(x) - 1', 'abc', ERR],
      ['strlen(x) == 3', 'abc', false],
      ['strlen(x) == strlen(x)', 'abc', true],
      ['strlen(x) > 2', 'abc', ERR],
      ['strlen(x) > 2.5', 'abc', ERR],
      ['strlen(x) != 3', 'abc', true],
      ['strlen(x) > 2 ? 1 : 0', 'abc', ERR],
      ['-strlen(x)', 'abc', ERR],
      ['strlen(x) + \'a\'', 'abc', '3a'],
      ['\'a\' + strlen(x)', 'abc', 'a3'],
      ['ntoa(strlen(x))', 'abc', '3'],
      ['atof(ntoa(strlen(x))) + 1', 'abc', 4],
      ['strlen(x) ?? 4', 'abc', 3],
      ['strlen(x, 1)', 'abc', ERR],
      ['strlen()', 'abc', ERR],
      ['strlen(x) ** 2', 'abc', ERR],
      ['strlen(x) % 2', 'abc', ERR],
      ['toUpperCase(x)', 'abcäß', 'ABCÄß'],
      ['toUpperCase(x)', 'İi', 'İI'],
      ['toUpperCase(x)', 'ǆ', 'Ǆ'],
      ['toUpperCase(x)', 'ŉ', 'ŉ'],
      ['toUpperCase(x)', '', ''],
      ['toUpperCase(x)', 5, ERR],
      ['toLowerCase(x)', 'ABCÄẞ', 'abcäß'],
      ['toLowerCase(x)', 'İ', 'i'],
      ['toLowerCase(x)', 'Σ', 'σ'],
      ['toLowerCase(x)', 'ΑΣ', 'ασ'],
      ['toLowerCase(x)', 'ǅ', 'ǆ'],
      ['toLowerCase(x)', 'ǈ', 'ǉ'],
      ['toUpperCase(x) == \'ON\'', 'on', true],
      ['atoi(x)', '42', 42],
      ['atoi(x)', '-7', -7],
      ['atoi(x)', '+7', 7],
      ['atoi(x)', '007', 7],
      ['atoi(x)', '0x10', ERR],
      ['atoi(x)', '1_000', ERR],
      ['atoi(x)', '4.2', ERR],
      ['atoi(x)', '', ERR],
      ['atoi(x)', ' 4', ERR],
      ['atoi(x)', '4 ', ERR],
      ['atoi(x)', '9223372036854775807', 9223372036854776000],
      ['atoi(x)', '9223372036854775808', ERR],
      ['atoi(x)', '-9223372036854775808', -9223372036854776000],
      ['atoi(x)', 'abc', ERR],
      ['atoi(x)', 5, ERR],
      ['atoi(x) + 1', '42', ERR],
      ['atoi(x) == 42', '42', false],
      ['atoi(x) == atoi(x)', '42', true],
      ['atoi(x) > 1', '42', ERR],
      ['atoi(x) * 1.0', '42', ERR],
      ['atof(x)', '3.5', 3.5],
      ['atof(x)', '-3.5', -3.5],
      ['atof(x)', '+3.5', 3.5],
      ['atof(x)', '.5', 0.5],
      ['atof(x)', '5.', 5],
      ['atof(x)', '1e3', 1000],
      ['atof(x)', '1E3', 1000],
      ['atof(x)', '1e+3', 1000],
      ['atof(x)', '1e-3', 0.001],
      ['atof(x)', '1_000.5', 1000.5],
      ['atof(x)', '1__0', ERR],
      ['atof(x)', '_1', ERR],
      ['atof(x)', '1_', ERR],
      ['atof(x)', '0x10', ERR],
      ['atof(x)', 'inf', NON_FINITE],
      ['atof(x)', 'Inf', NON_FINITE],
      ['atof(x)', '-inf', NON_FINITE],
      ['atof(x)', '+Inf', NON_FINITE],
      ['atof(x)', 'infinity', NON_FINITE],
      ['atof(x)', 'Infinity', NON_FINITE],
      ['atof(x)', 'nan', NON_FINITE],
      ['atof(x)', 'NaN', NON_FINITE],
      ['atof(x)', 'nAn', NON_FINITE],
      ['atof(x)', '', ERR],
      ['atof(x)', ' 1', ERR],
      ['atof(x)', '1 ', ERR],
      ['atof(x)', '1e400', ERR],
      ['atof(x)', '-1e400', ERR],
      ['atof(x)', '1e-400', 0],
      ['atof(x)', 'abc', ERR],
      ['atof(x)', '1.2.3', ERR],
      ['atof(x)', '1e', ERR],
      ['atof(x)', '.', ERR],
      ['atof(x)', '-', ERR],
      ['atof(x)', '1d3', ERR],
      ['atof(x)', '0b11', ERR],
      ['atof(x)', '007', 7],
      ['atof(x)', '1.7976931348623157e308', 1.7976931348623157e+308],
      ['atof(x)', '4.9e-324', 5e-324],
      ['atof(x)', '123456789012345678901234567890', 1.2345678901234568e+29],
      ['atof(x)', 5, ERR],
      ['atof(x) + 1', '3.5', 4.5],
      ['atof(x) / 100', '50', 0.5],
      ['atof(replace(x, \'%\', \'\')) / 100', '55%', 0.55],
      ['atof(replace(x, \'%\', \'\')) / 100', 'abc', ERR],
      ['atof(trimSuffix(x, \' W\'))', '123.4 W', 123.4],
      ['atof(x) == 3.5', '3.5', true],
      ['ntoa(x)', 3, '3'],
      ['ntoa(x)', 3.5, '3.5'],
      ['ntoa(x)', -0.000001, '-0.000001'],
      ['ntoa(x)', 1e+21, '1000000000000000000000'],
      ['ntoa(x)', 1e-7, '0.0000001'],
      ['ntoa(x)', 123456789.125, '123456789.125'],
      ['ntoa(x)', 1e+100, '10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000'],
      ['ntoa(x)', 0.1, '0.1'],
      ['ntoa(x)', -0, '-0'],
      ['ntoa(x)', 0, '0'],
      ['ntoa(x)', 'a', ERR],
      ['ntoa(x)', true, ERR],
      ['ntoa(1)', 0, '1'],
      ['ntoa(atoi(\'12\'))', 0, '12'],
      ['ntoa(x) + \'!\'', 3, '3!'],
      ['ntoa()', 3, ERR],
      ['ntoa(1, 2)', 3, ERR],
      ['mapGet(x, \'a\')', { a: 1, b: 's' }, 1],
      ['mapGet(x, \'a\')', { a: { n: 2 } }, { n: 2 }],
      ['mapGet(x, \'a\')', { a: null }, null],
      ['mapGet(x, \'a\')', { b: 1 }, ERR],
      ['mapGet(x, \'a\')', {}, ERR],
      ['mapGet(x, \'a\')', 'x', ERR],
      ['mapGet(x, \'a\')', 5, ERR],
      ['mapGet(x, \'a\')', null, null],
      ['mapGet(x, \'a\')', [1], ERR],
      ['mapGet(x, \'a\') + 1', { a: 1 }, 2],
      ['mapGet(x, \'a\') + 1', { a: 's' }, 's1'],
      ['mapGet(x, \'a\') * 2', { a: 3 }, 6],
      ['mapGet(mapGet(x, \'a\'), \'n\')', { a: { n: 2 } }, 2],
      ['mapGet(x, 1)', { a: 1 }, ERR],
      ['mapSet(x, \'c\', 5)', { a: 1 }, { a: 1, c: 5 }],
      ['mapSet(x, \'c\', 5)', {}, { c: 5 }],
      ['mapSet(x, \'c\', 5)', { c: 1 }, { c: 5 }],
      ['mapSet(x, \'c\', 5)', 'x', ERR],
      ['mapSet(x, \'c\', 5)', null, null],
      ['mapSet(x, \'c\', \'str\')', { a: 1 }, { a: 1, c: 'str' }],
      ['mapSet(x, \'c\', x)', { a: 1 }, { a: 1, c: { a: 1 } }],
      ['mapSet(x, \'c\', mapGet(x, \'a\') + 1)', { a: 1 }, { a: 1, c: 2 }],
      ['mapSet(x, \'c\', strlen(\'ab\'))', { a: 1 }, { a: 1, c: 2 }],
      ['mapSet(x, \'c\', atoi(\'7\'))', { a: 1 }, { a: 1, c: 7 }],
      ['mapSet(x, 1, 2)', { a: 1 }, ERR],
      ['mapDelete(x, \'a\')', { a: 1, b: 2 }, { b: 2 }],
      ['mapDelete(x, \'a\')', { b: 2 }, { b: 2 }],
      ['mapDelete(x, \'a\')', {}, {}],
      ['mapDelete(x, \'a\')', 'x', ERR],
      ['mapGet(mapSet(x, \'k\', 2), \'k\')', { a: 1 }, 2],
      ['mapGet(mapDelete(x, \'a\'), \'a\')', { a: 1 }, ERR],
      ['mapSet(mapSet(x, \'a\', 1), \'b\', 2)', {}, { a: 1, b: 2 }],
      ['mapSet(x, \'a\', 1/0)', {}, NON_FINITE],
      ['mapSet(x, \'a\', true)', {}, { a: true }],
      ['mapSet(x, \'a\', null)', {}, ERR],
      ['mapSet(x, \'a\', x ?? 3)', {}, { a: {} }],
      ['mapGet(x, \'a\') ? \'y\' : \'n\'', { a: true }, 'y'],
      ['mapGet(x, \'a\') ? \'y\' : \'n\'', { a: false }, 'n'],
      ['mapGet(x, \'r\') / 255', { r: 51 }, 0.2],
      ['mapGet(x, \'h\') + mapGet(x, \'s\')', { h: 1, s: 2 }, 3],
      ['substr(x, 0, 1) + substr(x, 1, 3)', 'abc', 'abc'],
      ['toUpperCase(substr(x, 0, 1)) + substr(x, 1, strlen(x))', 'hello', 'Hello'],
      ['replace(replace(x, \',\', \'.\'), \' \', \'\')', '1 234,5', '1234.5'],
      ['atof(replace(x, \',\', \'.\'))', '1234,5', 1234.5],
      ['x > 5 ? replace(x, \'a\', \'b\') : x', 'aaa', ERR],
      ['nofunc(x)', 1, ERR],
      ['Substr(x, 0, 1)', 'abc', ERR],
      ['substr (x, 0, 1)', 'abc', 'a'],
      ['substr(x,0,1)', 'abc', 'a'],
      ['substr(, 0, 1)', 'abc', ERR],
      ['substr(x, 0, 1,)', 'abc', ERR],
      ['substr', 'abc', ERR],
      ['x + substr', 'abc', ERR],
      ['strlen(strlen(x))', 'abc', ERR],
      ['strlen(x) ? 1 : 2', 'abc', ERR],
      ['(strlen(x))', 'abc', 3],
      ['(strlen(x)) + 1', 'abc', ERR],
      ['((strlen(x)) == 3)', 'abc', false],
      ['-(strlen(x))', 'abc', ERR],
      ['(atoi(x)) * 2', '2', ERR],
      ['atoi(x) ?? atoi(\'1\')', '2', 2],
      ['x * 3.6', 10, 36],
      ['x / 3.6', 36, 10],
      ['x / 100 * 255', 50, 127.5],
      ['x > 0 ? \'on\' : \'off\'', 1, 'on'],
      ['x > 0 ? \'on\' : \'off\'', 0, 'off'],
      ['x > 0 ? \'on\' : \'off\'', -1, 'off'],
      ['x == \'on\' ? true : false', 'on', true],
      ['x == \'on\' ? true : false', 'off', false],
      ['x >= 10 ? 10 : x', 3, 3],
      ['x >= 10 ? 10 : x', 12, 10],
      ['x < 0 ? 0 : x > 100 ? 100 : x', 50, 50],
      ['(x < 0 ? 0 : (x > 100 ? 100 : x))', -5, 0],
      ['(x < 0 ? 0 : (x > 100 ? 100 : x))', 50, 50],
      ['(x < 0 ? 0 : (x > 100 ? 100 : x))', 150, 100],
      ['x ? 1 : 0', true, 1],
      ['(x == true ? 100 : 0)', true, 100],
      ['(x == true ? 100 : 0)', false, 0],
      ['x == 1 ? \'open\' : \'closed\'', 1, 'open'],
      ['x == 1 ? \'open\' : \'closed\'', 0, 'closed'],
      ['(x - 273.15) * 9 / 5 + 32', 300, 80.33000000000004],
      ['x * 0.001', 1234, 1.234],
      ['x / 1000 * 60', 1, 0.06],
      ['x * 100 / 255', 128, 50.19607843137255],
      ['100 * x', 0.5, 50],
      ['x * 1e-3', 5, ERR],
      ['x*1.8+32', 10, 50],
      ['(x+1)*(x-1)', 5, 24],
      ['x*x*x', 1.1, 1.3310000000000004],
      ['1 - x', 0.3, 0.7],
      ['0.1 * 3', 1, 0.30000000000000004],
      ['x * 0.1', 3, 0.30000000000000004],
      ['x / 3', 1, 0.3333333333333333],
      ['x / 7', 10, 1.4285714285714286],
      ['x ** 3', 1.1, 1.3310000000000004],
      ['x ** 2.5', 2, 5.65685424949238],
      ['x ** 0', 0, 1],
      ['x ** x', 2, 4],
      ['(-8) ** (1/3)', 1, NON_FINITE],
      ['\'2024-05-06\'', 1, 1714953600],
      ['\'2024-05-06 07:08\'', 1, 1714979280],
      ['\'2024-05-06 07:08:09\'', 1, 1714979289],
      ['\'2024-05-06 07:08:09+02:00\'', 1, 1714972089],
      ['\'2024-05-06 07:08:09.123\'', 1, 1714979289],
      ['\'2024-05-06 07:08:09,5\'', 1, 1714979289],
      ['\'2024-05-06T07Z\'', 1, 1714978800],
      ['\'2024-05-06T07+0200\'', 1, 1714971600],
      ['\'2024-05-06T07:08Z\'', 1, 1714979280],
      ['\'2024-05-06T07:08+0200\'', 1, 1714972080],
      ['\'2024-05-06T07:08:09Z\'', 1, 1714979289],
      ['\'2024-05-06T07:08:09+0200\'', 1, 1714972089],
      ['\'2024-05-06T07:08:09-0530\'', 1, 1714999089],
      ['\'2024-05-06T07:08:09.123456789Z\'', 1, 1714979289],
      ['\'2024-05-06T07:08:09.5+0200\'', 1, 1714972089],
      ['\'2024-05-06T07:08:09+02:00\'', 1, 1714972089],
      ['\'2024-05-06T07:08:09.5+02:00\'', 1, 1714972089],
      ['\'2024-05-06T07:08:09.1234567891234+02:00\'', 1, 1714972089],
      ['\'2024-05-06T07:08:09.Z\'', 1, '2024-05-06T07:08:09.Z'],
      ['\'Mon Jan  2 15:04:05 2006\'', 1, 1136214245],
      ['\'Mon Jan 2 15:04:05 2006\'', 1, 1136214245],
      ['\'mon jan 2 15:04:05 2006\'', 1, 1136214245],
      ['\'Tue Jan 2 15:04:05 2006\'', 1, 1136214245],
      ['\'Mon Jan 2 15:04:05 MST 2006\'', 1, 1136214245],
      ['\'Mon Jan 2 15:04:05 GMT+3 2006\'', 1, 1136214245],
      ['\'Mon Jan 2 15:04:05 PST 2006\'', 1, 1136214245],
      ['\'Mon Jan 2 15:04:05 UTC 2006\'', 1, 1136214245],
      ['\'Mon Jan 02 15:04:05 -0700 2006\'', 1, 1136239445],
      ['\'Mon Jan 02 15:04:05 +0200 2006\'', 1, 1136207045],
      ['\'Mon Jan 2 15:04:05 2006 \'', 1, 'Mon Jan 2 15:04:05 2006 '],
      ['\'Mon Jan 2 25:04:05 2006\'', 1, 'Mon Jan 2 25:04:05 2006'],
      ['\'Mon Jan 32 15:04:05 2006\'', 1, 'Mon Jan 32 15:04:05 2006'],
      ['\'Mon Feb 30 15:04:05 2006\'', 1, 'Mon Feb 30 15:04:05 2006'],
      ['\'Mon Jan 2 15:04:05.123 2006\'', 1, 1136214245],
      ['\'3:04PM\'', 1, -62167164960],
      ['\'12:00AM\'', 1, -62167219200],
      ['\'12:30PM\'', 1, -62167174200],
      ['\'13:00PM\'', 1, '13:00PM'],
      ['\'0:30AM\'', 1, -62167217400],
      ['\'3:04pm\'', 1, '3:04pm'],
      ['\'03:04PM\'', 1, -62167164960],
      ['\'3:4PM\'', 1, '3:4PM'],
      ['\'3:04 PM\'', 1, '3:04 PM'],
      ['\'2024-02-30\'', 1, '2024-02-30'],
      ['\'2024-02-29\'', 1, 1709164800],
      ['\'2023-02-29\'', 1, '2023-02-29'],
      ['\'2024-13-01\'', 1, '2024-13-01'],
      ['\'2024-5-6\'', 1, '2024-5-6'],
      ['\'24-05-06\'', 1, '24-05-06'],
      ['\'2024-05-06T07:08:09\'', 1, '2024-05-06T07:08:09'],
      ['\'2024-05-06 7:08\'', 1, 1714979280],
      ['\'2024-05-06 07:8\'', 1, '2024-05-06 07:8'],
      ['\'2024-05-06  07:08\'', 1, 1714979280],
      ['\'2024-05-06 07:08:09 +02:00\'', 1, '2024-05-06 07:08:09 +02:00'],
      ['\'2024-05-06 24:00\'', 1, '2024-05-06 24:00'],
      ['\'2024-05-06 23:59:60\'', 1, '2024-05-06 23:59:60'],
      ['\'0000-01-01\'', 1, -62167219200],
      ['\'9999-12-31\'', 1, 253402214400],
      ['\'1969-12-31 23:59:59\'', 1, -1],
      ['\'2024-05-06T07:08:09,5Z\'', 1, 1714979289],
      ['\'2024-05-06T07:08:09Z07:00\'', 1, '2024-05-06T07:08:09Z07:00'],
      ['\'2024-05-06Z\'', 1, '2024-05-06Z'],
      ['\'2024-05-06T07Z0200\'', 1, '2024-05-06T07Z0200'],
      ['\'2024-05-06T0Z\'', 1, 1714953600],
      ['\'2024-05-06T07:08:09+02\'', 1, '2024-05-06T07:08:09+02'],
      ['\'2024-05-06T07:08:09+0260\'', 1, 1714968489],
      ['\'2024-05-06T07:08:09+2400\'', 1, 1714892889],
      ['\'2024-05-06T07:08:09+2500\'', 1, '2024-05-06T07:08:09+2500'],
      ['x < \'2024-05-06\'', 1, true],
      ['x < \'2024-05-06\'', 1715000000, false],
      ['x < \'2024-05-06\'', 1714953601, false],
      ['x < \'2024-05-06\'', 'a', ERR],
      ['x == \'2024-05-06\'', 1714953600, true],
      ['\'2024-05-06\' + 1', 1, 1714953601],
      ['\'2024-05-06\' + \'a\'', 1, '1.7149536e+09a'],
      ['\'2024-05-06\' ? 1 : 2', 1, ERR],
      ['\'2024-05-06\' ?? 2', 1, ERR],
      ['x > 1 && \'2024-05-06\' > 5', 2, true],
      ['true ? \'2024-05-06\' : 2', 2, ERR],
      ['\'2024-05-06\' == \'2024-05-06 00:00\'', 2, true],
      ['(x) - \'2024-05-06\'', 1714953700, ERR],
      ['x & 6', 3, 2],
      ['x & 6', -1, 6],
      ['x & 6', 2.9, 2],
      ['x & 6', 'a', ERR],
      ['x & 6', true, ERR],
      ['x | 6', 3, 7],
      ['x | 6', 1, 7],
      ['x ^ 6', 3, 5],
      ['x ^ 6', 6, 0],
      ['x << 2', 3, 12],
      ['x << 2', -3, 18446744073709552000],
      ['x << 2', 0.5, 0],
      ['x >> 1', 3, 1],
      ['x >> 1', -3, 9223372036854776000],
      ['x >> 1', 9, 4],
      ['x << 64', 1, 0],
      ['x << 63', 1, 9223372036854776000],
      ['x >> 64', 1, 0],
      ['x << -1', 1, 0],
      ['x << 1.5', 1, 2],
      ['x & 1.9', 3, 1],
      ['x & \'a\'', 3, ERR],
      ['~x', 1, -2],
      ['~x', 0, -1],
      ['~x', -1, 0],
      ['~x', 2.9, -3],
      ['~x', 'a', ERR],
      ['~x + 1', 1, -1],
      ['-~x', 1, ERR],
      ['~~x', 1, ERR],
      ['~(x)', 1, -2],
      ['x & 6 | 1', 3, 3],
      ['x | 1 & 6', 3, 2],
      ['x | 1 ^ 6', 3, 5],
      ['x ^ 1 & 6', 3, 2],
      ['1 << 2 << 3', 1, 32],
      ['1 << 2 + 1', 1, 8],
      ['1 + 2 << 1', 1, 6],
      ['x << 1 & 7', 3, 6],
      ['x & 1 << 2', 7, 4],
      ['x & 3 == 3', 3, true],
      ['(x & 3) == 3', 3, true],
      ['x & 3 > 1', 3, true],
      ['x & atof(\'1e30\')', 5, 0],
      ['x | atof(\'-1e30\')', 5, -9223372036854776000],
      ['x << atof(\'1e30\')', 5, 0],
      ['x >> atof(\'1e30\')', 5, 0],
      ['x << atof(\'-1\')', 5, 0],
      ['x >> atof(\'-1\')', 5, 0],
      ['x << atof(\'nan\')', 5, 0],
      ['atof(\'1e30\') << 1', 5, 0],
      ['atof(\'1e19\') >> 1', 5, 5000000000000000000],
      ['atof(\'-1e19\') >> 1', 5, 4611686018427388000],
      ['atof(\'18446744073709551616\') >> 1', 5, 4611686018427388000],
      ['atof(\'9223372036854775808\') >> 1', 5, 4611686018427388000],
      ['atof(\'9223372036854775808\') & 1', 5, 0],
      ['atof(\'9223372036854777856\') & 1', 5, 0],
      ['atof(\'nan\') & 1', 5, 0],
      ['atof(\'inf\') | 1', 5, -9223372036854776000],
      ['~atof(\'inf\')', 5, 9223372036854776000],
      ['x in (1, 2, 3)', 1, true],
      ['x in (1, 2, 3)', 2, true],
      ['x in (1, 2, 3)', 4, false],
      ['x in (1, 2, 3)', 'a', false],
      ['x in (1, 2, 3)', true, false],
      ['x IN (1, 2, 3)', 1, true],
      ['x in (1)', 1, ERR],
      ['x in 1', 1, ERR],
      ['x in ()', 1, ERR],
      ['x in (1, \'a\')', 1, true],
      ['x in (1, \'a\')', 'a', true],
      ['\'a\' in (\'a\', \'b\')', 1, true],
      ['x in ((1,2),3)', 1, true],
      ['x in (x, 1)', { a: 1 }, ERR],
      ['x in (x, 1)', 1, true],
      ['x in (1, x)', { a: 1 }, ERR],
      ['x in (1, x)', 1, true],
      ['x in (1, 2) && true', 1, true],
      ['true && x in (1, 2)', 1, true],
      ['x in (1, 2) ? \'y\' : \'n\'', 1, 'y'],
      ['x in (1, 2) ? \'y\' : \'n\'', 5, 'n'],
      ['x in (atoi(\'1\'), 2)', 1, false],
      ['strlen(x) in (strlen(\'abc\'), 2)', 'abc', true],
      ['x in (1, 2) in (true)', 1, ERR],
      ['1 in (1, 2) == true', 1, true],
      ['x in mapGet(x, \'a\')', { a: [1, 2] }, false],
      ['x == (1, 2)', 1, false],
      ['(1, 2) == (1, 2)', 1, true],
      ['(1, 2) == (1, 3)', 1, false],
      ['(1, 2) != (1, 3)', 1, true],
      ['1, 2, 3', 1, [1, 2, 3]],
      ['(1, 2), 3', 1, [1, 2, 3]],
      ['1, (2, 3)', 1, [1, [2, 3]]],
      ['((1, 2), 3)', 1, [1, 2, 3]],
      ['1, 2 + 3', 1, [1, 5]],
      ['1, 2 ? 3 : 4', 1, ERR],
      ['x > 0 ? 1 : 2, 3', 1, [1, 3]],
      ['x, x', { a: 1 }, [{ a: 1 }, { a: 1 }]],
      ['x, \'a\'', { a: 1 }, [{ a: 1 }, 'a']],
      ['1, 2 ?? 3', 1, [1, 2]],
      ['1, 2 && true', 1, ERR],
      ['(1, 2) + 1', 1, ERR],
      ['(1, 2) + \'a\'', 1, '[1 2]a'],
      ['\'a\' + (1, 2)', 1, 'a[1 2]'],
      ['-(1, 2)', 1, ERR],
      ['(1, 2) ? 1 : 2', 1, ERR],
      ['(1, 2) ?? 3', 1, [1, 2]],
      ['(true, false) && true', 1, ERR],
      ['mapGet((x, \'a\'))', { a: 1 }, 1],
      ['mapGet((x, \'a\'), \'b\')', { a: 1 }, ERR],
      ['strlen((x))', 'abc', 3],
      ['strlen((x, \'b\'))', 'abc', ERR],
      ['mapSet((x, \'a\'), \'b\', 1)', { a: 1 }, ERR],
      ['mapSet(x, (\'b\', 1))', { a: 1 }, ERR],
      ['substr((x, 0), 1)', 'abc', 'a'],
      ['replace(x, (\'a\', \'b\'))', 'abc', ERR],
      ['replace((x, \'a\'), \'b\')', 'abc', 'bbc'],
      ['replace(x, \'a\', \'b\', )', 'abc', ERR],
      ['replace((x, \'a\', \'b\'))', 'abc', 'bbc'],
      ['ntoa((x))', 1, '1'],
      ['ntoa((x, 2))', 1, ERR],
      ['()', 1, null],
      ['1 + ()', 1, ERR],
      ['\'a\' + ()', 1, 'a<nil>'],
      ['() + \'a\'', 1, '<nil>a'],
      ['-()', 1, ERR],
      ['!()', 1, ERR],
      ['(x + )', 1, ERR],
      ['(x + ) + 1', 1, ERR],
      ['(x ? )', 1, ERR],
      ['(true ? )', 1, ERR],
      ['(true ? ) ?? 4', 1, ERR],
      ['(x == )', 1, false],
      ['(x && )', 1, ERR],
      ['(true && )', 1, ERR],
      ['(false && )', 1, false],
      ['(x ?? )', 1, ERR],
      ['(null ?? )', 1, ERR],
      ['(() ?? 3)', 1, 3],
      ['() ?? 3', 1, 3],
      ['() ? 1 : 2', 1, ERR],
      ['() == ()', 1, true],
      ['x == ()', 1, false],
      ['strlen(())', 'abc', ERR],
      ['(strlen)', 'abc', ERR],
      ['strlen()', 'abc', ERR],
      ['x ? 1 : 2 (', true, ERR],
      ['(true ?? false)', 1, true],
      ['true ?? false', 1, true],
      ['x ?? (1 + \'a\')', 1, 1],
      ['true ? 1 : (1 + \'a\')', 1, 1],
      ['false ? (1 + \'a\') : 2', 1, 2],
      ['true ? (1 + \'a\') : 2', 1, '1a'],
      ['false ? 1 + \'a\' : 2', 1, 2],
      ['x == 1 ? \'a\' : x == 2 ? \'b\' : \'c\'', 1, ERR],
      ['x == 1 ? \'a\' : x == 2 ? \'b\' : \'c\'', 2, 'b'],
      ['x == 1 ? \'a\' : x == 2 ? \'b\' : \'c\'', 3, 'c'],
      ['(x == 1 ? \'a\' : x == 2) ? \'b\' : \'c\'', 1, ERR],
      ['(x == 1 ? \'a\' : x == 2) ? \'b\' : \'c\'', 2, 'b'],
      ['(x == 1 ? \'a\' : x == 2) ? \'b\' : \'c\'', 3, 'c'],
      ['x == 1 ? \'a\' ?? \'b\' : \'c\'', 1, 'a'],
      ['x == 1 ? \'a\' ?? \'b\' : \'c\'', 2, 'b'],
      ['x > 0 ?? 1', 1, true],
      ['x > 0 ? 1 ?? 2', 1, 1],
      ['x > 0 ? 1 ? 2 : 3 : 4', 1, ERR],
      ['x > 0 ? (x > 1 ? 2 : 3) : 4', 1, 3],
      ['x > 0 ? (x > 1 ? 2 : 3) : 4', 2, 2],
      ['x > 0 ? (x > 1 ? 2 : 3) : 4', 0, 4],
      ['x > 0 : 4', 1, true],
      ['x > 0 : 4', 0, false],
      ['x > 0 ? : 4', 1, ERR],
      ['? 1', 1, ERR],
      [': 1', 1, ERR],
      ['x ?', 1, ERR],
      ['x ? 1 :', 1, ERR],
      ['x ?? ?? 1', 1, ERR],
      ['1 ? ? 1', 1, ERR],
      ['x ** 2', 1.1, 1.2100000000000002],
      ['x ** 2', 3, 9],
      ['x ** 2', -3, 9],
      ['x ** 2', 0.1, 0.010000000000000002],
      ['x ** 2', 1e+100, 1e+200],
      ['x ** 2', 1e-100, 1e-200],
      ['x ** 2', 2.5, 6.25],
      ['x ** 2', 7, 49],
      ['x ** 2', 12345.678, 152415765.279684],
      ['x ** 2', -0.5, 0.25],
      ['x ** 2', 0, 0],
      ['x ** 2', 2, 4],
      ['x ** 2', 10, 100],
      ['x ** 3', 1.1, 1.3310000000000004],
      ['x ** 3', 3, 27],
      ['x ** 3', -3, -27],
      ['x ** 3', 0.1, 0.0010000000000000002],
      ['x ** 3', 1e+100, 1e+300],
      ['x ** 3', 1e-100, 1e-300],
      ['x ** 3', 2.5, 15.625],
      ['x ** 3', 7, 343],
      ['x ** 3', 12345.678, 1881675960266.5586],
      ['x ** 3', -0.5, -0.125],
      ['x ** 3', 0, 0],
      ['x ** 3', 2, 8],
      ['x ** 3', 10, 1000],
      ['x ** 10', 1.1, 2.593742460100002],
      ['x ** 10', 3, 59049],
      ['x ** 10', -3, 59049],
      ['x ** 10', 0.1, 1.0000000000000011e-10],
      ['x ** 10', 1e+100, NON_FINITE],
      ['x ** 10', 1e-100, 0],
      ['x ** 10', 2.5, 9536.7431640625],
      ['x ** 10', 7, 282475249],
      ['x ** 10', 12345.678, 8.22525659525651e+40],
      ['x ** 10', -0.5, 0.0009765625],
      ['x ** 10', 0, 0],
      ['x ** 10', 2, 1024],
      ['x ** 10', 10, 10000000000],
      ['x ** 100', 1.1, 13780.612339822364],
      ['x ** 100', 3, 5.153775207320114e+47],
      ['x ** 100', -3, 5.153775207320114e+47],
      ['x ** 100', 0.1, 1.0000000000000108e-100],
      ['x ** 100', 1e+100, NON_FINITE],
      ['x ** 100', 1e-100, 0],
      ['x ** 100', 2.5, 6.223015277861143e+39],
      ['x ** 100', 7, 3.2344765096247583e+84],
      ['x ** 100', 12345.678, NON_FINITE],
      ['x ** 100', -0.5, 7.888609052210118e-31],
      ['x ** 100', 0, 0],
      ['x ** 100', 2, 1.2676506002282294e+30],
      ['x ** 100', 10, 1.0000000000000002e+100],
      ['x ** -2', 1.1, 0.8264462809917354],
      ['x ** -2', 3, 0.1111111111111111],
      ['x ** -2', -3, 0.1111111111111111],
      ['x ** -2', 0.1, 99.99999999999999],
      ['x ** -2', 1e+100, 1e-200],
      ['x ** -2', 1e-100, 1e+200],
      ['x ** -2', 2.5, 0.16],
      ['x ** -2', 7, 0.02040816326530612],
      ['x ** -2', 12345.678, 6.561001076004132e-9],
      ['x ** -2', -0.5, 4],
      ['x ** -2', 0, NON_FINITE],
      ['x ** -2', 2, 0.25],
      ['x ** -2', 10, 0.01],
      ['x ** -3', 1.1, 0.7513148009015775],
      ['x ** -3', 3, 0.037037037037037035],
      ['x ** -3', -3, -0.037037037037037035],
      ['x ** -3', 0.1, 999.9999999999998],
      ['x ** -3', 1e+100, 1e-300],
      ['x ** -3', 1e-100, 9.999999999999999e+299],
      ['x ** -3', 2.5, 0.064],
      ['x ** -3', 7, 0.0029154518950437317],
      ['x ** -3', 12345.678, 5.314411307345074e-13],
      ['x ** -3', -0.5, -8],
      ['x ** -3', 0, NON_FINITE],
      ['x ** -3', 2, 0.125],
      ['x ** -3', 10, 0.001],
      ['x ** 0.5', 1.1, 1.0488088481701516],
      ['x ** 0.5', 3, 1.7320508075688772],
      ['x ** 0.5', -3, NON_FINITE],
      ['x ** 0.5', 0.1, 0.31622776601683794],
      ['x ** 0.5', 1e+100, 1e+50],
      ['x ** 0.5', 1e-100, 1e-50],
      ['x ** 0.5', 2.5, 1.5811388300841898],
      ['x ** 0.5', 7, 2.6457513110645907],
      ['x ** 0.5', 12345.678, 111.11110655555547],
      ['x ** 0.5', -0.5, NON_FINITE],
      ['x ** 0.5', 0, 0],
      ['x ** 0.5', 2, 1.4142135623730951],
      ['x ** 0.5', 10, 3.1622776601683795],
      ['x ** -0.5', 1.1, 0.9534625892455922],
      ['x ** -0.5', 3, 0.5773502691896258],
      ['x ** -0.5', -3, NON_FINITE],
      ['x ** -0.5', 0.1, 3.162277660168379],
      ['x ** -0.5', 1e+100, 9.999999999999999e-51],
      ['x ** -0.5', 1e-100, 1e+50],
      ['x ** -0.5', 2.5, 0.6324555320336759],
      ['x ** -0.5', 7, 0.3779644730092272],
      ['x ** -0.5', 12345.678, 0.009000000369000023],
      ['x ** -0.5', -0.5, NON_FINITE],
      ['x ** -0.5', 0, NON_FINITE],
      ['x ** -0.5', 2, 0.7071067811865475],
      ['x ** -0.5', 10, 0.31622776601683794],
      ['x ** 1.5', 1.1, 1.153689732987167],
      ['x ** 1.5', 3, 5.196152422706632],
      ['x ** 1.5', -3, NON_FINITE],
      ['x ** 1.5', 0.1, 0.0316227766016838],
      ['x ** 1.5', 1e+100, 1.0000000000000054e+150],
      ['x ** 1.5', 1e-100, 9.999999999999944e-151],
      ['x ** 1.5', 2.5, 3.9528470752104745],
      ['x ** 1.5', 7, 18.520259177452136],
      ['x ** 1.5', 12345.678, 1371741.9437585769],
      ['x ** 1.5', -0.5, NON_FINITE],
      ['x ** 1.5', 0, 0],
      ['x ** 1.5', 2, 2.82842712474619],
      ['x ** 1.5', 10, 31.622776601683796],
      ['x ** 2.5', 1.1, 1.2690587062858836],
      ['x ** 2.5', 3, 15.588457268119894],
      ['x ** 2.5', -3, NON_FINITE],
      ['x ** 2.5', 0.1, 0.00316227766016838],
      ['x ** 2.5', 1e+100, 1.0000000000000055e+250],
      ['x ** 2.5', 1e-100, 9.999999999999945e-251],
      ['x ** 2.5', 2.5, 9.882117688026186],
      ['x ** 2.5', 7, 129.64181424216494],
      ['x ** 2.5', 12345.678, 16935084336.737501],
      ['x ** 2.5', -0.5, NON_FINITE],
      ['x ** 2.5', 0, 0],
      ['x ** 2.5', 2, 5.65685424949238],
      ['x ** 2.5', 10, 316.22776601683796],
      ['x ** 0.3', 1.1, 1.029005759421095],
      ['x ** 0.3', 3, 1.3903891703159093],
      ['x ** 0.3', -3, NON_FINITE],
      ['x ** 0.3', 0.1, 0.5011872336272724],
      ['x ** 0.3', 1e+100, 9.999999999999976e+29],
      ['x ** 0.3', 1e-100, 1.0000000000000024e-30],
      ['x ** 0.3', 2.5, 1.3163822043342375],
      ['x ** 0.3', 7, 1.792789962520997],
      ['x ** 0.3', 12345.678, 16.883189055077466],
      ['x ** 0.3', -0.5, NON_FINITE],
      ['x ** 0.3', 0, 0],
      ['x ** 0.3', 2, 1.2311444133449163],
      ['x ** 0.3', 10, 1.9952623149688797],
      ['x ** 1000', 1.1, 2.469932918005993e+41],
      ['x ** 1000', 3, NON_FINITE],
      ['x ** 1000', -3, NON_FINITE],
      ['x ** 1000', 0.1, 0],
      ['x ** 1000', 1e+100, NON_FINITE],
      ['x ** 1000', 1e-100, 0],
      ['x ** 1000', 2.5, NON_FINITE],
      ['x ** 1000', 7, NON_FINITE],
      ['x ** 1000', 12345.678, NON_FINITE],
      ['x ** 1000', -0.5, 9.332636185032189e-302],
      ['x ** 1000', 0, 0],
      ['x ** 1000', 2, 1.0715086071862673e+301],
      ['x ** 1000', 10, NON_FINITE],
      ['x ** -1000', 1.1, 4.048692953196932e-42],
      ['x ** -1000', 3, 0],
      ['x ** -1000', -3, 0],
      ['x ** -1000', 0.1, NON_FINITE],
      ['x ** -1000', 1e+100, 0],
      ['x ** -1000', 1e-100, NON_FINITE],
      ['x ** -1000', 2.5, 0],
      ['x ** -1000', 7, 0],
      ['x ** -1000', 12345.678, 0],
      ['x ** -1000', -0.5, 1.0715086071862673e+301],
      ['x ** -1000', 0, NON_FINITE],
      ['x ** -1000', 2, 9.332636185032189e-302],
      ['x ** -1000', 10, 0],
      ['x ** 7', 1.1, 1.9487171000000012],
      ['x ** 7', 3, 2187],
      ['x ** 7', -3, -2187],
      ['x ** 7', 0.1, 1.0000000000000007e-7],
      ['x ** 7', 1e+100, NON_FINITE],
      ['x ** 7', 1e-100, 0],
      ['x ** 7', 2.5, 610.3515625],
      ['x ** 7', 7, 823543],
      ['x ** 7', 12345.678, 4.371239665564584e+28],
      ['x ** 7', -0.5, -0.0078125],
      ['x ** 7', 0, 0],
      ['x ** 7', 2, 128],
      ['x ** 7', 10, 10000000],
      ['x ** 0', 1.1, 1],
      ['x ** 0', 3, 1],
      ['x ** 0', -3, 1],
      ['x ** 0', 0.1, 1],
      ['x ** 0', 1e+100, 1],
      ['x ** 0', 1e-100, 1],
      ['x ** 0', 2.5, 1],
      ['x ** 0', 7, 1],
      ['x ** 0', 12345.678, 1],
      ['x ** 0', -0.5, 1],
      ['x ** 0', 0, 1],
      ['x ** 0', 2, 1],
      ['x ** 0', 10, 1],
      ['x ** 1', 1.1, 1.1],
      ['x ** 1', 3, 3],
      ['x ** 1', -3, -3],
      ['x ** 1', 0.1, 0.1],
      ['x ** 1', 1e+100, 1e+100],
      ['x ** 1', 1e-100, 1e-100],
      ['x ** 1', 2.5, 2.5],
      ['x ** 1', 7, 7],
      ['x ** 1', 12345.678, 12345.678],
      ['x ** 1', -0.5, -0.5],
      ['x ** 1', 0, 0],
      ['x ** 1', 2, 2],
      ['x ** 1', 10, 10],
      ['atof(\'-0\') ** 3', 1, -0],
      ['atof(\'-0\') ** -3', 1, NON_FINITE],
      ['atof(\'-0\') ** 2', 1, 0],
      ['atof(\'-0\') ** -2', 1, NON_FINITE],
      ['0 ** 0', 1, 1],
      ['atof(\'nan\') ** 0', 1, 1],
      ['1 ** atof(\'nan\')', 1, 1],
      ['atof(\'inf\') ** 2', 1, NON_FINITE],
      ['atof(\'inf\') ** -2', 1, 0],
      ['atof(\'-inf\') ** 3', 1, NON_FINITE],
      ['atof(\'-inf\') ** -3', 1, -0],
      ['atof(\'-inf\') ** 2', 1, NON_FINITE],
      ['atof(\'-inf\') ** -2', 1, 0],
      ['2 ** atof(\'inf\')', 1, NON_FINITE],
      ['0.5 ** atof(\'inf\')', 1, 0],
      ['2 ** atof(\'-inf\')', 1, 0],
      ['0.5 ** atof(\'-inf\')', 1, NON_FINITE],
      ['(-1) ** atof(\'inf\')', 1, 1],
      ['0 ** atof(\'inf\')', 1, 0],
      ['(-8) ** 3', 1, -512],
      ['(-8) ** 2.5', 1, NON_FINITE],
      ['2 ** 0.5', 1, 1.4142135623730951],
      ['2 ** 1e19', 1, ERR],
      ['0.5 ** 1e19', 1, ERR],
      ['(-1) ** 1e19', 1, ERR],
      ['(-2) ** 1e19', 1, ERR],
      ['1e200 ** 2', 1, ERR],
      ['1e-200 ** 2', 1, ERR],
      ['2 ** -1074', 1, 5e-324],
      ['2 ** -1075', 1, 0],
      ['2 ** 1023', 1, 8.98846567431158e+307],
      ['2 ** 1024', 1, NON_FINITE],
      ['5e-324 ** 0.5', 1, ERR],
      ['10 ** 308', 1, 1.0000000000000006e+308],
      ['10 ** -308', 1, 9.999999999999994e-309],
      ['10 ** 22', 1, 1e+22],
      ['10 ** 23', 1, 1e+23],
      ['3 ** 40', 1, 12157665459056929000],
      ['7 ** 77', 1, 1.1818138658059589e+65],
      ['atof(\'5e-324\') ** 0.5', 1, 2.2227587494850775e-162],
      ['atof(\'5e-324\') ** 2', 1, 0],
      ['atof(\'5e-324\') ** -1', 1, NON_FINITE],
      ['atof(\'nan\') ** 2', 1, NON_FINITE],
      ['2 ** atof(\'nan\')', 1, NON_FINITE],
      ['atof(\'-inf\') ** 0.5', 1, NON_FINITE],
      ['atof(\'inf\') ** 0.5', 1, NON_FINITE],
      ['atof(\'inf\') ** -0.5', 1, 0],
      ['atof(\'-inf\') ** -0.5', 1, 0],
      ['(-8) ** 0.5', 1, NON_FINITE],
      ['(-8) ** -0.5', 1, NON_FINITE],
      ['0 ** 0.5', 1, 0],
      ['0 ** -0.5', 1, NON_FINITE],
      ['atof(\'-0\') ** 0.5', 1, 0],
      ['atof(\'-0\') ** -0.5', 1, NON_FINITE],
      ['atof(\'-0\') ** 1', 1, -0],
      ['atof(\'-0\') ** 4503599627370497', 1, -0],
      ['atof(\'-0\') ** -4503599627370497', 1, NON_FINITE],
      ['0.1 ** 300', 1, 1.0000000000000324e-300],
      ['1.0000000001 ** 1e10', 1, ERR],
      ['123.456 ** 7.7', 1, 12724594533673362],
      ['1.0000001 ** 10000000', 1, 2.7182816939803724],
      ['2 ** 52', 1, 4503599627370496],
      ['3 ** 33', 1, 5559060566555523],
    ];

    it('gives the Go result for every row', () => {
      expect(rows.length).toBeGreaterThan(700);
      checkRows(rows);
    });
  });

  describe('Go reference: precedence, grouping and operators (random formulas)', () => {
    const rows: FormulaRow[] = [
      ['x', 'ab', 'ab'],
      ['-2', false, -2],
      ['\'1\'', true, '1'],
      ['\'1\'', 3, '1'],
      ['-2 == -2', -2, true],
      ['0', 2.5, 0],
      ['!false', false, true],
      ['x ?? 10 ^ !false ?? ntoa(10, strlen(\'abc\') || 0, 3.5 ** 10)', 0, 0],
      ['2', 0, 2],
      ['3.5', { k: 4, j: 's' }, 3.5],
      ['\'ab\'', true, 'ab'],
      ['-1', 2.5, -1],
      ['atoi(\'2\')', '7', 2],
      ['10', 'ab', 10],
      ['2', true, 2],
      ['-10', { k: 4, j: 's' }, -10],
      ['2', { k: 4, j: 's' }, 2],
      ['(0)', 'ab', 0],
      ['3.5', false, 3.5],
      ['(x)', false, false],
      ['x', 0, 0],
      ['~10 : false', -2, -11],
      ['(x)', 'ab', 'ab'],
      ['true', { k: 4, j: 's' }, true],
      ['x', false, false],
      ['~10', false, -11],
      ['(false ?? \'ab\')', 3, false],
      ['atof(\'1.5\')', 'ab', 1.5],
      ['([x])', -2, -2],
      ['10', 3, 10],
      ['strlen(\'abc\')', 0, 3],
      ['atof(\'1.5\')', false, 1.5],
      ['~1', 2.5, -2],
      ['atoi(\'2\')', 'ab', 2],
      ['2', 3, 2],
      ['~10 : [x]', 3, -11],
      ['1', 'ab', 1],
      ['\'1\'', 2.5, '1'],
      ['atof(\'1.5\')', '7', 1.5],
      ['\'a\'', false, 'a'],
      ['!false', '7', true],
      ['(~1)', '7', -2],
      ['(x)', '7', '7'],
      ['x << 2', 2.5, 8],
      ['x', 0, 0],
      ['(10)', true, 10],
      ['0', '7', 0],
      ['x ?? atof(\'1.5\') || strlen((x), -1, x) / true', { k: 4, j: 's' }, { j: 's', k: 4 }],
      ['!x', true, false],
      ['(x)', '7', '7'],
      ['((x))', 0, 0],
      ['true', true, true],
      ['3.5', '7', 3.5],
      ['strlen(\'abc\')', { k: 4, j: 's' }, 3],
      ['!x', true, false],
      ['atoi(\'2\')', '7', 2],
      ['2', { k: 4, j: 's' }, 2],
      ['(2 ?? -atoi(\'2\'))', true, 2],
      ['\'ab\'', 3, 'ab'],
      ['[x]', 0, 0],
      ['(\'ab\')', '7', 'ab'],
      ['[x]', -2, -2],
      ['0', 3, 0],
      ['x', '7', '7'],
      ['\'ab\'', 'ab', 'ab'],
      ['(x)', { k: 4, j: 's' }, { j: 's', k: 4 }],
      ['!false', { k: 4, j: 's' }, true],
      ['3.5', -2, 3.5],
      ['false', false, false],
      ['\'1\'', 'ab', '1'],
      ['2', 'ab', 2],
      ['mapGet(x, \'k\')', { k: 4, j: 's' }, 4],
      ['10', 3, 10],
      ['~0', -2, -1],
      ['~x', -2, 1],
      ['\'ab\'', 3, 'ab'],
      ['0', '7', 0],
      ['ntoa(strlen(\'abc\'))', 0, '3'],
      ['x', 2.5, 2.5],
      ['atoi(\'2\')', 'ab', 2],
      ['[x]', true, true],
      ['~10', 3, -11],
      ['0', { k: 4, j: 's' }, 0],
      ['(10)', 2.5, 10],
      ['atof(\'1.5\')', 3, 1.5],
      ['x', -2, -2],
      ['[x]', 3, 3],
      ['-atof(\'1.5\')', false, -1.5],
      ['-1', true, -1],
      ['(1) == ((3.5))', -2, false],
      ['x', 2.5, 2.5],
      ['\'1\'', -2, '1'],
      ['atof(\'1.5\')', 0, 1.5],
      ['2', 0, 2],
      ['false', false, false],
      ['-2', '7', -2],
      ['3.5 ?? x', -2, 3.5],
      ['(strlen(\'abc\'))', -2, 3],
      ['[x]', { k: 4, j: 's' }, { j: 's', k: 4 }],
      ['strlen(\'abc\')', -2, 3],
      ['\'ab\' ?? x : \'a\' % ~x', 3, 'ab'],
      ['~1 == 1', 0, false],
      ['(false)', 'ab', false],
      ['-atof(\'1.5\')', 3, -1.5],
      ['(~atof(\'1.5\') * 2 << 0)', { k: 4, j: 's' }, 18446744073709552000],
      ['!true', 3, false],
      ['false', 3, false],
      ['\'a\'', { k: 4, j: 's' }, 'a'],
      ['~1', '7', -2],
      ['(x) < 10 || true : mapGet(x, \'k\') == \'a\' >= 1', 2.5, true],
      ['~3.5', 2.5, -4],
      ['x', -2, -2],
      ['-1', 0, -1],
      ['(\'a\')', false, 'a'],
      ['strlen(\'abc\')', 2.5, 3],
      ['!false', '7', true],
      ['atoi(\'2\')', '7', 2],
      ['0', 'ab', 0],
      ['~10', { k: 4, j: 's' }, -11],
      ['((x))', false, false],
      ['-1', '7', -1],
      ['atoi(\'2\')', true, 2],
      ['(x)', true, true],
      ['3.5', 3, 3.5],
      ['x', -2, -2],
      ['atoi(\'2\') , (atoi(\'2\'))', 'ab', [2, 2]],
      ['(x)', 'ab', 'ab'],
      ['x', { k: 4, j: 's' }, { j: 's', k: 4 }],
      ['0', false, 0],
      ['\'ab\'', { k: 4, j: 's' }, 'ab'],
      ['!3.5 >> strlen(\'abc\') ** mapGet(x, \'k\')', -2, ERR],
      ['-(x)', { k: 4, j: 's' }, ERR],
      ['atof(~atof(\'1.5\') << -1, false ** -1 == -\'a\')', 0, ERR],
      ['~x', 'ab', ERR],
      ['(-\'ab\')', 3, ERR],
      ['~atoi(\'2\')', 'ab', ERR],
      ['mapGet(\'a\', [x])', 0, ERR],
      ['!1', false, ERR],
      ['-1 + 3.5 - 1 % x', { k: 4, j: 's' }, ERR],
      ['(-true >= strlen(\'abc\'))', { k: 4, j: 's' }, ERR],
      ['-\'1\'', 3, ERR],
      ['!x', { k: 4, j: 's' }, ERR],
      ['~x ^ ~\'1\'', '7', ERR],
      ['mapGet(x, \'k\')', 2.5, ERR],
      ['!\'1\'', -2, ERR],
      ['toUpperCase(-1) & (2) ** -1', false, ERR],
      ['-true', false, ERR],
      ['!\'1\'', 2.5, ERR],
      ['-atof(\'1.5\') | false', true, ERR],
      ['-x', false, ERR],
      ['(\'a\' <= atoi(\'2\'))', true, ERR],
      ['atof(\'1\', (x), true) - (\'a\') == atoi((2))', 3, ERR],
      ['(x) != x , 1 > mapGet(x, 10)', 2.5, ERR],
      ['atof(\'1.5\') >> \'a\' + (x) , false', 3, ERR],
      ['mapGet(replace(10), 3.5, (x) >> (x) < (mapGet(x, \'k\')))', { k: 4, j: 's' }, ERR],
      ['(-\'1\')', 3, ERR],
      ['atof(atoi(\'2\'), \'ab\') / ~false + ~2', -2, ERR],
      ['mapGet(x, \'k\') in 0', { k: 4, j: 's' }, ERR],
      ['!2', 3, ERR],
      ['((\'1\') > 1)', '7', ERR],
      ['[x] != atoi(strlen(\'abc\'))', 0, ERR],
      ['-(x)', '7', ERR],
      ['2 ** false >= 1 != mapGet(x, \'k\') , atof(\'1.5\') ** toUpperCase(\'ab\')', 0, ERR],
      ['~strlen(\'abc\')', 'ab', ERR],
      ['x || false && 10 <= true in -\'ab\'', false, ERR],
      ['(strlen(\'abc\') & x)', 2.5, ERR],
      ['!2', 2.5, ERR],
      ['!-1', { k: 4, j: 's' }, ERR],
      ['-false', false, ERR],
      ['-mapGet(x, \'k\')', false, ERR],
      ['(~0.5) >= 3 ^ 3', 2, false],
      ['-3', 0, -3],
      ['-7', 1, -7],
      ['(~2) / 3', 0, -1],
      ['false', 1, false],
      ['-1', 1, -1],
      ['~1', false, -2],
      ['~3', -2, -4],
      ['~5', 3, -6],
      ['x : 0.5', 1, 1],
      ['(1)', true, 1],
      ['x - ~0.5', 2, 3],
      ['5 ?? (3)', 2, 5],
      ['\'s\' == 1 != 7 ^ 2 + ~0.5 == x', 0, false],
      ['x', 2, 2],
      ['~0.5', -2, -1],
      ['x', true, true],
      ['5', 2, 5],
      ['false ?? ~true - 1 || 3 % ~true', 2, false],
      ['-1 >= x - 3', 1, true],
      ['!false', true, true],
      ['(-5)', -2, -5],
      ['~x', 2, -3],
      ['~3', false, -4],
      ['-7', 3, -7],
      ['3 - 7', false, -4],
      ['(x) : 2 == 0.5 : (x) - -3', -2, -2],
      ['\'s\'', 3, 's'],
      ['0.5 - (true ? 5) % (~2)', 2, -1.5],
      ['2', 2, 2],
      ['-x', 2, -2],
      ['\'s\'', -2, 's'],
      ['~5', 2, -6],
      ['x', 2, 2],
      ['x', 2, 2],
      ['0.5', -2, 0.5],
      ['-2', 3, -2],
      ['2', 2, 2],
      ['0.5 >> 2', -2, 0],
      ['false', true, false],
      ['\'s\'', -2, 's'],
      ['(x) : ~1 >= -x ^ ~x', 3, 3],
      ['2', true, 2],
      ['(1)', 3, 1],
      ['-1', true, -1],
      ['(-(x)) << 7', 3, 18446744073709552000],
      ['\'s\'', 1, 's'],
      ['1', 1, 1],
      ['(false)', false, false],
      ['(x) : !5', 2, 2],
      ['true', 2, true],
      ['(true)', 0, true],
      ['x', -2, -2],
      ['0.5', false, 0.5],
      ['2', 1, 2],
      ['0.5', true, 0.5],
      ['~1', -2, -2],
      ['-7 ** ~2', 3, -0.0029154518950437317],
      ['~3', 1, -4],
      ['true', 3, true],
      ['\'s\'', 2, 's'],
      ['-1', 2, -1],
      ['false', 1, false],
      ['~5', 0, -6],
      ['1', 1, 1],
      ['(\'s\')', 2, 's'],
      ['7', false, 7],
      ['3', 3, 3],
      ['x', 1, 1],
      ['7', 1, 7],
      ['x', 2, 2],
      ['\'s\'', 1, 's'],
      ['true : !7', 0, true],
      ['7', 1, 7],
      ['-5', false, -5],
      ['2', 3, 2],
      ['-0.5', -2, -0.5],
      ['0.5', false, 0.5],
      ['(1) * ~0.5 , (0.5 <= 2)', 1, [-1, true]],
      ['false', 2, false],
      ['\'s\'', -2, 's'],
      ['(-7 < -2) != 2', 3, true],
      ['0.5', 2, 0.5],
      ['7', 0, 7],
      ['~2 : !5', true, -3],
      ['((x))', 1, 1],
      ['x >> 7 ?? !5 >= 2 % (x) > x', 3, 0],
      ['~x', -2, 1],
      ['-7', 0, -7],
      ['x', 0, 0],
      ['\'s\'', 0, 's'],
      ['!false', 2, true],
      ['~3', 0, -4],
      ['false', 1, false],
      ['1', 3, 1],
      ['~5', 1, -6],
      ['~1', 0, -2],
      ['5', 1, 5],
      ['x', 1, 1],
      ['3 * 3', true, 9],
      ['~(x)', 1, -2],
      ['-x', -2, 2],
      ['x', true, true],
      ['x', 3, 3],
      ['~2', 0, -3],
      ['x', 3, 3],
      ['~0.5 - ~(x)', 0, 0],
      ['!true', 2, false],
      ['(-7 << 3 <= 2 >> (x) ^ 2 | ~2)', 2, false],
      ['x', 0, 0],
      ['-3', 0, -3],
      ['false', 0, false],
      ['false', 1, false],
      ['-7', 1, -7],
      ['((5) : !false == 1 in (x))', true, 5],
      ['-1 ?? -5 < 7', true, -1],
      ['0.5', 0, 0.5],
      ['7 % (2) : x - !false', 0, 1],
      ['(!false , -5)', false, [true, -5]],
      ['((x))', 2, 2],
      ['true', 2, true],
      ['x : !(x) ?? (!1)', true, true],
      ['~x', 1, -2],
      ['1', 0, 1],
      ['~5', 3, -6],
      ['~1', false, -2],
      ['false ? !3 && ~0.5', true, null],
      ['3', false, 3],
      ['(-(x))', -2, 2],
      ['3 - -2 ?? true + (2 || x)', 3, 5],
      ['!true', 1, false],
      ['0.5 : -5', 2, 0.5],
      ['~3', 1, -4],
      ['-(x)', -2, 2],
      ['-5', 2, -5],
      ['~0.5 : false << false >> 3 * \'s\' - \'s\'', -2, -1],
      ['!x', false, true],
      ['(-7)', 0, -7],
      ['\'s\'', -2, 's'],
      ['7 - -0.5', 2, 7.5],
      ['0.5', 0, 0.5],
      ['(x)', 0, 0],
      ['2', false, 2],
      ['2', 2, 2],
      ['x', 1, 1],
      ['x', 2, 2],
      ['3 ?? true ?? x && !(x) >> (x < 3)', -2, 3],
      ['(2)', -2, 2],
      ['5', -2, 5],
      ['((x) : !false)', false, false],
      ['!x', true, false],
      ['3', 3, 3],
      ['~x', 1, -2],
      ['-7 , (x)', 2, [-7, 2]],
      ['-1', -2, -1],
      ['x', true, true],
      ['3', 3, 3],
      ['1', false, 1],
      ['x', -2, -2],
      ['2', -2, 2],
      ['3 % (x) , 1 ** 3 ** !2 + 5', 3, ERR],
      ['\'s\' >> (3 * \'s\' in (2))', false, ERR],
      ['!3', 1, ERR],
      ['(7 & (x) != x) & 1', true, ERR],
      ['-7 >= 0.5 > false - (7) + (x) & 5 && \'s\'', false, ERR],
      ['x & \'s\'', true, ERR],
      ['x >= -2 , -5 ? 1', 1, ERR],
      ['(~1) ? 0.5 , false >= (x) ^ ~\'s\'', true, ERR],
      ['!7', true, ERR],
      ['!1', false, ERR],
      ['!5 | !1 : 3 & 3 >> x ?? 2 && true', true, ERR],
      ['-7 ? !2 ^ false == 7 >> x << x ** 7 : \'s\' <= (x) << 5 <= ~7', -2, ERR],
      ['\'s\' && x', 0, ERR],
      ['-(x)', false, ERR],
      ['!\'s\' <= \'s\' ? -3', 1, ERR],
      ['-x <= 0.5 % x ? (7) in 7 , 0.5 >> ((x)) : 2', true, ERR],
      ['-\'s\' < ~1 % \'s\' + 1 ?? (x) : 3 + (x) , false', 1, ERR],
      ['~(x) == ~true', -2, ERR],
      ['!(x) ? ~false << -(x)', false, ERR],
      ['!\'s\'', 1, ERR],
      ['~\'s\' - !7', 3, ERR],
      ['2 ** (~0.5 - !7)', -2, ERR],
      ['((x) || 2 ?? 7) , -\'s\'', 0, ERR],
      ['!0.5', true, ERR],
      ['!1', 0, ERR],
      ['~true <= -7', true, ERR],
      ['(-\'s\' * (x) + x + -false)', true, ERR],
      ['(7 >= 3 | true ** (x) >= 3 < 2 << false || \'s\')', true, ERR],
      ['(true - 2 : 1 ? -true)', 1, ERR],
      ['((x - 0.5 ? 2))', 0, ERR],
      ['(3 - (x) & ~1 ?? false ? false / 3)', 2, ERR],
      ['~true', 2, ERR],
      ['-\'s\'', true, ERR],
      ['!3', 1, ERR],
      ['(-(x)) - -\'s\' && (7)', 1, ERR],
      ['!true & ~false', 0, ERR],
      ['!x', 2, ERR],
      ['0.5 - x & -3 - ~3 , !0.5', 1, ERR],
      ['(~true) > !3', 0, ERR],
      ['(!2)', 2, ERR],
    ];

    it('gives the Go result for every row', () => {
      expect(rows.length).toBeGreaterThan(300);
      checkRows(rows);
    });
  });

  describe('the built-in graph', () => {
    it('does not know the ids of the reference tables', () => {
      expect(() => convert(1, FROM, C.celsius)).toThrowError(ConversionError);
    });
  });
});
