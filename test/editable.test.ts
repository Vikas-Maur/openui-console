import { expect, it, vi } from 'vitest'
import { createConsoleUI } from '../src'

const source = `root = EditableTable("items", [
  {type: "text", key: "item", header: "Item"},
  {type: "number", key: "qty", header: "Quantity"},
  {type: "select", key: "status", header: "Status", options: [{value: "todo", label: "To do"}, {value: "done", label: "Done"}]}
], [
  {id: "a", values: ["Bolts", 5, "todo"]},
  {id: "b", values: ["Nuts", 12, "done"]}
])`

const fields = (ui: ReturnType<typeof createConsoleUI>) =>
  ui.frame.controls.filter((c) => c.field).map((c) => [c.field!.label, c.field!.display])

it('names each editable cell by its column header and row, with its value', () => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(source)
  expect(fields(ui)).toEqual([
    ['Item · row 1', 'Bolts'],
    ['Quantity · Bolts', '5'],
    ['Status · Bolts', 'To do'],
    ['Item · row 2', 'Nuts'],
    ['Quantity · Nuts', '12'],
    ['Status · Nuts', 'Done'],
  ])
  // Ids stay short keys to type, such as items.a.qty = 7. Only the labels are shown.
  expect(ui.frame.controls.filter((c) => c.field).map((c) => c.id)).toContain('items.a.qty')
  expect(JSON.stringify(ui.frame.blocks.filter((b) => b.kind !== 'control'))).not.toContain('items.a')
  // The table shows option labels and keeps numbers as numbers.
  const table = ui.frame.blocks.find((b) => b.kind === 'table')
  expect(table).toMatchObject({
    rows: [
      { Item: 'Bolts', Quantity: 5, Status: 'To do' },
      { Item: 'Nuts', Quantity: 12, Status: 'Done' },
    ],
  })
  expect(ui.frame.controls.find((c) => c.id === 'items.a.status')!.field!.options).toEqual([
    'To do',
    'Done',
  ])
})

it('edits, validates and saves editable cells', async () => {
  const onAction = vi.fn()
  const ui = createConsoleUI({ frameOnly: true, onAction })
  ui.render(source)
  ui.fill('items.a.qty', '7')
  expect(fields(ui)).toContainEqual(['Quantity · Bolts', '7'])
  expect(() => ui.fill('items.b.qty', 'many')).toThrow('Enter a number')
  // A select takes either the label or the stored value.
  ui.fill('items.a.status', 'Done')
  expect(fields(ui)).toContainEqual(['Status · Bolts', 'Done'])
  ui.fill('items.b.status', 'todo')
  expect(fields(ui)).toContainEqual(['Status · Nuts', 'To do'])
  expect(() => ui.fill('items.b.status', 'Lost')).toThrow('Choose a listed value')
  await ui.click('items.save')
  const saved = onAction.mock.calls.at(-1)![0].formState.items.items.value
  expect(saved).toEqual([
    { id: 'a', values: ['Bolts', 7, 'done'] },
    { id: 'b', values: ['Nuts', 12, 'todo'] },
  ])
  // Saved values stay after the draft is cleared.
  expect(fields(ui)).toContainEqual(['Quantity · Bolts', '7'])
})
