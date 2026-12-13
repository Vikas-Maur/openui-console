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
  let actions
  page.on('console', (m) => {
    logs.push([m.type(), m.text()])
    if (m.text().includes('Actions %o')) actions = m.args().at(-1)
  })
  const screens = () => logs.filter(([, line]) => line.includes('data:image/svg+xml;base64,')).length
  page.on('dialog', (d) => {
    errors.push('Unexpected browser prompt')
    void d.dismiss()
  })
  function screen() {
    const css = logs.findLast(([, line]) => line.includes('data:image/svg+xml;base64,'))?.[1]
    assert(css, 'Missing Console screen')
    return Buffer.from(css.match(/base64,([\w+/=]+)/)[1], 'base64').toString()
  }
  const key = (k) => page.keyboard.press(k)
  const send = async (text) => {
    await page.keyboard.type(text)
    await key('Enter')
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
  await page.setViewportSize({ width: 1440, height: 940 })
  assert.match(screen(), /What would you like to see/)
  // Default Chrome exposes a getter beside each action in the expanded log.
  assert(actions, 'Missing native action menu')
  await actions.evaluate((menu) => menu['Laptop comparison'])
  await ready('ram')
  await actions.evaluate((menu) => menu['16 GB or more'])
  await page.waitForFunction(() => window.ui.state.$pro)
  assert.doesNotMatch(screen(), /Lite 13/)
  await page.evaluate(() => window.ask`traffic`)
  await ready('monthly')
  assert.match(screen(), /Direct/)
  assert.match(screen(), /<image/)
  await page.evaluate(() => window.ask`30 days`)
  assert.equal(await page.evaluate(() => window.ui.state.$range), '30d')
  assert.match(screen(), /25430/)
  assert.equal(logs.filter(([type]) => type === 'clear').length, 0)
  // Exercise Chrome's formatter protocol the way DevTools opens a disclosure.
  const inspector = await page.context().newCDPSession(page)
  await inspector.send('Runtime.enable')
  await inspector.send('Runtime.setCustomObjectFormatterEnabled', { enabled: true })
  let buttons
  inspector.on('Runtime.consoleAPICalled', ({ args }) => {
    const preview = args.at(-1)?.customPreview
    if (preview) buttons = JSON.parse(preview.header).slice(2).filter(Array.isArray)
  })
  await page.evaluate(() => window.ui.replay())
  const weekly = buttons?.find(([, item]) => JSON.parse(item.customPreview.header)[2] === '7 days')
  assert(weekly, 'Missing formatted 7 days button')
  await inspector.send('Runtime.callFunctionOn', {
    objectId: weekly[1].customPreview.bodyGetterId,
    functionDeclaration: 'function () { return this() }',
  })
  await page.waitForFunction(() => window.ui.state.$range === '7d')
  await inspector.detach()
  await page.locator('main').click()
  await page.waitForFunction(() => window.ui.isActive())
  const before = screens()
  await send('compare laptops')
  await page.waitForFunction(() => window.ui.frame.streaming)
  await ready('ram')
  assert.equal(screens(), before + 1)
  assert.match(screen(), /Lite 13/)
  await key('ArrowDown')
  await key('ArrowDown')
  assert.equal(screens(), before + 1)
  await key('Enter')
  await page.waitForFunction(() => window.ui.state.$pro)
  assert.doesNotMatch(screen(), /Lite 13/)
  await send('make it a line chart')
  assert.equal(await page.evaluate(() => window.ui.state.$pro), true)
  assert.match(await page.evaluate(() => window.ui.source), /LineChart/)
  await send('site traffic')
  await page.waitForFunction(() => window.ui.frame.streaming)
  await key('Escape')
  await page.waitForFunction(() => !window.ui.source && !window.ui.frame.streaming)
  await send('book a workshop')
  await ready('submit')
  await key('ArrowUp')
  await key('Enter')
  assert.match(screen(), /required/)
  await key('ArrowDown')
  await key('Enter')
  await send('reader@example.org')
  await key('ArrowDown')
  await key('ArrowRight')
  await key('Enter')
  await key('ArrowDown')
  await key('ArrowRight')
  await key('ArrowDown')
  await key('Enter')
  await page.waitForFunction(() => window.ui.state.$sent)
  assert.deepEqual(
    await page.evaluate(() => window.ui.frame.controls.slice(0, 3).map((c) => c.field.value)),
    ['reader@example.org', 'tools', [2]],
  )
  await send('inventory')
  await ready('stock.a.qty')
  const qty = async () => (await frame()).find((b) => b.kind === 'table').rows[0].Stock
  for (const [value, action, expected] of [
    [9, 'Save changes', 9],
    [21, 'Discard changes', 9],
  ]) {
    await send('stock.a.qty = ' + value)
    assert.equal(await qty(), value)
    await send(action)
    assert.equal(await qty(), expected)
  }
  await send('portfolio')
  await ready('returns')
  await send('performance')
  await send('fund fees')
  assert.match(screen(), /0\.15% per year/)
  await send('api health')
  await page.waitForFunction(() => window.ui.frame.loading)
  await ready('west')
  assert.match(screen(), /24 ms/)
  await send('US West')
  assert.match(screen(), /Checking US West/)
  assert.doesNotMatch(screen(), /Within target/)
  await page.waitForFunction(() => !window.ui.frame.loading)
  assert.match(screen(), /61 ms.*Over target/)
  const palette = page.waitForEvent('console', (m) => m.text().includes('data:image/svg+xml;base64,'))
  await page.keyboard.type('/radar')
  await palette
  assert.match(screen(), /RadarChart/)
  await key('Enter')
  await page.waitForFunction(() => window.ui.source.includes('RadarChart') && !window.ui.frame.streaming)
  await send('root = TextContent("Updated")')
  await page.waitForFunction(
    () => window.ui.frame.blocks[0]?.text === 'Updated' && !window.ui.frame.streaming,
  )
  assert.match(screen(), /Updated/)
  assert.equal(logs.filter(([type]) => type === 'clear').length, 0)
  assert.equal(await page.locator('input,textarea,table,[contenteditable]').count(), 0)
  await key('Escape')
  assert.equal(await page.evaluate(() => window.ui.isActive()), false)
  assert(logs.some(([, line]) => line.includes('click (…)')))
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
    'Offline Chromium smoke passed: native and formatted actions, keyboard chat without clears, all six demos, 82 catalog examples, source edits, stream cancellation and mobile layout.',
  )
} finally {
  await browser.close()
}
