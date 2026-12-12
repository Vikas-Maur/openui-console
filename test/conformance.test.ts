// OpenUI Lang 1.0 conformance suite, run against the installed @openuidev/lang-core 1.3.0.
//
// Fixtures: conformance/fixtures/1.0, vendored verbatim from thesysdev/openui spec/fixtures/1.0 at
// the commit pinned in conformance/provenance.json (MIT, conformance/LICENSE.openui).
// See conformance/README.md for scope and counts.
//
//  1. Provenance: every vendored file matches its pinned sha256, the installed package is 1.3.0.
//  2. Level 1 (program + validation): a port of upstream
//     packages/lang-core/src/__tests__/conformance.test.ts (parser, streaming parser, editing
//     merge, evaluation, errors, validation rules).
//  3. Level 2 (interactions): a port of upstream
//     packages/lang-core/src/runtime/renderer/__tests__/conformance.interactions.test.ts, driving
//     createRendererRuntime through the upstream headless driver (conformance/harness/headless.ts).
//  4. Runtime program path (this suite's addition, same fixtures and comparison rules): every
//     level 1 program case rendered through createRendererRuntime, streaming cases chunk by chunk.
//
// OPENUI_FIXTURES points the runners at another fixture folder (as upstream); the provenance
// checks are then skipped.
import { createConsoleUI } from '../src/index'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { describe, expect, it } from 'vitest'
import * as z from 'zod/v4'
import {
  createLibrary,
  createParser,
  createStore,
  createStreamingParser,
  defineAction,
  defineComponent,
  defineFunction,
  evaluate,
  evaluateRoot,
  jsonToOpenUI,
  markReactive,
  mergeStatements,
  parseStructuredRules,
  resolveStateField,
  validate,
  type ActionEvent,
  type ElementNode,
  type EvaluationContext,
  type Library,
  type LibraryJSONSchema,
  type OpenUIError,
  type ParseResult,
} from '@openuidev/lang-core'
import type { RendererView } from '@openuidev/lang-core/runtime'
import { createHeadlessRenderer } from '../conformance/harness/headless'

