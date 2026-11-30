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

// Local port of the SENERGY converter (github.com/SENERGY-Platform/converter,
// `converter.New().CastWithExtension`): shortest path over the cast graph,
// input cleanup before every hop, extension edges that evaluate a formula.
//
// The graph search is the algorithm of the Go library used there
// (RyanCarrier/dijkstra v1.4.0, ordered linked list): label correcting, with
// negative distances allowed (extensions use them to win over built-in
// paths). Go iterates the arcs of a vertex in map order, so two paths of equal
// distance are chosen at random there; here the arcs are visited in the order
// they were added, built-in edges first, then the extensions in order. The
// priority queue the library uses from 100 vertices on is not reproduced.

import type { ConverterExtension } from '../../modules/metadata/device-types-overview/shared/device-type.model';
import { builtInCasts, CastEdge, CastFunction } from './casts';
import { ConversionError, Expression, isMap, newMap } from './expression';

export { ConversionError } from './expression';
export { CHARACTERISTICS } from './casts';

// ---------------------------------------------------------------------------
// Input cleanup and output

/**
 * Port of the converter's `inputCleanup`: every number becomes a float64, maps
 * and arrays are rebuilt recursively, strings and booleans stay. NaN and
 * infinity have no JSON form and fail, as the JSON round trip of the Go code
 * does.
 */
function cleanup(v: unknown): unknown {
  if (v === null || v === undefined) {
    return null;
  }
  switch (typeof v) {
    case 'string':
    case 'boolean':
      return v;
    case 'bigint':
      return Number(v);
    case 'number':
      if (!Number.isFinite(v)) {
        throw new ConversionError(`cleanup error: unsupported value: ${v}`);
      }
      return v;
    case 'object':
      break;
    default:
      throw new ConversionError(`cleanup error: unsupported type ${typeof v}`);
  }
  if (Array.isArray(v)) {
    return v.map(cleanup);
  }
  if (isMap(v)) {
    const m = newMap();
    for (const key of Object.keys(v)) {
      m[key] = cleanup(v[key]);
    }
    return m;
  }
  throw new ConversionError('cleanup error: unsupported object type');
}

/**
 * The result handed to the caller: Go ints become numbers, maps become plain
 * objects, and a number that is not finite is an error (it has no JSON form).
 */
function toResult(v: unknown): unknown {
  switch (typeof v) {
    case 'bigint':
      return Number(v);
    case 'number':
      if (!Number.isFinite(v)) {
        throw new ConversionError(`conversion result is not a finite number: ${v}`);
      }
      return v;
    case 'object':
      break;
    default:
      return v;
  }
  if (v === null) {
    return null;
  }
  if (Array.isArray(v)) {
    return v.map(toResult);
  }
  return Object.fromEntries(Object.keys(v).map(key => [key, toResult((v as Record<string, unknown>)[key])]));
}

// ---------------------------------------------------------------------------
// Graph

interface Arc {
  readonly distance: number;
  readonly cast: CastFunction;
}

interface QueueEntry {
  readonly node: string;
  readonly distance: number;
}

class Graph {
  private readonly arcs = new Map<string, Map<string, Arc>>();
  private readonly nodes = new Set<string>();
  private readonly paths = new Map<string, string[]>();

  /** Later edges with the same from and to replace earlier ones, as in the Go register. */
  constructor(edges: Iterable<CastEdge>) {
    for (const edge of edges) {
      let from = this.arcs.get(edge.from);
      if (from === undefined) {
        from = new Map();
        this.arcs.set(edge.from, from);
      }
      from.set(edge.to, { distance: edge.distance, cast: edge.cast });
      this.nodes.add(edge.from);
      this.nodes.add(edge.to);
    }
  }

  casts(from: string, to: string): CastFunction[] {
    const path = this.path(from, to);
    const result: CastFunction[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      result.push(this.arcs.get(path[i])!.get(path[i + 1])!.cast);
    }
    return result;
  }

  path(from: string, to: string): string[] {
    if (from === to) {
      return [];
    }
    const key = `${from}\u0000${to}`;
    const cached = this.paths.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const path = this.shortestPath(from, to);
    this.paths.set(key, path);
    return path;
  }

