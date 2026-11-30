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

// Evaluator for the formula language of SENERGY converter extensions: the
// subset of govaluate (v3) that the converter service uses, plus the custom
// functions of the service.
//
// Own derivation: a hand-written lexer and a recursive-descent parser, one
// method per precedence level, written from the govaluate manual and from
// running the Go service on probe expressions (see expression.spec.ts and
// converter.spec.ts). It follows the structure of the Dart port in the
// OPTIMISE app (same organisation, Apache-2.0), corrected where the Go
// service behaves differently. No govaluate code was taken over.
//
// Values. A number is a float64 ([number]). The integer results of strlen,
// strIndex and atoi are Go ints and stay [bigint]: they fail arithmetic and
// comparison with numbers and are never equal to one, exactly as an int64 next
// to a float64 in govaluate. Strings, booleans, null, arrays and maps
// (`Record<string, unknown>` without prototype) complete the set.
//
// Go behaviour that is reproduced on purpose:
//  * every number literal and every parameter is a float64;
//  * `a ? b : c` is not right-associative: the operators `?`, `:` and `??`
//    share one level and group from the left, so `a ? b : c ? d : e` only
//    works when parenthesised;
//  * `?` yields null for a false condition and `:`/`??` yield the left side
//    unless it is null;
//  * a string literal ends at the first quote character of either kind, a
//    backslash escapes any character;
//  * symbol characters are read greedily, so `x==-1` is a syntax error;
//  * a string literal that matches one of Go's date layouts is not a string
//    but the float64 Unix seconds of that instant;
//  * `()` is null, a missing operand is null, a comma builds an array
//    (`1, 2` and `(1, 2)`), and a call whose argument evaluates to an array
//    spreads it into the arguments;
//  * the bit operators `& | ^ << >> ~` convert through int64 / uint64 with the
//    amd64 conversion of out-of-range floats;
//  * `in` compares with Go's `==` on interface values, which panics (here:
//    throws) for two maps or two slices;
//  * `**` is Go's math.Pow for integer exponents bit for bit and
//    Math.exp/Math.log for the fractional part;
//  * strings are byte strings: lengths and indices count UTF-8 bytes.
//
// Not supported and rejected with a ConversionError instead of being
// evaluated (Go evaluates them):
//  * `=~` and `!~` (RE2 and JavaScript regular expressions differ);
//  * a token after a complete operand with no operator between them, such as
//    `(x) 2` or `f(x) (2)`; Go plans the first operand and ignores the rest;
//  * hexadecimal floating-point input to atof (`0x1p-2`);
//  * substr cutting inside a multi-byte character (Go returns invalid UTF-8,
//    a string that JavaScript cannot hold);
//  * toUpperCase of the few characters whose simple upper-case mapping is a
//    single code point but whose JavaScript mapping is several (for example
//    U+1FB3) keep the character, Go maps it.
//
// Evaluation order, short-circuiting and the wording of type errors follow
// govaluate. Messages are developer-facing English.

import { parseTimeLiteral } from './go-time';

/** Raised for every parse, evaluation or conversion failure. */
export class ConversionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConversionError';
    Object.setPrototypeOf(this, ConversionError.prototype);
  }
}

/** A map value of the language: string keys, no prototype. */
export type GoMap = Record<string, unknown>;

export const newMap = (): GoMap => Object.create(null) as GoMap;

export const isMap = (v: unknown): v is GoMap => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    return false;
  }
  const proto = Object.getPrototypeOf(v);
  return proto === null || proto === Object.prototype;
};

export type ExpressionFunction = (args: unknown[]) => unknown;

// ---------------------------------------------------------------------------
// Go's float64 and int64 conversions

const TWO63 = 9223372036854775808;

/** `int64(f)` as compiled for amd64: truncation, out of range and NaN give the minimum. */
export function goInt64(f: number): bigint {
  if (Number.isNaN(f)) {
    return -(1n << 63n);
  }
  const t = Math.trunc(f);
  if (t >= TWO63 || t < -TWO63) {
    return -(1n << 63n);
  }
  return BigInt(t);
}

/** `uint64(f)` as compiled for amd64. */
export function goUint64(f: number): bigint {
  if (f < TWO63) {
    return BigInt.asUintN(64, goInt64(f));
  }
  const z = goInt64(f - TWO63);
  return BigInt.asUintN(64, z) | (1n << 63n);
}

const utf8 = new TextEncoder();
const utf8Length = (s: string): number => utf8.encode(s).length;

// ---------------------------------------------------------------------------
// Number formatting as Go prints it

/**
 * Shortest round-trip digits and decimal exponent of a finite, positive
 * [d]: `d = D.IGITS * 10^exp`.
 */
function shortestDigits(d: number): [string, number] {
  const parts = d.toExponential().split('e');
  return [parts[0].replace('.', ''), parseInt(parts[1], 10)];
}

function positional(digits: string, decimalPoint: number): string {
  const nd = digits.length;
  if (decimalPoint <= 0) {
    return `0.${'0'.repeat(-decimalPoint)}${digits}`;
  }
  if (decimalPoint >= nd) {
    return digits + '0'.repeat(decimalPoint - nd);
  }
  return `${digits.slice(0, decimalPoint)}.${digits.slice(decimalPoint)}`;
}