type Dict = Record<string, unknown>
type Params = { properties?: Dict }
type Call = { description?: string; params: Params }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONFORMANCE_DIR = path.join(ROOT, 'conformance')
const PINNED = !process.env.OPENUI_FIXTURES
const FIXTURES_DIR = path.resolve(
  process.env.OPENUI_FIXTURES ?? path.join(CONFORMANCE_DIR, 'fixtures/1.0'),
)
const read = (...p: string[]) => fs.readFileSync(path.join(FIXTURES_DIR, ...p), 'utf8')
const dirs = (...p: string[]) =>
  fs
    .readdirSync(path.join(FIXTURES_DIR, ...p), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
const caseFiles = (id: string): Record<string, string> =>
  Object.fromEntries(fs.readdirSync(path.join(FIXTURES_DIR, id)).map((f) => [f, read(id, f)]))

const spec: {
  root: string
  schema: {
    $defs: Record<string, Params>
    functions?: Record<string, Call>
    actions?: Record<string, Call>
  }
  components: Record<string, { signature: string; description: string }>
} = JSON.parse(read('library.json'))
const schema = spec.schema as unknown as LibraryJSONSchema

const CASES = dirs().flatMap((area) => dirs(area).map((name) => `${area}/${name}`))
const INTERACTION_CASES = CASES.filter((id) =>
  fs.existsSync(path.join(FIXTURES_DIR, id, 'interactions.json')),
)
const VALIDATION_CASES = CASES.filter((id) =>
  fs.existsSync(path.join(FIXTURES_DIR, id, 'validation.json')),
)
const PROGRAM_CASES = CASES.filter((id) => !VALIDATION_CASES.includes(id))

// ─── The test library (library.json), as both upstream runners build it ───

/** Implementations of library.json's functions, which a client supplies. */
const FUNCTIONS: Record<string, (args: Dict) => unknown> = {
  Upper: ({ text }) => String(text ?? '').toUpperCase(),
}

// Only each component's prop keys matter, with the reactive mark on bindable props
// (signature `$binding<`); parsing uses library.json's schema as it is (`toJSONSchema`).
function props({ properties = {} }: Params, bindable = new Set<string>()) {
  const shape = Object.keys(properties).map((key) => {
    const s = z.any()
    if (bindable.has(key)) markReactive(s)
    return [key, s]
  })
  return z.object(Object.fromEntries(shape))
}
const bindableOf = (signature: string) =>
  new Set([...signature.matchAll(/(\w+)\??: \$binding</g)].map((m) => m[1]))

const library = {
  ...createLibrary({
    components: Object.entries(spec.components).map(([name, { signature, description }]) =>
      defineComponent({
        name,
        description,
        props: props(spec.schema.$defs[name], bindableOf(signature)),
        component: null as never,
      }),
    ),
    actions: Object.entries(spec.schema.actions ?? {}).map(([name, a]) =>
      defineAction({ name, description: '', params: props(a.params) }),
    ) as never,
    // Not in upstream's runners: level 1 passes FUNCTIONS through the evaluation context, and no
    // interaction case calls one. The runtime path below needs them on the library itself.
    functions: Object.entries(spec.schema.functions ?? {}).map(([name, f]) =>
      defineFunction({
        name,
        description: f.description ?? '',
        params: props(f.params),
        fn: FUNCTIONS[name] as never,
      }),
    ),
    root: spec.root,
  }),
  toJSONSchema: () => schema,
} as unknown as Library

const functions = Object.fromEntries(
  Object.entries(spec.schema.functions ?? {}).map(([name, f]) => [name, { ...f, fn: FUNCTIONS[name] }]),
)
const actionParams = Object.fromEntries(
  Object.entries(spec.schema.actions ?? {}).map(([name, a]) => [
    name,
    Object.keys(a.params.properties ?? {}),
  ]),
)
const json = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const same = (a: unknown, b: unknown) => isDeepStrictEqual(json(a), json(b))
const str = JSON.stringify

// ─── Summary (fixtures README, "How the tree is summarized") ───

type Ev = (ast: unknown) => unknown

function summarizeAction(s: Dict, ev: Ev): Dict {
  switch (s.type) {
    case 'continue_conversation':
      return {
        action: 'ToAssistant',
        args: s.context == null ? [s.message] : [s.message, s.context],
      }
    case 'open_url':
      return { action: 'OpenUrl', args: [s.url] }
    case 'set':
      return { action: 'Set', args: [s.target, ev(s.valueAST) ?? null] }
    case 'reset':
      return { action: 'Reset', args: s.targets }
    case 'run':
      return { action: 'Run', args: [s.statementId] }
    default: {
      const params = (s.params as Dict) ?? {}
      const keys = actionParams[s.name as string] ?? Object.keys(params)
      return { action: s.name, args: keys.map((k) => summarize(params[k], ev)) }
    }
  }
}

function summarize(v: unknown, ev: Ev): unknown {
  if (v == null || typeof v !== 'object') return v ?? null
  if (Array.isArray(v)) return v.map((x) => summarize(x, ev))
  const o = v as Dict
  if (o.type === 'element') {
    const entries = Object.entries(o.props as Dict)
      .map(([k, pv]) => [k, summarize(pv, ev)])
      .filter(([, s]) => s !== null)
    return { type: o.typeName, props: Object.fromEntries(entries) }
  }
  if (Array.isArray(o.steps)) return { actions: (o.steps as Dict[]).map((s) => summarizeAction(s, ev)) }
  if (o.__reactive === 'assign') return { $binding: o.target }
  return Object.fromEntries(Object.entries(o).map(([k, pv]) => [k, summarize(pv, ev)]))
}

/** The canonical result at stream end (upstream evaluateResult), plus the tree for roundtrips. */
function evaluateResult(result: ParseResult) {
  const store = createStore()
  store.initialize(result.stateDeclarations ?? {}, {})
  // At stream end no fetch has returned: a query reads its defaults, a mutation is idle.
  const ctx: EvaluationContext = {
    getState: (name) => store.get(name) ?? null,
    resolveRef: (name) => {
      const q = result.queryStatements.find((s) => s.statementId === name)
      if (q) return q.defaultsAST ? evaluate(q.defaultsAST, ctx) : null
      const m = result.mutationStatements.some((s) => s.statementId === name)
      return m ? { status: 'idle', data: null, error: null } : null
    },
    functions,
    actions: schema.actions,
  } as EvaluationContext
  const runtimeErrors: OpenUIError[] = []
  const tree = evaluateRoot(result, { ctx, library, store, errors: runtimeErrors })
  // The error objects of language.md, section 8.3.
  const errorObjects = [
    ...result.meta.errors.map((e) => ({ source: 'parser', ...e, path: e.path || undefined })),
    ...runtimeErrors,
  ]
  return {
    tree,
    root: summarize(tree, (ast) => evaluate(ast as never, ctx)),
    errors: errorObjects.map(({ code, statementId }) => ({ code, statementId })),
    errorObjects,
    unresolved: result.meta.unresolved,
    orphans: result.meta.orphaned,
    incomplete: result.meta.incomplete,
    state: json(result.stateDeclarations ?? {}),
  }
}

// ─── Comparison (fixtures README, "Comparison") ───

/**
 * Each expected entry claims its own actual entry that agrees on the keys it lists, so an
 * `errors` entry without `statementId` matches any statement. Entries listing more keys go first.
 */
function claims(expected: Dict[], actual: object[]): boolean {
  const pool = [...actual] as Dict[]
  return [...expected]
    .sort((a, b) => Object.keys(b).length - Object.keys(a).length)
    .every((e) => {
      const i = pool.findIndex((a) => Object.entries(e).every(([k, v]) => same(v, a[k] ?? null)))
      return i !== -1 && pool.splice(i, 1).length === 1
    })
}

const asSet = (xs: unknown) => (Array.isArray(xs) ? [...new Set(xs)].sort() : xs)
const COMPARE: Record<string, (want: unknown, got: unknown) => boolean> = {
  root: same,
  errors: (w, g) => (w as Dict[]).length === (g as Dict[]).length && claims(w as Dict[], g as Dict[]),
  unresolved: (w, g) => same(asSet(w), asSet(g)),
  orphans: (w, g) => same(asSet(w), asSet(g)),
  incomplete: same,
  state: same,
  statements: same,
  errorObjects: (w, g) => claims(w as Dict[], g as Dict[]),
}
const OPTIONAL = ['state', 'statements', 'errorObjects']

function compare(id: string, expected: Dict, actual: Dict, keys = Object.keys(COMPARE)): string[] {
  const diffs = keys
    .filter((k) => k in expected || !OPTIONAL.includes(k))
    .filter((k) => !COMPARE[k](expected[k], actual[k]))
    .map((k) => `${k}: expected ${str(expected[k])}, got ${str(actual[k])}`)
  if (id.includes('-roundtrip-') && actual.tree) {
    const text = jsonToOpenUI(actual.tree as ElementNode, library)
    const again = evaluateResult(parse(text)).root
    if (!same(again, expected.root)) diffs.push(`roundtrip: ${str(text)} parses to ${str(again)}`)
  }
  return diffs
}

const check = (id: string, expected: Dict, result: ParseResult, statements?: string[]) =>
  compare(id, expected, { ...evaluateResult(result), statements })

// ─── Level 1: running a case (upstream runProgram / runValidation) ───

const parse = (text: string) => createParser(schema, spec.root).parse(text)

/** Editing cases: merge the patch, then read statement names (`name =` at column 0). */
function mergedProgram(files: Record<string, string>) {
  const merged = mergeStatements(files['input.oui'], files['patch.oui'])
  const statements = merged.split('\n').flatMap((l) => /^(\$?\w+)\s*=(?!=)/.exec(l)?.[1] ?? [])
  return { merged, statements }
}

function runProgram(id: string, files: Record<string, string>): string[] {
  const expected = JSON.parse(files['expected.json']) as Dict

  if (files['chunks.json']) {
    const chunks = JSON.parse(files['chunks.json']) as string[]
    const parser = createStreamingParser(schema, spec.root)
    chunks.forEach((chunk, i) => parser.push(chunk, i === chunks.length - 1))
    return [
      ...check(id, expected, parser.getResult(true)).map((d) => `streamed ${d}`),
      ...check(id, expected, parse(chunks.join(''))).map((d) => `batch ${d}`),
    ]
  }

  if (files['patch.oui'] === undefined) return check(id, expected, parse(files['input.oui']))
  const { merged, statements } = mergedProgram(files)
  return check(id, expected, parse(merged), statements)
}

function runValidation(files: Record<string, string>): string[] {
  const { cases } = JSON.parse(files['validation.json']) as {
    cases: { rules: unknown; value: unknown; valid: boolean }[]
  }
  return cases.flatMap(({ rules, value, valid }, i) => {
    const error = validate(value, parseStructuredRules(rules as never))
    if ((error === undefined) === valid) return []
    return [`case ${i} ${str(rules)} ${str(value)}: got ${str(error)}`]
  })
}

// ─── Level 2: interactions through createRendererRuntime (upstream headless runner) ───

interface Handlers {
  clicks: Map<string, () => unknown>
  inputs: Map<string, (text: string) => void>
}

/**
 * Walk the evaluated tree as react-lang's test renderers render it: Form renders its children
 * under its name, Input and Button register handlers, any other component renders all its props.
 */
function handlersOf(view: RendererView, root: ElementNode | null): Handlers {
  const handlers: Handlers = { clicks: new Map(), inputs: new Map() }
  const visit = (value: unknown, formName: string | undefined): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, formName)
      return
    }
    if (!value || typeof value !== 'object' || (value as ElementNode).type !== 'element') return
    const node = value as ElementNode
    const p = node.props
    const id = node.statementId!
    switch (node.typeName) {
      case 'Form':
        visit(p.children, p.name as string)
        return
      case 'Input': {
        // useStateField: a bound $variable takes the plain value, a form field its componentType
        const field = resolveStateField(
          p.name as string,
          p.value,
          view.store,
          view.evaluationContext,
          (fieldName) => view.getFieldValue(formName, fieldName),
          (fieldName, next) => view.setFieldValue(formName, undefined, fieldName, next),
        )
        handlers.inputs.set(id, (text) =>
          field.isReactive
            ? field.setValue(text)
            : view.setFieldValue(formName, 'input', p.name as string, text),
        )
        return
      }
      case 'Button':
        handlers.clicks.set(id, () => view.triggerAction(p.label as string, formName, p.action as never))
        return
      default:
        for (const v of Object.values(p)) visit(v, formName)
    }
  }
  visit(root, undefined)
  return handlers
}