  private shortestPath(from: string, to: string): string[] {
    if (!this.nodes.has(from)) {
      throw new ConversionError(`${from} not found in mapping`);
    }
    if (!this.nodes.has(to)) {
      throw new ConversionError(`${to} not found in mapping`);
    }
    const distance = new Map<string, number>([[from, 0]]);
    const previous = new Map<string, string>();
    let best = Infinity;
    let reached = false;
    // ordered list, smallest distance first; equal distances: newest first
    const queue: QueueEntry[] = [{ node: from, distance: 0 }];
    let steps = 0;
    while (queue.length > 0) {
      if (++steps > 100000) {
        throw new ConversionError(`no conversion path from ${from} to ${to} (cycle)`);
      }
      const current = queue.shift()!;
      if (current.distance >= best || current.distance > (distance.get(current.node) ?? Infinity)) {
        continue;
      }
      for (const [target, arc] of this.arcs.get(current.node) ?? []) {
        const candidate = current.distance + arc.distance;
        if (candidate < (distance.get(target) ?? Infinity)) {
          if (previous.get(current.node) === target && target !== to) {
            throw new ConversionError(`loop in conversion graph: ${current.node} - ${target}`);
          }
          distance.set(target, candidate);
          previous.set(target, current.node);
          if (target === to) {
            reached = true;
            best = candidate;
            continue; // do not push the destination
          }
          this.pushOrdered(queue, { node: target, distance: candidate });
        }
      }
    }
    if (!reached) {
      throw new ConversionError('no path found');
    }
    const path = [to];
    let node = to;
    while (node !== from) {
      node = previous.get(node)!;
      path.push(node);
      if (path.length > this.nodes.size + 1) {
        throw new ConversionError(`cycle in conversion path from ${from} to ${to}`);
      }
    }
    return path.reverse();
  }

  /** The ordered insert of the library's linked list in its "short" mode. */
  private pushOrdered(queue: QueueEntry[], entry: QueueEntry): void {
    if (queue.length === 0 || queue[queue.length - 1].distance < entry.distance) {
      queue.push(entry);
      return;
    }
    let i = 0;
    while (queue[i].distance < entry.distance) {
      if (queue[i].node === entry.node) {
        return; // the same node is already queued with a smaller distance
      }
      i++;
    }
    queue.splice(i, 0, entry);
  }
}

const builtInGraph = new Graph(builtInCasts);

const MAX_CACHED_GRAPHS = 32;
const extendedGraphs = new Map<string, Graph>();

function formulaCast(extension: ConverterExtension): CastFunction {
  let parsed: Expression | undefined;
  return input => {
    try {
      parsed ??= Expression.parse(extension.formula);
    } catch (e) {
      if (e instanceof ConversionError) {
        throw new ConversionError(`unable to parse extension expression (${extension.formula}): ${e.message}`);
      }
      throw e;
    }
    try {
      return parsed.evaluate(new Map<string, unknown>([[extension.placeholder_name, input]]));
    } catch (e) {
      if (e instanceof ConversionError) {
        throw new ConversionError(
          `unable to evaluate extension expression (${extension.formula}) with input (${extension.placeholder_name}): ${e.message}`,
        );
      }
      throw e;
    }
  };
}

function graphFor(extensions: readonly ConverterExtension[]): Graph {
  if (extensions.length === 0) {
    return builtInGraph;
  }
  for (const e of extensions) {
    if (!Number.isSafeInteger(e.distance)) {
      throw new ConversionError(`extension distance is not an integer: ${e.distance}`);
    }
  }
  const key = JSON.stringify(extensions.map(e => [e.from, e.to, e.distance, e.formula, e.placeholder_name]));
  const cached = extendedGraphs.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const graph = new Graph([
    ...builtInCasts,
    ...extensions.map(e => ({ from: e.from, to: e.to, distance: e.distance, cast: formulaCast(e) })),
  ]);
  if (extendedGraphs.size >= MAX_CACHED_GRAPHS) {
    extendedGraphs.delete(extendedGraphs.keys().next().value!);
  }
  extendedGraphs.set(key, graph);
  return graph;
}

// ---------------------------------------------------------------------------
// Public API

/**
 * Converts [value] from characteristic [from] to [to] along the shortest path
 * over the built-in casts plus [extensions] (`concept.conversions`), like the
 * converter service's `CastWithExtension`.
 *
 * [from] equal to [to] returns [value] unchanged, a null or undefined
 * [value] gives null. Throws [ConversionError] when there is no path, a cast
 * or formula fails, or the result holds a number that is not finite.
 *
 * Numbers come back as `number`; the int64 results of Go (timestamps) lose
 * precision above 2^53 on the way. Maps come back as plain objects.
 */
export function convert(
  value: unknown,
  from: string,
  to: string,
  extensions: readonly ConverterExtension[] = [],
): unknown {
  if (from === to) {
    return value;
  }
  if (value === null || value === undefined) {
    return null;
  }
  try {
    let out: unknown = value;
    for (const cast of graphFor(extensions).casts(from, to)) {
      out = cast(cleanup(out));
    }
    return toResult(out);
  } catch (e) {
    if (e instanceof ConversionError) {
      throw e;
    }
    throw new ConversionError(`recovered: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * The characteristics a conversion passes through, [from] and [to] included,
 * or an empty list for [from] equal to [to]. Throws [ConversionError] when
 * there is no path.
 */
export function conversionPath(
  from: string,
  to: string,
  extensions: readonly ConverterExtension[] = [],
): string[] {
  return graphFor(extensions).path(from, to);
}
