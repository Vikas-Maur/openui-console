import { ArrowUpRight, Copy, createElement, Flame } from 'lucide'
import { version } from '../package.json'
import { knot } from './knot'
import './style.css'
import { touch } from './touch'
import './console'
import './gallery'

const install = document.querySelector('button')!
const label = install.querySelector('span')!
install.querySelector('i')!.replaceWith(createElement(Copy))
document.querySelector('.vote b')!.replaceWith(createElement(Flame))
for (const icon of document.querySelectorAll('nav a i')) icon.replaceWith(createElement(ArrowUpRight))
const command = `npm install https://github.com/Vikas-Maur/openui-console/releases/download/v${version}/openui-console-${version}.tgz`
install.title = command
let timer = 0
install.onclick = async () => {
  try {
    await navigator.clipboard.writeText(command)
    label.textContent = 'Copied'
    clearTimeout(timer)
    timer = window.setTimeout(() => (label.textContent = 'npm install'), 1800)
  } catch {
    window.prompt('Copy the npm install command', command)
  }
}
const keys = document.querySelector('.keys')!
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const firefox = /Firefox\//.test(navigator.userAgent)
const safari = /Safari\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent)
const shortcut = [mac ? '⌥ Option' : 'Ctrl', mac ? '⌘ Cmd' : 'Shift', firefox ? 'K' : safari ? 'C' : 'J']
if (!touch) {
  keys.querySelectorAll('kbd').forEach((key, i) => (key.textContent = shortcut[i]))
  keys.setAttribute('aria-label', shortcut.join(' + '))
}
knot(document.querySelector('canvas')!)