const jsonOrNull = (v: unknown) => (v === undefined ? null : JSON.parse(JSON.stringify(v)))
const sameOrNull = (a: unknown, b: unknown) => isDeepStrictEqual(jsonOrNull(a), jsonOrNull(b))

async function runInteractions(
  program: string,
  { interactions: steps, expected }: { interactions: Dict[]; expected: Dict },
  viaConsole = false,
) {
  const events: Dict[] = []
  const toolCalls: Dict[] = []
  const tools: Record<string, (args: Dict) => Promise<unknown>> = {}
  const setTool = (name: string, result: unknown) => {
    tools[name] = async (args) => (
      toolCalls.push({ tool: name, args: jsonOrNull(args) }),
      jsonOrNull(result)
    )
  }
  // Tool steps before the first user step apply before the program mounts.
  let i = 0
  for (; i < steps.length && 'tool' in steps[i]; i++) setTool(steps[i].tool as string, steps[i].result)

  const onAction = (e: ActionEvent) => events.push(e as unknown as Dict)
  const renderer = createHeadlessRenderer({ onAction })
  const sink = () => {}
  const ui = viaConsole
    ? createConsoleUI({
        library,
        tools,
        onAction,
        onError: sink,
        console: { log: sink, warn: sink, table: sink, groupCollapsed: sink, groupEnd: sink },
      })
    : undefined
  // As react-lang's runner: a few macrotask turns, each followed by the re-render it scheduled.
  const settle = async () => {
    for (let k = 0; k < 5; k++) {
      await new Promise((r) => setTimeout(r, 0))
      await renderer.settled()
    }
  }
  const diffs: string[] = []
  try {
    if (ui) ui.render(program)
    else renderer.update({ response: program, library, isStreaming: false, toolProvider: tools })
    await settle()
    for (; i < steps.length; i++) {
      const s = steps[i]
      if ('tool' in s) {
        setTool(s.tool as string, s.result)
        continue
      }

      const [id, text] = 'type' in s ? (s.type as [string, string]) : [s.click as string, '']
      if (ui) {
        // The fixture driver identifies inputs by statement id. ui.fill takes a field name.
        if ('type' in s) {
          const field = ui.frame.controls.find((c) => c.field && c.statementId === id)
          if (!field) throw new Error('Missing field ' + id)
          ui.fill(field.id, text)
        } else await ui.click(id)
        await settle()
        continue
      }
      const { clicks, inputs } = handlersOf(renderer.view()!, renderer.tree()!.root)
      const handler = 'type' in s ? inputs.get(id) : clicks.get(id)
      if (!handler) {
        diffs.push(`step ${i}: nothing rendered for ${id}`)
        break
      }
      await handler(text)
      await settle()
    }

    // Each expected event is compared on the keys it lists; null means absent or null.
    const want = (expected.events as Dict[]) ?? []
    const eventsOk =
      want.length === events.length &&
      want.every((w, k) => Object.entries(w).every(([key, v]) => sameOrNull(v, events[k][key])))
    if (!eventsOk) diffs.push(`events: expected ${str(want)}, got ${str(jsonOrNull(events))}`)
    for (const [key, v] of Object.entries((expected.state as Dict) ?? {})) {
      const got = ui ? ui.state[key] : renderer.view()!.store.get(key)
      if (!sameOrNull(v, got)) diffs.push(`state ${key}: expected ${str(v)}, got ${str(got)}`)
    }
    // Consecutive identical calls count once.
    const calls = toolCalls.filter((c, k) => k === 0 || !sameOrNull(c, toolCalls[k - 1]))
    if (expected.toolCalls && !sameOrNull(expected.toolCalls, calls))
      diffs.push(`toolCalls: expected ${str(expected.toolCalls)}, got ${str(calls)}`)
  } finally {
    ui?.destroy()
    renderer.unmount()
  }
  return { diffs, events, steps: steps.length }
}

