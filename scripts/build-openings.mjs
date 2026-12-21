// Replays every lichess opening line and stores its final position with its ECO code and name.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Chess } from 'chess.js'

const root = new URL('../', import.meta.url)
const openings = {}
let lines = 0

for (const volume of 'abcde') {
  const rows = readFileSync(new URL(`data/openings-tsv/${volume}.tsv`, root), 'utf8').trim().split(/\r?\n/).slice(1)
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t')
    const chess = new Chess()
    chess.loadPgn(pgn)
    const epd = chess.fen().split(' ').slice(0, 4).join(' ')
    if (openings[epd]) console.warn(`Duplicate position: ${name} / ${openings[epd][1]}`)
    openings[epd] = [eco, name]
    lines++
  }
}

mkdirSync(new URL('src/data/', root), { recursive: true })
writeFileSync(new URL('src/data/openings.json', root), JSON.stringify(openings))
console.log(`${lines} lines, ${Object.keys(openings).length} positions`)
