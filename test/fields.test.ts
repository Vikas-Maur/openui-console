import { describe, expect, it, vi } from 'vitest'
import { isElementNode, type ElementNode } from '@openuidev/lang-core'
import { createRendererRuntime } from '@openuidev/lang-core/runtime'
import { library } from '../src/library'
import { field, type Field } from '../src/fields'

/** Render a program wrapping `inputs` in Form("f", …) and return a fresh-Field getter by name. */
function setup(inputs: string[], extra = '', opts: { form?: boolean; streaming?: boolean } = {}) {
  const useForm = opts.form !== false
  const controls = inputs.map((x, i) => `FormControl("L${i}", ${x})`).join(', ')
  const body = useForm
    ? `Form("f", Buttons([Button("Go")]), [${controls}])`
    : `Stack([${inputs.join(', ')}])`
  const src = `root = Card([main])\n${extra}\nmain = ${body}\n`
  const runtime = createRendererRuntime({ library })
  const render = () => runtime.render(src, opts.streaming ?? false)
  render()
  runtime.mount()
  runtime.commit()
  const nodes = () => {
    const out = new Map<string, ElementNode>()
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(walk)
      if (!isElementNode(v)) return
      if (typeof v.props.name === 'string' && v.typeName !== 'Form') out.set(v.props.name, v)
      Object.values(v.props).forEach(walk)
    }
    walk(render().tree.root)
    return out
  }
  const get = (name: string): Field => {
    const node = nodes().get(name)
    if (!node) throw new Error(`no node ${name}`)
    const f = field(node, render().view, useForm ? 'f' : undefined)
    if (!f) throw new Error(`no field ${name}`)
    return f
  }
  return { get, view: () => render().view, nodes }
}