// ─── Runtime program path: level 1 program cases through createRendererRuntime ───

/**
 * Renders a program case with the headless driver (no tool provider, so no query returns): the
 * text is fed as the stream grows (every chunk for chunks.json, else the whole text), then the
 * stream ends. Compares the runtime's root, parse meta and reported errors with expected.json.
 */
async function runRuntimeProgram(id: string, files: Record<string, string>): Promise<string[]> {
  const expected = JSON.parse(files['expected.json']) as Dict
  const chunks: string[] = files['chunks.json']
    ? JSON.parse(files['chunks.json'])
    : [files['patch.oui'] === undefined ? files['input.oui'] : mergedProgram(files).merged]

  let reported: OpenUIError[] = []
  const renderer = createHeadlessRenderer({
    onError: (errors: OpenUIError[]) => (reported = errors),
  })
  const diffs: string[] = []
  try {
    let text = ''
    for (const chunk of chunks.slice(0, -1)) {
      text += chunk
      const tree = renderer.update({ response: text, library, isStreaming: true })
      if (tree.root !== null && tree.root.type !== 'element')
        diffs.push(`while streaming ${str(text)}: root is not an element`)
    }
    text += chunks.at(-1)
    renderer.update({ response: text, library, isStreaming: false })
    await renderer.settled()

    const view = renderer.view()!
    const tree = renderer.tree()!
    const result = renderer.runtime.getParseResult()!
    const actual: Dict = {
      root: summarize(tree.root, (ast) => evaluate(ast as never, view.evaluationContext)),
      errors: reported.map(({ code, statementId }) => ({ code, statementId })),
      unresolved: result.meta.unresolved,
      orphans: result.meta.orphaned,
      incomplete: result.meta.incomplete,
    }
    diffs.push(...compare(id, expected, actual, Object.keys(actual)))
    // The store holds the declared defaults (no user input happened).
    for (const [name, v] of Object.entries((expected.state as Dict) ?? {}))
      if (!sameOrNull(v, view.store.get(name)))
        diffs.push(`state ${name}: expected ${str(v)}, got ${str(view.store.get(name))}`)
  } finally {
    renderer.unmount()
  }
  return diffs
}