function special(d: number): string | null {
  if (Number.isNaN(d)) {
    return 'NaN';
  }
  if (d === Infinity) {
    return '+Inf';
  }
  if (d === -Infinity) {
    return '-Inf';
  }
  if (d === 0) {
    return Object.is(d, -0) ? '-0' : '0';
  }
  return null;
}

/** Go `strconv.FormatFloat(d, 'f', -1, 64)`, used by ntoa. */
export function goFormatPlain(d: number): string {
  const sp = special(d);
  if (sp !== null) {
    return sp;
  }
  const [digits, exp] = shortestDigits(Math.abs(d));
  return (d < 0 ? '-' : '') + positional(digits, exp + 1);
}

/**
 * Go `fmt.Sprint(d)` for a float64 (verb `%v`): shortest digits, exponent
 * form when the decimal exponent is below -4 or at least 6.
 */
export function goFormatValue(d: number): string {
  const sp = special(d);
  if (sp !== null) {
    return sp;
  }
  const [digits, exp] = shortestDigits(Math.abs(d));
  const sign = d < 0 ? '-' : '';
  if (exp < -4 || exp >= 6) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const e = Math.abs(exp).toString().padStart(2, '0');
    return `${sign}${mantissa}e${exp < 0 ? '-' : '+'}${e}`;
  }
  return sign + positional(digits, exp + 1);
}

/** Orders strings by code point, which equals Go's byte-wise UTF-8 order. */
function compareStrings(a: string, b: string): number {
  const ra = a[Symbol.iterator]();
  const rb = b[Symbol.iterator]();
  for (;;) {
    const x = ra.next();
    const y = rb.next();
    if (x.done && y.done) {
      return 0;
    }
    if (x.done) {
      return -1;
    }
    if (y.done) {
      return 1;
    }
    if (x.value !== y.value) {
      return x.value.codePointAt(0)! < y.value.codePointAt(0)! ? -1 : 1;
    }
  }
}

/** Go `fmt.Sprint` of a value as it appears in string concatenation. */
export function goSprint(v: unknown): string {
  if (v === null || v === undefined) {
    return '<nil>';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'boolean') {
    return v ? 'true' : 'false';
  }
  if (typeof v === 'bigint') {
    return v.toString();
  }
  if (typeof v === 'number') {
    return goFormatValue(v);
  }
  if (Array.isArray(v)) {
    return `[${v.map(goSprint).join(' ')}]`;
  }
  if (isMap(v)) {
    const keys = Object.keys(v).sort(compareStrings);
    return `map[${keys.map(k => `${k}:${goSprint(v[k])}`).join(' ')}]`;
  }
  throw new ConversionError(`cannot format value of type ${typeof v}`);
}

/** Go `reflect.DeepEqual` over the value kinds of the language. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === null || b === null) {
    return a === null && b === null;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isMap(a)) {
    if (!isMap(b)) {
      return false;
    }
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) {
      return false;
    }
    return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  // number, bigint, string, boolean: equal only within the same type
  return typeof a === typeof b && a === b;
}

/** Go's `left == right` on two interface values: panics for two maps or two slices. */
function interfaceEqual(a: unknown, b: unknown): boolean {
  if ((Array.isArray(a) && Array.isArray(b)) || (isMap(a) && isMap(b))) {
    throw new ConversionError('recovered panic: runtime error: comparing uncomparable type');
  }
  if (a === null || b === null) {
    return a === null && b === null;
  }
  return typeof a === typeof b && a === b;
}

// ---------------------------------------------------------------------------
// math.Pow as Go computes it. Provenance: the algorithm of `math.Pow`,
// `math.Frexp` and `math.Ldexp` of the Go standard library (BSD-3-Clause, The
// Go Authors), reimplemented from its behaviour; it keeps the structure and
// the names of the Go code. The BSD-3-Clause notice of the Go standard library
// is in THIRD-PARTY.md.

function frexp(f: number): [number, number] {
  if (f === 0 || !Number.isFinite(f)) {
    return [f, 0];
  }
  let x = f;
  let exp = 0;
  if (Math.abs(x) < 2.2250738585072014e-308) {
    x *= 4503599627370496; // 2^52
    exp = -52;
  }
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  let bits = view.getBigUint64(0);
  exp += Number((bits >> 52n) & 0x7ffn) - 1022;
  bits &= ~(0x7ffn << 52n);
  bits |= 1022n << 52n;
  view.setBigUint64(0, bits);
  return [view.getFloat64(0), exp];
}

function ldexp(frac: number, expIn: number): number {
  if (frac === 0 || !Number.isFinite(frac)) {
    return frac;
  }
  let f = frac;
  let exp = expIn;
  if (Math.abs(f) < 2.2250738585072014e-308) {
    f *= 4503599627370496;
    exp -= 52;
  }
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, f);
  let bits = view.getBigUint64(0);
  exp += Number((bits >> 52n) & 0x7ffn) - 1023;
  if (exp < -1075) {
    return frac < 0 ? -0 : 0;
  }
  if (exp > 1023) {
    return frac < 0 ? -Infinity : Infinity;
  }
  let m = 1;
  if (exp < -1022) {
    exp += 53;
    m = 1 / 9007199254740992; // 2^-53
  }
  bits &= ~(0x7ffn << 52n);
  bits |= BigInt(exp + 1023) << 52n;
  view.setBigUint64(0, bits);
  return m * view.getFloat64(0);
}

