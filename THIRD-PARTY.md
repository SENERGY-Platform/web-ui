# Third-party components under their own terms

Dependencies whose licence asks for more than the permissive default this
project builds on. Everything not listed here is MIT, Apache-2.0, BSD, ISC or
equivalent and needs no notice beyond the usual attribution.

## @joint/core

| | |
|---|---|
| Version | 4.3.3 |
| Licence | MPL-2.0 (Mozilla Public License 2.0) |
| Source | https://jointjs.com, https://github.com/clientIO/joint |
| Used by | the diagram editor and the flow designer under `src/app/modules/data/` |
| Recorded | 2026-11-12 |

The MPL covers the files of the package itself, not the code that is bundled
beside them. Two things follow for a release:

- The source of the covered files stays available. It is published by the
  project at the address above; nothing is vendored or patched here, so the
  published release of the version named above is that source.
- The notice stays with the distribution. This file is it.

Modifying the package in place would add the obligation to publish those
changes under the MPL as well. Do not patch it inside `node_modules` or vendor
a changed copy without recording it here.

The allowance is configured in `.claude/license-policy.env`, which says why.

## Go standard library (algorithms)

| | |
|---|---|
| Licence | BSD-3-Clause |
| Source | https://go.dev, packages `math` (`Pow`, `Frexp`, `Ldexp`) and `time` (`Parse`) |
| Used by | `src/app/core/converter/expression.ts` (`goPow`, `frexp`, `ldexp`) and `src/app/core/converter/go-time.ts` |
| Recorded | 2026-11-27 |

The converter port reproduces the results of the Go converter bit for bit, so
these functions were rewritten in TypeScript from the behaviour of the Go
functions. They were not copied, but they keep the structure and some names of
the Go code. The notice below is kept for that reason.

```text
Copyright 2009 The Go Authors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google LLC nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Federal state outlines (Natural Earth)

| | |
|---|---|
| Licence | Public domain |
| Source | https://www.naturalearthdata.com, Admin 1 states and provinces at 1:10m |
| Used by | `src/app/core/map/federal-states.json`, read by `src/app/core/map/orthophoto-sources.ts` |
| Recorded | 2026-12-04 |

The outlines of the sixteen German federal states, used to decide which state services a map section touches and
therefore whom to credit. The data was reduced to Germany (`adm0_a3 = DEU`), simplified with Douglas-Peucker at
0.004 degrees and rounded to three decimals, so it is accurate to a few hundred metres and is no basis for anything
that depends on a border. Natural Earth asks for no credit.
