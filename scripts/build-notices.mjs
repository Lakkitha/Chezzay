// Adds the licences to the built game: the game's own LICENSE, and THIRD-PARTY-NOTICES.txt for the
// libraries and fonts that ship inside it. Runs after `vite build`, so it always matches the installed versions.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const at = (path) => new URL(`../${path}`, import.meta.url)
const read = (path) => readFileSync(at(path), 'utf8')

const { packages } = JSON.parse(read('package-lock.json'))
const shipped = Object.entries(packages).filter(
  // Type packages are only used by the typechecker and never reach the build.
  ([path, info]) => path && !info.dev && !path.includes('/@types/') && !path.endsWith('/csstype'),
)

const sections = shipped.map(([path, info]) => {
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].find((f) => existsSync(at(`${path}/${f}`)))
  if (!file) throw new Error(`No licence file found in ${path}`)
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
  return `${name} ${info.version} (${info.license})\n\n${read(`${path}/${file}`).trim()}`
})

const intro =
  'Chezzay includes the libraries and fonts below. Each one keeps its own licence.\n\n' +
  'Opening names come from lichess-org/chess-openings (CC0, public domain).'
const line = `\n\n${'-'.repeat(78)}\n\n`
writeFileSync(at('dist/THIRD-PARTY-NOTICES.txt'), [intro, ...sections].join(line) + '\n')
copyFileSync(at('LICENSE'), at('dist/LICENSE.txt'))
console.log(`${shipped.length} third-party licences written to dist/THIRD-PARTY-NOTICES.txt`)