function isOddInt(x: number): boolean {
  if (Math.abs(x) >= 9007199254740992) {
    return false;
  }
  return Number.isInteger(x) && Math.abs(x) % 2 === 1;
}

/** Go's `math.Pow`. The fractional part of the exponent goes through Math.exp and Math.log. */
export function goPow(x: number, y: number): number {
  if (y === 0 || x === 1) {
    return 1;
  }
  if (y === 1) {
    return x;
  }
  if (Number.isNaN(x) || Number.isNaN(y)) {
    return NaN;
  }
  if (x === 0) {
    if (y < 0) {
      return Object.is(x, -0) && isOddInt(y) ? -Infinity : Infinity;
    }
    return Object.is(x, -0) && isOddInt(y) ? x : 0;
  }
  if (!Number.isFinite(y)) {
    if (x === -1) {
      return 1;
    }
    return (Math.abs(x) < 1) === (y > 0) ? 0 : Infinity;
  }
  if (!Number.isFinite(x)) {
    if (x === -Infinity) {
      return goPow(1 / x, -y);
    }
    return y < 0 ? 0 : Infinity;
  }
  if (y === 0.5) {
    return Math.sqrt(x);
  }
  if (y === -0.5) {
    return 1 / Math.sqrt(x);
  }
  const ay = Math.abs(y);
  let yi = Math.trunc(ay);
  let yf = ay - yi;
  if (yf !== 0 && x < 0) {
    return NaN;
  }
  if (yi >= TWO63) {
    if (x === -1) {
      return 1;
    }
    return (Math.abs(x) < 1) === (y > 0) ? 0 : Infinity;
  }
  let a1 = 1;
  let ae = 0;
  if (yf !== 0) {
    if (yf > 0.5) {
      yf--;
      yi++;
    }
    a1 = Math.exp(yf * Math.log(x));
  }
  let [x1, xe] = frexp(x);
  for (let i = BigInt(yi); i !== 0n; i >>= 1n) {
    if (xe < -(1 << 12) || 1 << 12 < xe) {
      ae += xe;
      break;
    }
    if ((i & 1n) === 1n) {
      a1 *= x1;
      ae += xe;
    }
    x1 *= x1;
    xe <<= 1;
    if (x1 < 0.5) {
      x1 += x1;
      xe--;
    }
  }
  if (y < 0) {
    a1 = 1 / a1;
    ae = -ae;
  }
  return ldexp(a1, ae);
}

// ---------------------------------------------------------------------------
// Tokens and lexer

type Kind =
  | 'prefix'
  | 'numeric'
  | 'boolean'
  | 'string'
  | 'time'
  | 'variable'
  | 'function'
  | 'separator'
  | 'comparator'
  | 'logical'
  | 'modifier'
  | 'clause'
  | 'clauseClose'
  | 'ternary';

interface Token {
  kind: Kind;
  value: string | number | boolean;
}

const AFTER_VALUE: readonly Kind[] = ['modifier', 'comparator', 'logical', 'clauseClose', 'ternary', 'separator'];

/**
 * Token kinds that may follow a token of the given kind (null = start), as in
 * govaluate. A value or a clause after a closing parenthesis is left out: Go
 * allows it and ignores what follows.
 */
const VALID_NEXT: ReadonlyMap<Kind | null, readonly Kind[]> = new Map<Kind | null, readonly Kind[]>([
  [null, ['prefix', 'numeric', 'boolean', 'variable', 'function', 'string', 'time', 'clause']],
  [
    'clause',
    ['prefix', 'numeric', 'boolean', 'variable', 'function', 'string', 'time', 'clause', 'clauseClose'],
  ],
  ['clauseClose', ['comparator', 'modifier', 'clauseClose', 'logical', 'ternary', 'separator']],
  ['numeric', AFTER_VALUE],
  ['boolean', AFTER_VALUE],
  ['string', AFTER_VALUE],
  ['variable', AFTER_VALUE],
  ['time', ['modifier', 'comparator', 'logical', 'clauseClose', 'separator']],
  ['modifier', ['prefix', 'numeric', 'variable', 'function', 'string', 'boolean', 'clause', 'clauseClose']],
  [
    'comparator',
    ['prefix', 'numeric', 'boolean', 'variable', 'function', 'string', 'time', 'clause', 'clauseClose'],
  ],
  [
    'logical',
    ['prefix', 'numeric', 'boolean', 'variable', 'function', 'string', 'time', 'clause', 'clauseClose'],
  ],
  ['prefix', ['numeric', 'boolean', 'variable', 'function', 'clause', 'clauseClose']],
  ['ternary', ['prefix', 'numeric', 'boolean', 'string', 'time', 'variable', 'function', 'clause', 'separator']],
  ['function', ['clause']],
  ['separator', ['prefix', 'numeric', 'boolean', 'string', 'time', 'variable', 'function', 'clause']],
]);

/** Kinds after which an expression may end. */
const ENDS_EXPRESSION: readonly Kind[] = ['clauseClose', 'numeric', 'boolean', 'string', 'time', 'variable'];