describe('field()', () => {
  it('ignores non-field nodes and unnamed inputs', () => {
    const { view, nodes } = setup(['Input("a")'])
    const card: ElementNode = { type: 'element', typeName: 'Card', props: {}, partial: false }
    expect(field(card, view())).toBeUndefined()
    expect(field({ ...nodes().get('a')!, props: {} }, view())).toBeUndefined()
  })

  it('Input: placeholder, set, form state, implied email check, rules', () => {
    const { get, view } = setup([
      'Input("email", "you@example.com", "email", {required: true, maxLength: 10})',
    ])
    let f = get('email')
    expect(f.display).toBe('[ ‹you@example.com› ]')
    expect(f.validate()).toBe('This field is required')
    f.set('nope')
    expect(view().getFieldValue('f', 'email')).toBe('nope')
    f = get('email')
    expect(f.display).toBe('[ nope ]')
    expect(f.validate()).toBe('Please enter a valid email')
    f.set('averyverylong@x.io')
    expect(get('email').validate()).toBe('Must be no more than 10 characters')
    f.set('a@b.io')
    expect(get('email').validate()).toBeUndefined()
    expect(f.activate).toBeUndefined()
  })

  it('Input: masks passwords and flattens newlines; numeric type', () => {
    const { get } = setup([
      'Input("pw", "", "password", {minLength: 8})',
      'Input("n", "", "number", {min: 3})',
    ])
    const pw = get('pw')
    pw.set('secret')
    expect(pw.display).toBe('[ •••••• ]')
    expect(pw.display).not.toContain('secret')
    expect(pw.value).toBe('secret')
    expect(pw.validate()).toBe('Must be at least 8 characters')
    const n = get('n')
    n.set('abc')
    expect(n.validate()).toBe('Must be a number')
    n.set(2)
    expect(n.value).toBe('2')
    expect(n.validate()).toBe('Must be at least 3')
  })

  it('never compiles a model-written pattern', () => {
    const spy = vi.spyOn(globalThis, 'RegExp')
    const { get } = setup(['Input("x", "", "text", {pattern: "^(a+)+$"})'])
    const f = get('x')
    f.set('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!')
    expect(f.validate()).toBeUndefined()
    expect(spy.mock.calls.some((c) => c[0] === '^(a+)+$')).toBe(false)
    spy.mockRestore()
  })

  it('$bound Input reads and writes the binding', () => {
    const { get, view } = setup(['Input("email", "", "text", null, $email)'], '$email = "a@b.co"')
    const f = get('email')
    expect(f.value).toBe('a@b.co')
    expect(f.display).toBe('[ a@b.co ]')
    f.set('z@y.io')
    expect(view().store.get('$email')).toBe('z@y.io')
    expect(get('email').display).toBe('[ z@y.io ]')
  })

  it('works outside a form (top-level field state)', () => {
    const { get, view } = setup(['Input("solo")'], '', { form: false })
    get('solo').set('hi')
    expect(view().getFieldValue(undefined, 'solo')).toBe('hi')
  })

  it('TextArea keeps newlines', () => {
    const { get } = setup(['TextArea("bio", "About you", 3, {required: true})'])
    const f = get('bio')
    expect(f.display).toBe('[ ‹About you› ]')
    f.set('line 1\nline 2')
    expect(get('bio').value).toBe('line 1\nline 2')
    expect(get('bio').validate()).toBeUndefined()
  })

  it('DatePicker single: parses, keeps bad input for validate', () => {
    const { get } = setup(['DatePicker("d", "single", {required: true})'])
    let f = get('d')
    expect(f.display).toBe('📅 ‹YYYY-MM-DD›')
    expect(f.validate()).toBe('This field is required')
    f.set('2026-02-30')
    f = get('d')
    expect(f.display).toContain('⚠')
    expect(f.validate()).toBe('Enter a date as YYYY-MM-DD')
    f.set('2026-12-25')
    expect(get('d').value).toBe('2026-12-25')
    expect(get('d').display).toBe('📅 2026-12-25')
    f.set(new Date(2027, 0, 5))
    expect(get('d').value).toBe('2027-01-05')
    expect(get('d').validate()).toBeUndefined()
  })

  it('DatePicker range', () => {
    const { get } = setup(['DatePicker("r", "range", {required: true})'])
    const f = get('r')
    expect(f.display).toBe('📅 ‹YYYY-MM-DD → YYYY-MM-DD›')
    f.set('2026-03-10 to 2026-03-01')
    expect(get('r').value).toEqual({ from: '2026-03-01', to: '2026-03-10' })
    expect(get('r').display).toBe('📅 2026-03-01 → 2026-03-10')
    f.set('2026-03-01')
    expect(get('r').validate()).toBe('Choose a start and end date')
  })

  it('Slider: default, clamp, snap, bar, range thumbs', () => {
    const { get, view } = setup([
      'Slider("vol", "discrete", 0, 10, 2, [4], "Volume", {max: 8})',
      'Slider("price", "continuous", 0, 100, 5, [20, 80])',
    ])
    let vol = get('vol')
    expect(vol.value).toEqual([4])
    expect(view().getFieldValue('f', 'vol')).toEqual([4]) // default hydrated for submit
    expect(vol.display).toMatch(/^Volume {2}0 .*●.* 10 {2}\[ 4 \]$/)
    vol.set('7')
    expect(get('vol').value).toEqual([8])
    vol.set(99)
    vol = get('vol')
    expect(vol.value).toEqual([10])
    expect(vol.validate()).toBe('Must be no more than 8')
    vol.set('abc')
    expect(get('vol').value).toEqual([10])
    const price = get('price')
    price.set('30, 60')
    expect(get('price').value).toEqual([30, 60])
    price.set(55)
    expect(get('price').value).toEqual([30, 55])
    expect(get('price').display).toContain('[ 30 – 55 ]')
  })

  it('Select: options, label/value/index matching, placeholder, required', () => {
    const { get } = setup([
      'Select("plan", [SelectItem("a", "Alpha"), SelectItem("b", "Beta")], "Pick a plan", {required: true})',
    ])
    let f = get('plan')
    expect(f.options).toEqual(['Alpha', 'Beta'])
    expect(f.display).toBe('▾ ‹Pick a plan›  (Alpha | Beta)')
    expect(f.validate()).toBe('This field is required')
    f.set('beta')
    expect(get('plan').value).toBe('b')
    f.set('1')
    expect(get('plan').value).toBe('a')
    f.set('nonsense')
    f = get('plan')
    expect(f.value).toBe('a')
    expect(f.display).toBe('▾ Alpha  (Alpha | Beta)')
    expect(f.validate()).toBeUndefined()
  })

  it('RadioGroup: defaultValue and indicators', () => {
    const { get, view } = setup([
      'RadioGroup("size", [RadioItem("Small", "fits 1", "s"), RadioItem("Large", "fits 4", "l")], "l")',
    ])
    const f = get('size')
    expect(f.value).toBe('l')
    expect(view().getFieldValue('f', 'size')).toBe('l')
    expect(f.display).toBe('○ Small — fits 1\n◉ Large — fits 4')
    f.set('Small')
    expect(get('size').display).toBe('◉ Small — fits 1\n○ Large — fits 4')
  })

  it('$bound RadioGroup', () => {
    const { get, view } = setup(
      ['RadioGroup("size", [RadioItem("S", "", "s"), RadioItem("L", "", "l")], null, null, $size)'],
      '$size = "s"',
    )
    expect(get('size').value).toBe('s')
    get('size').set(2)
    expect(view().store.get('$size')).toBe('l')
  })

  it('CheckBoxGroup: defaults, lists, record, required', () => {
    const { get } = setup([
      'CheckBoxGroup("prefs", [CheckBoxItem("News", "weekly", "news", true), CheckBoxItem("Offers", "", "offers")], {required: true})',
    ])
    let f = get('prefs')
    expect(f.value).toEqual({ news: true, offers: false })
    expect(f.display).toBe('☑ News — weekly\n☐ Offers')
    expect(f.activate).toBeUndefined()
    f.set('none')
    f = get('prefs')
    expect(f.value).toEqual({ news: false, offers: false })
    expect(f.validate()).toBe('At least one option is required')
    f.set('news, 2')
    expect(get('prefs').value).toEqual({ news: true, offers: true })
    f.set({ news: false })
    expect(get('prefs').value).toEqual({ news: false, offers: true })
    expect(get('prefs').validate()).toBeUndefined()
  })

  it('SwitchGroup: single switch toggles on activate; bound', () => {
    const { get, view } = setup(
      ['SwitchGroup("s", [SwitchItem("Dark mode", "", "dark")], "clear", $s)'],
      '$s = {dark: false}',
      { form: false },
    )
    const f = get('s')
    expect(f.display).toBe('◯ off  Dark mode')
    f.activate!()
    expect(view().store.get('$s')).toEqual({ dark: true })
    expect(get('s').display).toBe('⬤ on   Dark mode')
    get('s').set(false)
    expect(get('s').value).toEqual({ dark: false })
  })

  it('Chips: multiple default, toggling via set, disabled items excluded', () => {
    const { get, view } = setup([
      'Chips("tags", "multiple", [ChipItem("js", "JavaScript"), ChipItem("py", "Python"), ChipItem("go", "Go", null, true)], {required: true}, ["js"])',
    ])
    let f = get('tags')
    expect(view().getFieldValue('f', 'tags')).toEqual(['js'])
    expect(f.options).toEqual(['JavaScript', 'Python'])
    expect(f.display).toBe('[✓ JavaScript ] [  Python ] [ Go ⊘ ]')
    f.set('Python, JavaScript')
    expect(get('tags').value).toEqual(['py', 'js'])
    f.set('go')
    expect(get('tags').value).toEqual(['py', 'js'])
    f.set('')
    f = get('tags')
    expect(f.value).toEqual([])
    expect(f.validate()).toBe('This field is required')
  })

  it('OptionCards: single by default with subtitles', () => {
    const { get } = setup([
      'OptionCards("tier", null, [OptionCard("free", "Free", "$0"), OptionCard("pro", "Pro", "$9")], {required: true})',
    ])
    const f = get('tier')
    expect(f.display).toBe('○ Free — $0\n○ Pro — $9')
    expect(f.validate()).toBe('This field is required')
    f.set(['pro'])
    expect(get('tier').value).toBe('pro')
    expect(get('tier').display).toBe('○ Free — $0\n◉ Pro — $9')
    expect(get('tier').validate()).toBeUndefined()
  })

  it('single-item Chips activates as a toggle', () => {
    const { get } = setup(['Chips("agree", "multiple", [ChipItem("yes", "I agree")])'])
    get('agree').activate!()
    expect(get('agree').value).toEqual(['yes'])
    get('agree').activate!()
    expect(get('agree').value).toEqual([])
  })

  it('does not write while streaming', () => {
    const { get, view } = setup(['Input("a")'], '', { streaming: true })
    get('a').set('x')
    expect(view().getFieldValue('f', 'a')).toBeUndefined()
  })
})
