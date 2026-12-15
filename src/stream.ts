import { autoClose, parseExpression, split, tokenize, walkAST } from '@openuidev/lang-core'

/**
 * The core parser drops unresolved children. A Table([a,b]) with just "a"
 * resolved would therefore look like a valid one-column table. Follow the
 * source dependencies so each data block waits for its inputs. Containers
 * can still reveal their ready children independently.
 */
export function pendingStatements(source: string, unresolved: string[]): Set<string> {
  const waiting = new Set(unresolved)
  const dependents = new Map<string, string[]>()
  for (const stmt of split(tokenize(source))) {
    const ast = parseExpression(stmt.tokens)
    walkAST(ast, (node) => {
      if (node.k !== 'Ref' && node.k !== 'StateRef') return
      const readers = dependents.get(node.n) ?? []
      readers.push(stmt.id)
      dependents.set(node.n, readers)
    })
    if (ast.k === 'Comp' && ast.name === 'Query') waiting.add(stmt.id)
  }
  // Iteration visits newly added members. A set also terminates reference cycles.
  for (const name of waiting) {
    for (const id of dependents.get(name) ?? []) waiting.add(id)
  }
  return waiting
}

// Components whose arguments are prose, so a partial string reads as unfinished text.
const prose = new Set([
  'TextContent',
  'MarkDownRenderer',
  'CardHeader',
  'InlineHeader',
  'Callout',
  'TextCallout',
  'Text',
  'BoldText',
  'Label',
])

/** Whether the text ends inside a string that is an argument of a prose component. */
function insideProse(text: string) {
  const calls: string[] = []
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '(')
      calls.push(/([A-Za-z_]\w*)\s*$/.exec(text.slice(Math.max(0, i - 40), i))?.[1] ?? '')
    else if (c === '[' || c === '{') calls.push('')
    else if (c === ')' || c === ']' || c === '}') calls.pop()
  }
  return quoted && prose.has(calls.at(-1) ?? '')
}

/**
 * The statement still arriving, closed so it parses, when the cut falls inside
 * prose, even prose nested in a card. It ends on a whole word followed by a
 * caret. Anything else, such as a half-written number or list, waits for its line.
 */
export function growingText(tail: string): string {
  if (!/^\s*[A-Za-z_]\w*\s*=/.test(tail)) return ''
  // Never end on half a word or half an escape sequence.
  const partial = tail.replace(/\S+$/, '').replace(/\\+$/, (s) => (s.length % 2 ? s.slice(1) : s))
  if (!partial.trim() || !insideProse(partial)) return ''
  return autoClose(partial.trimEnd() + ' ▍').text
}

/**
 * Models often give Card the argument order of Stack: `Card(children, "row", "m")`.
 * Card's second argument is its variant, so the renderer would skip both values.
 * Read a direction in that place as the direction and gap the model meant.
 */
export function cardOrder(program: string): string {
  if (!program.includes('Card(')) return program
  let out = '',
    from = 0,
    depth = 0
  // Depths of the open Card calls still before their second argument.
  const cards: number[] = []
  for (let i = 0; i < program.length; i++) {
    const c = program[i]
    if (c === '"') {
      while (++i < program.length && program[i] !== '"') if (program[i] === '\\') i++
    } else if ('([{'.includes(c)) {
      depth++
      if (c === '(' && program.endsWith('Card', i) && !/\w/.test(program[i - 5] ?? '')) cards.push(depth)
    } else if (')]}'.includes(c)) {
      while (cards.length && cards[cards.length - 1] >= depth) cards.pop()
      depth--
    } else if (c === ',' && cards[cards.length - 1] === depth) {
      cards.pop()
      const next = program.slice(i + 1).match(/^\s*/)![0].length + i + 1
      if (/^"(row|column)"/.test(program.slice(next))) {
        out += program.slice(from, next) + '"card", '
        from = next
      }
    }
  }
  return out + program.slice(from)
}