// ─── Registration ───

describe('conformance provenance', () => {
  const provenance = JSON.parse(
    fs.readFileSync(path.join(CONFORMANCE_DIR, 'provenance.json'), 'utf8'),
  ) as { commit: string; files: Record<string, { sha256: string }>; langCoreVersion: string }

  it('tests the installed @openuidev/lang-core version the fixtures are pinned to', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'node_modules/@openuidev/lang-core/package.json'), 'utf8'),
    )
    expect(pkg.version).toBe(provenance.langCoreVersion)
    expect(provenance.commit).toMatch(/^[0-9a-f]{40}$/)
  })

  it.runIf(PINNED)('vendored fixtures are byte-identical to the pinned upstream commit', () => {
    const sha = (f: string) =>
      createHash('sha256')
        .update(fs.readFileSync(path.join(FIXTURES_DIR, f)))
        .digest('hex')
    const onDisk = fs
      .readdirSync(FIXTURES_DIR, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => path.relative(FIXTURES_DIR, path.join(d.parentPath, d.name)))
      .sort()
    expect(onDisk).toEqual(Object.keys(provenance.files).sort())
    for (const [f, { sha256 }] of Object.entries(provenance.files)) expect(sha(f), f).toBe(sha256)
  })

  it.runIf(PINNED)('case counts match conformance/README.md', () => {
    expect(CASES).toHaveLength(59)
    expect(PROGRAM_CASES).toHaveLength(58)
    expect(VALIDATION_CASES).toEqual(['state/005-validation-rules'])
    expect(INTERACTION_CASES).toHaveLength(12)
    const perArea = Object.fromEntries(dirs().map((a) => [a, dirs(a).length]))
    expect(perArea).toEqual({
      actions: 10,
      editing: 5,
      entry: 7,
      errors: 12,
      evaluation: 9,
      grammar: 7,
      state: 5,
      streaming: 4,
    })
  })
})

