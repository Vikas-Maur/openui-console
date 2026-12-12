import { expect, it } from 'vitest'
import { catalog } from '../src'
import { examples } from '../demo/examples'
import { matchRequest } from '../demo/requests'

it('finds every demo by its displayed name', () => {
  for (const example of Object.keys(examples)) expect(matchRequest(example)).toEqual({ example })
})

it('matches all component names before broad demo keywords', () => {
  for (const component of Object.keys(catalog)) expect(matchRequest(component)).toEqual({ component })
})

it.each([
  ['compare laptops', 'Laptops'],
  ['show me site traffic', 'Traffic'],
  ['Book a workshop', 'Booking'],
  ['my investment portfolio', 'Portfolio'],
  ['edit inventory', 'Inventory'],
  ['how is API health?', 'Queries'],
])('routes %s to the local %s demo', (text, example) => {
  expect(matchRequest(text)).toEqual({ example })
})

it.each([
  ['Please show me a radar chart!', 'RadarChart'],
  ['render an editable table', 'EditableTable'],
  ['draw a pie chart', 'PieChart'],
  ['  DATE-picker  ', 'DatePicker'],
])('understands a request for %s', (text, component) => {
  expect(matchRequest(text)).toEqual({ component })
})

it.each(['', 'program', 'capitals', 'information', 'compare cities', 'window.alert(1)'])(
  'leaves unmatched requests alone (%s)',
  (text) => expect(matchRequest(text)).toBeUndefined(),
)
