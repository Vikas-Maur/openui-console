import { expect, it, vi } from 'vitest'
import { BROKEN_OFF } from '../api/_stream'
import { brokenOff, modelText } from '../demo/answer'

const body = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })
async function read(stream: ReadableStream<Uint8Array>) {
  const complete = vi.fn()
  const lines: string[] = []
  try {
    for await (const line of modelText(stream, complete)) lines.push(line)
  } catch (error) {
    return { lines, complete, error: (error as Error).message }
  }
  return { lines, complete, error: '' }
}

it('passes on whole lines without code fences and reports the complete program', async () => {
  const { lines, complete, error } = await read(
    body('```\nroot = Stack([t])\nt = Text', 'Content("Hi")\n```'),
  )
  expect(error).toBe('')
  expect(lines.join('')).toBe('root = Stack([t])\nt = TextContent("Hi")\n')
  expect(complete).toHaveBeenCalledWith('root = Stack([t])\nt = TextContent("Hi")')
})

it('says the answer broke off when the endpoint marks it or the stream fails', async () => {
  const marked = await read(body('root = Stack([\n  header', '\n' + BROKEN_OFF + '\n'))
  expect(marked.error).toBe(brokenOff)
  expect(marked.complete).not.toHaveBeenCalled()
  const failing = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('root = Stack([\n'))
      controller.error(new TypeError('network error'))
    },
  })
  const failed = await read(failing)
  expect(failed.error).toBe(brokenOff)
  expect(failed.complete).not.toHaveBeenCalled()
  // A comment of the model's own is just a comment.
  const own = await read(body('root = Stack([t])\n# Bob\'s PRs\nt = TextContent("Hi")'))
  expect(own.error).toBe('')
})