const PREFIX_SYMBOLS = ['-', '!', '~'];
const MODIFIER_SYMBOLS = ['+', '-', '*', '/', '%', '**', '&', '|', '^', '>>', '<<'];
const LOGICAL_SYMBOLS = ['&&', '||'];
const COMPARATOR_SYMBOLS = ['==', '!=', '>', '>=', '<', '<=', '=~', '!~'];
const UNSUPPORTED_COMPARATORS = ['=~', '!~'];
const TERNARY_SYMBOLS = ['?', ':', '??'];

const GO_SPACES = new Set<number>([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);
const isSpace = (c: number): boolean => GO_SPACES.has(c) || (c >= 0x2000 && c <= 0x200a);
const LETTER = /^\p{L}$/u;
const DIGIT = /^\p{Nd}$/u;
const isLetter = (c: number): boolean => LETTER.test(String.fromCodePoint(c));
const isDigit = (c: number): boolean => DIGIT.test(String.fromCodePoint(c));
const isQuote = (c: number): boolean => c === 0x27 || c === 0x22;
const isNumericChar = (c: number): boolean => isDigit(c) || c === 0x2e;
const isVariableChar = (c: number): boolean => isLetter(c) || isDigit(c) || c === 0x5f;
const isSymbolChar = (c: number): boolean => !(isDigit(c) || isLetter(c) || c === 0x28 || c === 0x29 || isQuote(c));
const NUMBER = /^(?:\d+\.?\d*|\.\d+)$/;

class Lexer {
  private readonly chars: number[];
  private pos = 0;

  constructor(source: string) {
    this.chars = Array.from(source, ch => ch.codePointAt(0)!);
  }

  private get canRead(): boolean {
    return this.pos < this.chars.length;
  }

  private read(): number {
    if (this.pos >= this.chars.length) {
      throw new ConversionError('unexpected end of expression');
    }
    return this.chars[this.pos++];
  }

  /**
   * Reads while [condition] holds. Returns the text and whether the read
   * stopped on the condition or on whitespace (false: end of input).
   */
  private readUntilFalse(
    includeWhitespace: boolean,
    breakWhitespace: boolean,
    condition: (c: number) => boolean,
  ): [string, boolean] {
    let buffer = '';
    let stopped = false;
    while (this.canRead) {
      let c = this.read();
      if (c === 0x5c) {
        // a backslash escapes the next character, whatever it is
        c = this.read();
        buffer += String.fromCodePoint(c);
        continue;
      }
      if (isSpace(c)) {
        if (breakWhitespace && buffer.length > 0) {
          stopped = true;
          break;
        }
        if (!includeWhitespace) {
          continue;
        }
      }
      if (condition(c)) {
        buffer += String.fromCodePoint(c);
      } else {
        stopped = true;
        this.pos--;
        break;
      }
    }
    return [buffer, stopped];
  }

  private readToken(condition: (c: number) => boolean): string {
    this.pos--;
    return this.readUntilFalse(false, true, condition)[0];
  }

  next(state: Kind | null, functions: ReadonlySet<string>): Token | null {
    while (this.canRead) {
      const c = this.read();
      if (isSpace(c)) {
        continue;
      }
      if (isNumericChar(c)) {
        const text = this.readToken(isNumericChar);
        if (!NUMBER.test(text)) {
          throw new ConversionError(`unable to parse numeric value '${text}' to float64`);
        }
        return { kind: 'numeric', value: Number(text) };
      }
      if (c === 0x2c) {
        return { kind: 'separator', value: ',' };
      }
      if (c === 0x5b) {
        const [name, closed] = this.readUntilFalse(true, false, x => x !== 0x5d);
        if (!closed) {
          throw new ConversionError('unclosed parameter bracket');
        }
        this.pos++;
        return { kind: 'variable', value: name };
      }
      if (isLetter(c)) {
        const name = this.readToken(isVariableChar);
        if (functions.has(name)) {
          return { kind: 'function', value: name };
        }
        if (name === 'true') {
          return { kind: 'boolean', value: true };
        }
        if (name === 'false') {
          return { kind: 'boolean', value: false };
        }
        if (name === 'in' || name === 'IN') {
          return { kind: 'comparator', value: 'in' };
        }
        return { kind: 'variable', value: name };
      }
      if (isQuote(c)) {
        const [text, closed] = this.readUntilFalse(true, false, x => !isQuote(x));
        if (!closed) {
          throw new ConversionError('unclosed string literal');
        }
        this.pos++;
        const time = parseTimeLiteral(text);
        if (time !== null) {
          return { kind: 'time', value: time };
        }
        return { kind: 'string', value: text };
      }
      if (c === 0x28) {
        return { kind: 'clause', value: '(' };
      }
      if (c === 0x29) {
        return { kind: 'clauseClose', value: ')' };
      }
      const symbol = this.readToken(isSymbolChar);
      if ((VALID_NEXT.get(state) ?? []).includes('prefix') && PREFIX_SYMBOLS.includes(symbol)) {
        return { kind: 'prefix', value: symbol };
      }
      if (MODIFIER_SYMBOLS.includes(symbol)) {
        return { kind: 'modifier', value: symbol };
      }
      if (LOGICAL_SYMBOLS.includes(symbol)) {
        return { kind: 'logical', value: symbol };
      }
      if (COMPARATOR_SYMBOLS.includes(symbol)) {
        if (UNSUPPORTED_COMPARATORS.includes(symbol)) {
          throw new ConversionError(`unsupported operator '${symbol}'`);
        }
        return { kind: 'comparator', value: symbol };
      }
      if (TERNARY_SYMBOLS.includes(symbol)) {
        return { kind: 'ternary', value: symbol };
      }
      throw new ConversionError(`invalid token: '${symbol}'`);
    }
    return null;
  }
}

function tokenize(formula: string): Token[] {
  const lexer = new Lexer(formula);
  const tokens: Token[] = [];
  let state: Kind | null = null;
  for (;;) {
    const token = lexer.next(state, FUNCTION_NAMES);
    if (token === null) {
      break;
    }
    state = token.kind;
    tokens.push(token);
  }
  return tokens;
}

function checkBalance(tokens: readonly Token[]): void {
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'clause') {
      depth++;
    }
    if (token.kind === 'clauseClose') {
      depth--;
    }
  }
  if (depth !== 0) {
    throw new ConversionError('unbalanced parenthesis');
  }
}

