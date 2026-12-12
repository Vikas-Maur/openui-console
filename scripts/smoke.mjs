import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  const errors = [],
    requests = [],
    logs = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  // Keep handles to the actual objects sent to DevTools. Reading a getter is
  // what Chrome does when the user clicks its (…) disclosure.
  const menus = new Map()
  page.on('console', (m) => {
    const text = m.text()
    logs.push([m.type(), text])
    const name = text.match(
      /font-weight:bold (Examples|Explore|Menu|Display|Program|Run|Streaming|History) \{/,
    )?.[1]
    if (name || text.includes('Controls · expand')) menus.set(name ?? 'Controls', m.args().at(-1))
  })
  const use = async (menu, key) => {
    const handle = menus.get(menu)
    assert(handle, 'Missing ' + menu)
    assert.equal(await handle.evaluate((object, key) => object[key], key), key)
  }
  async function opens(menu, key, next) {
    const incoming = page.waitForEvent('console', (m) =>
      m.text().includes('font-weight:bold ' + next + ' {'),
    )
    await use(menu, key)
    await incoming
  }
  const frame = () => page.evaluate(() => window.ui.frame.blocks)
  const ready = (id) =>
    page.waitForFunction(
      (id) => !window.ui.frame.streaming && window.ui.frame.controls.some((c) => c.id === id),
      id,
    )
  page.setDefaultTimeout(5000)
  await page.goto(new URL('../site/openui-console.html', import.meta.url).href)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('main :is(button,input,textarea,table)').count(), 0)
  assert.equal(await page.locator('header button').count(), 1)
  assert.match(await page.innerText('h1'), /Open browser\s+console/)
  assert.deepEqual(
    await page.locator('kbd').allTextContents(),
    process.platform === 'darwin' ? ['⌥ Option', '⌘ Cmd', 'J'] : ['Ctrl', 'Shift', 'J'],
  )
  assert.equal(
    await page.locator('a').getAttribute('href'),
    'https://github.com/Vikas-Maur/openui-console',
  )
  for (const [width, height] of [
    [1440, 940],
    [320, 568],
    [390, 844],
    [1440, 360],
  ]) {
    await page.setViewportSize({ width, height })
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    )
  }
  await use('Examples', 'Traffic')
  await ready('monthly')
  assert(logs.some(([type]) => type === 'table'))
  assert(logs.some(([, line]) => line.includes('data:image/svg+xml;base64,')))
  await use('Controls', '30 days')
  await page.waitForFunction(() => window.ui.state.$range === '30d')
  await use('Controls', 'Enlarge chart')
  await page.waitForFunction(() => window.ui.displayMode === 'wide')
  await use('Controls', 'Fit chart')
  await page.waitForFunction(() => window.ui.displayMode === 'standard')
  page.once('dialog', (d) => d.accept('compare laptops'))
  await use('Menu', 'Ask')
  await page.waitForFunction(() => window.ui.frame.streaming)
  await ready('ram')
  await use('Controls', '16 GB or more')
  assert.equal((await frame()).find((b) => b.kind === 'table').rows.length, 2)
  await opens('Menu', 'Source', 'Program')
  await use('Program', 'Stream')
  await page.waitForFunction(() => window.ui.frame.streaming)
  await use('Streaming', 'Stop')
  await page.waitForFunction(() => !window.ui.source && !window.ui.frame.streaming)
  await use('Examples', 'Booking')
  await ready('submit')
  const invalid = page.waitForEvent(
    'console',
    (m) => m.type() === 'warning' && m.text().includes('required'),
  )
  await use('Controls', 'Confirm booking')
  await invalid
  assert(logs.some(([type, text]) => type === 'warning' && text.includes('required')))
  assert.equal(await page.evaluate(() => window.ui.state.$sent), false)
  page.once('dialog', (d) => d.accept('reader@example.org'))
  await use('Controls', 'Edit email')
  await use('Controls', 'topic · Tool calls')
  await use('Controls', 'seats · + 1')
  await use('Controls', 'Confirm booking')
  await page.waitForFunction(() => window.ui.state.$sent)
  assert.deepEqual(
    await page.evaluate(() => window.ui.frame.controls.slice(0, 3).map((c) => c.field.value)),
    ['reader@example.org', 'tools', [2]],
  )
  await use('Examples', 'Inventory')
  await ready('stock.a.qty')
  const qty = async () => (await frame()).find((b) => b.kind === 'table').rows[0].Stock
  for (const [value, action, expected] of [
    ['9', 'Save changes', 9],
    ['21', 'Discard changes', 9],
  ]) {
    page.once('dialog', (d) => d.accept(value))
    await use('Controls', 'Edit stock.a.qty')
    assert.equal(await qty(), Number(value))
    await use('Controls', action)
    assert.equal(await qty(), expected)
  }
  await use('Examples', 'Portfolio')
  await ready('returns')
  await use('Controls', 'Performance')
  await use('Controls', '▸  Fund fees')
  assert.match(JSON.stringify(await frame()), /0\.15% per year/)
  const countMenus = () => logs.filter(([, text]) => text.includes('Controls · expand')).length
  const start = countMenus()
  await use('Examples', 'Queries')
  await page.waitForFunction(() => window.ui.frame.loading)
  assert.match(JSON.stringify(await frame()), /Checking US East/)
  await page.waitForFunction(() => !window.ui.frame.loading)
  assert.match(JSON.stringify(await frame()), /24 ms.*Within target/)
  await use('Controls', 'US West')
  assert.match(JSON.stringify(await frame()), /Checking US West/)
  assert.doesNotMatch(JSON.stringify(await frame()), /24 ms|Within target/)
  await page.waitForFunction(() => !window.ui.frame.loading)
  assert.match(JSON.stringify(await frame()), /61 ms.*Over target/)
  assert.equal(countMenus() - start, 2)
  await opens('Menu', 'Examples', 'Explore')
  page.once('dialog', (d) => d.accept('RadarChart'))
  await opens('Explore', 'Components', 'Run')
  await use('Run', 'RadarChart')
  await page.waitForFunction(() => window.ui.source.includes('RadarChart'))
  assert((await frame()).some((b) => b.kind === 'chart'))
  await opens('Menu', 'Source', 'Program')
  page.once('dialog', (d) => d.accept('root = TextContent("Updated")'))
  await use('Program', 'Edit statement')
  await page.waitForFunction(() => window.ui.frame.blocks[0]?.text === 'Updated')
  assert.equal(logs.filter(([type]) => type === 'clear').length, 0)
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(window.ui.catalog).filter((name) => {
        window.ui.component(name)
        return window.ui.errors.length || !window.ui.frame.blocks.length
      }),
    ),
    [],
  )
  // Load the packaged renderer by itself on a blank host. No demo code or DOM output.
  await page.goto('about:blank')
  await page.addScriptTag({
    path: fileURLToPath(new URL('../dist/openui-console.global.js', import.meta.url)),
  })
  const result = await page.evaluate(async () => {
    const ui = window.OpenUIConsole.createConsoleUI()
    ui.render(
      'root = Stack([b, TextContent($value)])\n$value = "before"\nb = Button("Change",@Set($value,"after"))',
    )
    await ui.click('b')
    return [ui.state.$value, ui.frame.blocks[1].text, document.body.innerHTML]
  })
  assert.deepEqual(result, ['after', 'after', ''])
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'Offline Chromium smoke passed: console menus, all six demos, 82 catalog examples, source edits, stream cancellation and mobile layout.',
  )
} finally {
  await browser.close()
}
