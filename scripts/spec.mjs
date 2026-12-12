// Run in an isolated directory with @openuidev/react-ui@0.20.3 installed.
// node spec.mjs > /path/to/src/spec.json
import { openuiLibrary } from '@openuidev/react-ui/genui-lib'
console.log(JSON.stringify(openuiLibrary.toSpec(), null, 2))