function checkSyntax(tokens: readonly Token[]): void {
  let state: Kind | null = null;
  let last: Token | null = null;
  for (const token of tokens) {
    if (!(VALID_NEXT.get(state) ?? []).includes(token.kind)) {
      if (last !== null && last.kind === 'variable' && token.kind === 'clause') {
        throw new ConversionError(`undefined function ${last.value}`);
      }
      throw new ConversionError(
        `cannot transition token types from ${state ?? 'start'} [${last?.value}] to ${token.kind} [${token.value}]`,
      );
    }
    state = token.kind;
    last = token;
  }
  if (state === null || !ENDS_EXPRESSION.includes(state)) {
    throw new ConversionError('unexpected end of expression');
  }
}

// ---------------------------------------------------------------------------
// Evaluation

type Env = ReadonlyMap<string, unknown>;
type Node = (env: Env) => unknown;

const isNumber = (v: unknown): v is number => typeof v === 'number';

/**
 * The type of a value as Go names it. Errors name the type and not the value:
 * values are device readings, and the message may end up in a log.
 */
function describeType(v: unknown): string {
  if (v === null || v === undefined) {
    return 'nil';
  }
  switch (typeof v) {
    case 'number':
      return 'float64';
    case 'bigint':
      return 'int';
    case 'string':
      return 'string';
    case 'boolean':
      return 'bool';
    default:
      return Array.isArray(v) ? 'array' : 'map';
  }
}

const prefixError = (v: unknown, op: string): ConversionError =>
  new ConversionError(`Value of type ${describeType(v)} cannot be used with the prefix '${op}'`);
const modifierError = (v: unknown, op: string): ConversionError =>
  new ConversionError(`Value of type ${describeType(v)} cannot be used with the modifier '${op}', it is not a number`);
const comparatorError = (v: unknown, op: string): ConversionError =>
  new ConversionError(`Value of type ${describeType(v)} cannot be used with the comparator '${op}', it is not a number`);
const logicalError = (v: unknown, op: string): ConversionError =>
  new ConversionError(`Value of type ${describeType(v)} cannot be used with the logical operator '${op}', it is not a bool`);
const ternaryError = (v: unknown, op: string): ConversionError =>
  new ConversionError(`Value of type ${describeType(v)} cannot be used with the ternary operator '${op}', it is not a bool`);

const NIL: Node = () => null;

function literal(value: unknown): Node {
  return () => value;
}

function variable(name: string): Node {
  return env => {
    if (!env.has(name)) {
      throw new ConversionError(`No parameter '${name}' found.`);
    }
    const value = env.get(name);
    // govaluate converts fixed-point parameters to float64; a missing value is nil
    if (value === undefined) {
      return null;
    }
    return typeof value === 'bigint' ? Number(value) : value;
  };
}

function call(name: string, inner: Node | null): Node {
  return env => {
    const value = inner === null ? null : inner(env);
    let args: unknown[];
    if (value === null) {
      args = [];
    } else if (Array.isArray(value)) {
      args = value;
    } else {
      args = [value];
    }
    return FUNCTIONS[name](args);
  };
}

function unary(op: string, operand: Node): Node {
  return env => {
    const v = operand(env);
    if (op === '-') {
      if (!isNumber(v)) {
        throw prefixError(v, op);
      }
      return -v;
    }
    if (op === '!') {
      if (typeof v !== 'boolean') {
        throw prefixError(v, op);
      }
      return !v;
    }
    if (!isNumber(v)) {
      throw prefixError(v, op);
    }
    return Number(BigInt.asIntN(64, ~goInt64(v)));
  };
}

function bitwise(op: string, l: number, r: number): number {
  switch (op) {
    case '&':
      return Number(BigInt.asIntN(64, goInt64(l) & goInt64(r)));
    case '|':
      return Number(BigInt.asIntN(64, goInt64(l) | goInt64(r)));
    case '^':
      return Number(BigInt.asIntN(64, goInt64(l) ^ goInt64(r)));
    case '<<': {
      const count = goUint64(r);
      return Number(count >= 64n ? 0n : BigInt.asUintN(64, goUint64(l) << count));
    }
    default: {
      const count = goUint64(r);
      return Number(count >= 64n ? 0n : goUint64(l) >> count);
    }
  }
}

