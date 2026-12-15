// The shortcut that opens the Console here, for this browser and platform.
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const firefox = /Firefox\//.test(navigator.userAgent)
const safari = /Safari\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent)
export const shortcut = [
  mac ? '⌥ Option' : 'Ctrl',
  mac ? '⌘ Cmd' : 'Shift',
  firefox ? 'K' : safari ? 'C' : 'J',
]