describe('level 1: program and validation cases (lang-core parser/evaluator)', () => {
  for (const id of CASES) {
    it(id, () => {
      const files = caseFiles(id)
      const diffs = files['validation.json'] ? runValidation(files) : runProgram(id, files)
      if (diffs.length) expect.fail(`${id}\n  ${diffs.join('\n  ')}`)
    })
  }
})

describe('level 2: interaction cases (createRendererRuntime, headless driver)', () => {
  it('finds the interaction cases', () => {
    expect(INTERACTION_CASES.length).toBeGreaterThan(0)
  })

  for (const id of INTERACTION_CASES) {
    it(`${id}#interactions`, async () => {
      const spec = JSON.parse(read(id, 'interactions.json'))
      const { diffs, events } = await runInteractions(read(id, 'input.oui'), spec)
      if (diffs.length) expect.fail(`${id}#interactions\n  ${diffs.join('\n  ')}`)
      // Guard against a vacuous pass: the case's host events really fired.
      expect(events).toHaveLength((spec.expected.events ?? []).length)
    })
  }
})

describe('runtime program path: program cases through createRendererRuntime', () => {
  for (const id of PROGRAM_CASES) {
    it(`${id}#runtime`, async () => {
      const diffs = await runRuntimeProgram(id, caseFiles(id))
      if (diffs.length) expect.fail(`${id}#runtime\n  ${diffs.join('\n  ')}`)
    })
  }
})

describe('console adapter: actual ui.click and ui.fill', () => {
  for (const id of INTERACTION_CASES) {
    it(id, async () => {
      const spec = JSON.parse(read(id, 'interactions.json'))
      const { diffs } = await runInteractions(read(id, 'input.oui'), spec, true)
      expect(diffs).toEqual([])
    })
  }
})