function binary(op: string, left: Node, right: Node): Node {
  switch (op) {
    case '&&':
    case '||':
      return env => {
        const l = left(env);
        // short-circuit like govaluate: only a bool on the left skips the right side
        if (op === '&&' && l === false) {
          return false;
        }
        if (op === '||' && l === true) {
          return true;
        }
        const r = right(env);
        if (typeof l !== 'boolean') {
          throw logicalError(l, op);
        }
        if (typeof r !== 'boolean') {
          throw logicalError(r, op);
        }
        return op === '&&' ? l && r : l || r;
      };
    case '==':
      return env => deepEqual(left(env), right(env));
    case '!=':
      return env => !deepEqual(left(env), right(env));
    case '<':
    case '<=':
    case '>':
    case '>=':
      return env => {
        const l = left(env);
        const r = right(env);
        let order: number;
        if (isNumber(l) && isNumber(r)) {
          switch (op) {
            case '<':
              return l < r;
            case '<=':
              return l <= r;
            case '>':
              return l > r;
            default:
              return l >= r;
          }
        } else if (typeof l === 'string' && typeof r === 'string') {
          order = compareStrings(l, r);
        } else {
          throw comparatorError(l, op);
        }
        switch (op) {
          case '<':
            return order < 0;
          case '<=':
            return order <= 0;
          case '>':
            return order > 0;
          default:
            return order >= 0;
        }
      };
    case 'in':
      return env => {
        const l = left(env);
        const r = right(env);
        if (!Array.isArray(r)) {
          throw comparatorError(r, op);
        }
        return r.some(value => interfaceEqual(l, value));
      };
    case '+':
      return env => {
        const l = left(env);
        const r = right(env);
        if (isNumber(l) && isNumber(r)) {
          return l + r;
        }
        if (typeof l === 'string' || typeof r === 'string') {
          return goSprint(l) + goSprint(r);
        }
        throw modifierError(l, op);
      };
    default:
      return env => {
        const l = left(env);
        const r = right(env);
        if (!isNumber(l)) {
          throw modifierError(l, op);
        }
        if (!isNumber(r)) {
          throw modifierError(r, op);
        }
        switch (op) {
          case '-':
            return l - r;
          case '*':
            return l * r;
          case '/':
            return l / r;
          case '%':
            return l % r;
          case '**':
            return goPow(l, r);
          default:
            return bitwise(op, l, r);
        }
      };
  }
}

/**
 * One of `?`, `:` and `??` with the semantics of the Go stages: `?` yields
 * its right side for a true condition and null for false (a non-bool
 * condition is an error), `:` and `??` yield the left side unless it is
 * null. Chained they group from the left.
 */
function ternary(op: string, left: Node, right: Node): Node {
  return env => {
    const l = left(env);
    if (op === '?') {
      if (l === false) {
        return null;
      }
      const r = right(env);
      if (typeof l !== 'boolean') {
        throw ternaryError(l, op);
      }
      return r;
    }
    if (l !== null) {
      return l;
    }
    return right(env);
  };
}

function separator(left: Node, right: Node): Node {
  return env => {
    const l = left(env);
    const r = right(env);
    return Array.isArray(l) ? [...l, r] : [l, r];
  };
}

// ---------------------------------------------------------------------------
// Parser: one method per precedence level, lowest binding first.

const BITWISE = ['&', '|', '^'];
const SHIFT = ['<<', '>>'];

class Parser {
  private pos = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  private peekIs(kind: Kind, symbols?: readonly string[]): boolean {
    const t = this.tokens[this.pos];
    return t !== undefined && t.kind === kind && (symbols === undefined || symbols.includes(t.value as string));
  }

  parseAll(): Node {
    const node = this.separator();
    if (this.pos !== this.tokens.length) {
      throw new ConversionError(`unexpected token '${this.tokens[this.pos].value}'`);
    }
    return node;
  }

  private separator(): Node {
    let node = this.ternary();
    while (this.peekIs('separator')) {
      this.pos++;
      node = separator(node, this.ternary());
    }
    return node;
  }

  private ternary(): Node {
    let node = this.or();
    while (this.peekIs('ternary')) {
      const op = this.tokens[this.pos++].value as string;
      node = ternary(op, node, this.or());
    }
    return node;
  }

  private or(): Node {
    let node = this.and();
    while (this.peekIs('logical', ['||'])) {
      this.pos++;
      node = binary('||', node, this.and());
    }
    return node;
  }

  private and(): Node {
    let node = this.comparison();
    while (this.peekIs('logical', ['&&'])) {
      this.pos++;
      node = binary('&&', node, this.comparison());
    }
    return node;
  }

  private comparison(): Node {
    let node = this.bitwise();
    while (this.peekIs('comparator')) {
      const op = this.tokens[this.pos++].value as string;
      node = binary(op, node, this.bitwise());
    }
    return node;
  }

