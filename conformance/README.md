# OpenUI Lang 1.0 conformance

Upstream OpenUI Lang 1.0 conformance cases, run with Vitest against the installed
`@openuidev/lang-core` **1.3.0**:

```sh
npx vitest run test/conformance.test.ts
```

## Provenance

| | |
| --- | --- |
| Source | [`thesysdev/openui`](https://github.com/thesysdev/openui) `spec/fixtures/1.0/` |
| Pinned commit | `fa0fc4132318cb869f4bca0d3193188f71f60fd4` (2026-12-07, "chore: version packages (#1818)", the commit that set `packages/lang-core` to 1.3.0) |
| Fixtures last changed upstream | `06ecd41` (#1277, "spec: OpenUI 1.0 specification"), unchanged since then |
| License | MIT, Copyright (c) 2011-2024 Thesys Inc. Full text in [`LICENSE.openui`](LICENSE.openui) |
| Integrity | [`provenance.json`](provenance.json) lists the sha256 and git blob of all 144 vendored files |

`fixtures/1.0/` is a verbatim copy, unmodified. `node conformance/vendor.mjs --check` downloads
the pinned commit again and exits 1 on any drift. Without `--check`, it vendors the fixtures again
and rewrites `provenance.json`. To move the pin, change `COMMIT` in `vendor.mjs`, run it, then update
the counts in this file and in the test. The test also checks every sha256 and checks that the
installed lang-core version is 1.3.0.

`harness/headless.ts` is upstream's test-only headless driver
(`packages/lang-core/src/runtime/renderer/__tests__/headless.ts` at the pinned commit). The only
change is that it imports from the published `@openuidev/lang-core` and
`@openuidev/lang-core/runtime` entry points.

## What runs (145 tests)

| Block | Tests | What it exercises | Follows upstream |
| --- | --- | --- | --- |
| Provenance | 3 | sha256 of every vendored file, installed version, case counts | (local) |
| Level 1: program + validation | 59 | `createParser`, `createStreamingParser` (streamed and batch), `mergeStatements` (editing), `evaluateRoot`/`evaluate`, error objects, `jsonToOpenUI` roundtrip, `validate`/`parseStructuredRules` | `packages/lang-core/src/__tests__/conformance.test.ts` (ported, same summary and comparison rules) |
| Level 2: interactions | 13 (12 cases + a discovery check) | `createRendererRuntime` through the headless driver: clicks, typing, form fields, `$bindings`, `Set`/`Reset`/`Run`, queries and mutations against a mock tool provider, host `onAction` events, store state, tool-call order | `packages/lang-core/src/runtime/renderer/__tests__/conformance.interactions.test.ts` (ported) |
| Runtime program path | 58 | Each level 1 program case rendered through `createRendererRuntime`. Streaming cases are fed chunk by chunk with `isStreaming: true`, then the stream ends. Compares root, `onError` errors, unresolved, orphans, incomplete, and store state with `expected.json` | **Added by this suite.** Same fixtures and comparison rules, but no upstream runner does this |

The remaining 12 checks replay the interaction cases through the actual console adapter. They call `ui.fill` and `ui.click` and compare state, events, and tool calls.

Cases per area. Numbering gaps such as `editing/004` are upstream: the suite only keeps cases that
the reference implementation passes.

| Area | Cases | With `interactions.json` |
| --- | --- | --- |
| actions | 10 | 9 |
| editing | 5 | 0 |
| entry | 7 | 0 |
| errors | 12 | 0 |
| evaluation | 9 | 0 |
| grammar | 7 | 0 |
| state | 5 (one is the validation case `005-validation-rules`) | 3 |
| streaming | 4 | 0 |
| **Total** | **59** (58 program + 1 validation) | **12** |

Current result: **145/145 pass** on lang-core 1.3.0. As a mutation check, tampered fixture copies
(`OPENUI_FIXTURES=<dir>`) failed each layer that covers them: level 1, level 2, the runtime path, and
validation. Editing one byte of a vendored file fails the provenance test.

## What the checks establish

The 59 upstream cases exercise the language. Twelve include interactions that run through both the reference headless driver and the console adapter. They use the fixture library. The separate console and component tests exercise the shipped component catalog, output formatting, and stream behavior. None of the upstream fixtures judge how a browser paints pixels.

## Deviations from upstream runners, all deliberate

- Fixtures load from `conformance/fixtures/1.0` (upstream: the repo's `spec/fixtures/1.0`).
  `OPENUI_FIXTURES` still overrides the path. When it does, the two provenance tests that depend on
  the pin are skipped.
- One shared test library serves all blocks. It adds `defineFunction` registrations for
  `library.json`'s functions (`@Upper`), which the runtime path needs. Level 1 still passes them
  through the evaluation context, as upstream does. No interaction case calls a function.
- Upstream's `OPENUI_CONFORMANCE_REPORT` JSON report is not ported.
- Level 2 also asserts that the number of host events equals the expected count. Upstream's diff
  already implies this; the extra assertion makes a vacuous pass impossible.