  private bitwise(): Node {
    let node = this.shift();
    while (this.peekIs('modifier', BITWISE)) {
      const op = this.tokens[this.pos++].value as string;
      node = binary(op, node, this.shift());
    }
    return node;
  }

  private shift(): Node {
    let node = this.additive();
    while (this.peekIs('modifier', SHIFT)) {
      const op = this.tokens[this.pos++].value as string;
      node = binary(op, node, this.additive());
    }
    return node;
  }

  private additive(): Node {
    let node = this.multiplicative();
    while (this.peekIs('modifier', ['+', '-'])) {
      const op = this.tokens[this.pos++].value as string;
      node = binary(op, node, this.multiplicative());
    }
    return node;
  }

  private multiplicative(): Node {
    let node = this.exponent();
    while (this.peekIs('modifier', ['*', '/', '%'])) {
      const op = this.tokens[this.pos++].value as string;
      node = binary(op, node, this.exponent());
    }
    return node;
  }

  private exponent(): Node {
    let node = this.unary();
    while (this.peekIs('modifier', ['**'])) {
      this.pos++;
      node = binary('**', node, this.unary());
    }
    return node;
  }

  private unary(): Node {
    if (this.peekIs('prefix')) {
      const op = this.tokens[this.pos++].value as string;
      return unary(op, this.primary());
    }
    return this.primary();
  }

  private primary(): Node {
    const t = this.tokens[this.pos];
    if (t === undefined) {
      return NIL;
    }
    switch (t.kind) {
      case 'numeric':
      case 'string':
      case 'boolean':
      case 'time':
        this.pos++;
        return literal(t.value);
      case 'variable':
        this.pos++;
        return variable(t.value as string);
      case 'clause': {
        this.pos++;
        if (this.peekIs('clauseClose')) {
          this.pos++;
          return NIL;
        }
        const inner = this.separator();
        this.expectClose();
        return inner;
      }
      case 'function': {
        this.pos++;
        this.pos++; // the clause that the syntax check guarantees
        let inner: Node | null = null;
        if (!this.peekIs('clauseClose')) {
          inner = this.separator();
        }
        this.expectClose();
        return call(t.value as string, inner);
      }
      case 'clauseClose':
        // a missing operand: Go plans no stage and uses nil
        return NIL;
      default:
        throw new ConversionError(`unexpected token '${t.value}'`);
    }
  }

  private expectClose(): void {
    if (!this.peekIs('clauseClose')) {
      throw new ConversionError('unexpected token after a complete operand');
    }
    this.pos++;
  }
}

/** A parsed formula. Parse once, evaluate with different parameters. */
export class Expression {
  private constructor(private readonly root: Node) {}

  /** Parses [formula]. Throws [ConversionError] on a syntax error or on unsupported syntax. */
  static parse(formula: string): Expression {
    const tokens = tokenize(formula);
    checkBalance(tokens);
    checkSyntax(tokens);
    return new Expression(new Parser(tokens).parseAll());
  }

  /** Evaluates the formula. [parameters] maps identifier to value. */
  evaluate(parameters: ReadonlyMap<string, unknown>): unknown {
    return this.root(parameters);
  }
}

// ---------------------------------------------------------------------------
// Custom functions. Strings are byte strings on the Go side: indices and
// lengths count UTF-8 bytes.

const argError = (fn: string, message: string): ConversionError => new ConversionError(`${fn}: ${message}`);

function arity(fn: string, args: unknown[], n: number): void {
  if (args.length !== n) {
    throw argError(fn, `expect exactly ${n} argument${n === 1 ? '' : 's'}`);
  }
}

function stringArg(fn: string, args: unknown[], i: number): string {
  const v = args[i];
  if (typeof v === 'string') {
    return v;
  }
  throw argError(fn, `expect argument ${i + 1} to be a string`);
}

/** Go's `getInt`: an int64 or a float64 truncated. */
function intArg(fn: string, args: unknown[], i: number): bigint {
  const v = args[i];
  if (typeof v === 'bigint') {
    return v;
  }
  if (typeof v === 'number') {
    return goInt64(v);
  }
  throw argError(fn, `expect argument ${i + 1} to be a number`);
}

/** Go's `ensureMap`: a map, or null as an empty map. */
function mapArg(fn: string, v: unknown): GoMap {
  if (v === null) {
    return newMap();
  }
  if (isMap(v)) {
    const copy = newMap();
    for (const k of Object.keys(v)) {
      copy[k] = v[k];
    }
    return copy;
  }
  throw argError(fn, 'expect argument 1 to be a map[string]interface{}');
}

/** Go maps case rune by rune; a rune whose JavaScript mapping is longer than one code point stays. */
function mapCase(s: string, mapper: (c: string) => string, exceptions: ReadonlyMap<string, string>): string {
  let out = '';
  for (const ch of s) {
    const exception = exceptions.get(ch);
    if (exception !== undefined) {
      out += exception;
      continue;
    }
    const mapped = mapper(ch);
    out += Array.from(mapped).length === 1 ? mapped : ch;
  }
  return out;
}

const UPPER_EXCEPTIONS = new Map<string, string>();
// U+0130 has the simple lower-case mapping 'i' in Go; JavaScript gives "i" + U+0307.
const LOWER_EXCEPTIONS = new Map<string, string>([['İ', 'i']]);

const INT_RE = /^[+-]?\d+$/;
const FLOAT_RE = /^[+-]?(?:\d+(?:_\d+)*\.?(?:\d+(?:_\d+)*)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?$/;
const INF_RE = /^[+-]?(?:inf|infinity)$/i;
const HEX_FLOAT_RE = /^[+-]?0[xX]/;

function parseGoInt(fn: string, s: string): bigint {
  if (!INT_RE.test(s)) {
    throw argError(fn, 'parsing the argument: invalid syntax');
  }
  const value = BigInt(s);
  if (value > 9223372036854775807n || value < -9223372036854775808n) {
    throw argError(fn, 'parsing the argument: value out of range');
  }
  return value;
}

function parseGoFloat(fn: string, s: string): number {
  if (INF_RE.test(s)) {
    return s.startsWith('-') ? -Infinity : Infinity;
  }
  if (s.toLowerCase() === 'nan') {
    return NaN;
  }
  if (HEX_FLOAT_RE.test(s)) {
    throw argError(fn, 'parsing the argument: hexadecimal floating-point numbers are not supported');
  }
  if (!FLOAT_RE.test(s)) {
    throw argError(fn, 'parsing the argument: invalid syntax');
  }
  const value = Number(s.replace(/_/g, ''));
  if (!Number.isFinite(value)) {
    throw argError(fn, 'parsing the argument: value out of range');
  }
  return value;
}

/** The custom functions of the converter service, by name. */
export const FUNCTIONS: Readonly<Record<string, ExpressionFunction>> = {
  substr: args => {
    arity('substr', args, 3);
    const bytes = utf8.encode(stringArg('substr', args, 0));
    const from = intArg('substr', args, 1);
    const to = intArg('substr', args, 2);
    if (from < 0n || to < from || to > BigInt(bytes.length)) {
      throw argError('substr', 'catch panic runtime error: slice bounds out of range');
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(Number(from), Number(to)));
    } catch {
      throw argError('substr', 'the slice cuts a multi-byte character');
    }
  },
  replace: args => {
    arity('replace', args, 3);
    const s = stringArg('replace', args, 0);
    const oldText = stringArg('replace', args, 1);
    const newText = stringArg('replace', args, 2);
    if (oldText === '') {
      // Go inserts before every rune and at the end
      return newText + Array.from(s, ch => ch + newText).join('');
    }
    return s.split(oldText).join(newText);
  },
  trimSuffix: args => {
    arity('trimSuffix', args, 2);
    const s = stringArg('trimSuffix', args, 0);
    const suffix = stringArg('trimSuffix', args, 1);
    return suffix !== '' && s.endsWith(suffix) ? s.slice(0, s.length - suffix.length) : s;
  },
  trimPrefix: args => {
    arity('trimPrefix', args, 2);
    const s = stringArg('trimPrefix', args, 0);
    const prefix = stringArg('trimPrefix', args, 1);
    return prefix !== '' && s.startsWith(prefix) ? s.slice(prefix.length) : s;
  },
  strIndex: args => {
    arity('strIndex', args, 2);
    const s = stringArg('strIndex', args, 0);
    const sub = stringArg('strIndex', args, 1);
    const index = s.indexOf(sub);
    return index < 0 ? -1n : BigInt(utf8Length(s.slice(0, index)));
  },
  strlen: args => {
    arity('strlen', args, 1);
    return BigInt(utf8Length(stringArg('strlen', args, 0)));
  },
  toUpperCase: args => {
    arity('toUpperCase', args, 1);
    return mapCase(stringArg('toUpperCase', args, 0), c => c.toUpperCase(), UPPER_EXCEPTIONS);
  },
  toLowerCase: args => {
    arity('toLowerCase', args, 1);
    return mapCase(stringArg('toLowerCase', args, 0), c => c.toLowerCase(), LOWER_EXCEPTIONS);
  },
  atoi: args => {
    arity('atoi', args, 1);
    return parseGoInt('atoi', stringArg('atoi', args, 0));
  },
  atof: args => {
    arity('atof', args, 1);
    return parseGoFloat('atof', stringArg('atof', args, 0));
  },
  mapSet: args => {
    arity('mapSet', args, 3);
    const m = mapArg('mapSet', args[0]);
    m[stringArg('mapSet', args, 1)] = args[2];
    return m;
  },
  mapGet: args => {
    arity('mapGet', args, 2);
    const m = mapArg('mapGet', args[0]);
    const key = stringArg('mapGet', args, 1);
    if (!Object.prototype.hasOwnProperty.call(m, key)) {
      throw argError('mapGet', 'key not found');
    }
    return m[key];
  },
  mapDelete: args => {
    arity('mapDelete', args, 2);
    const m = mapArg('mapDelete', args[0]);
    delete m[stringArg('mapDelete', args, 1)];
    return m;
  },
  ntoa: args => {
    arity('ntoa', args, 1);
    const v = args[0];
    if (typeof v === 'bigint') {
      return v.toString();
    }
    if (typeof v === 'number') {
      return goFormatPlain(v);
    }
    throw argError('ntoa', 'expect argument 1 to have one of the following types: int, int16, int32, int64, float32, float64');
  },
};

const FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(FUNCTIONS));
