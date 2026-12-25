#!/usr/bin/env node
// Kopioi tiedoston yhteinen/esitys.mjs agenttilistan lisäosaan. Lisäosa asennetaan omaan kansioonsa, joten se ei voi tuoda sitä muualta.
//   node tyokalut/lisaosan-esitys.mjs             kirjoita kopio
//   node tyokalut/lisaosan-esitys.mjs --tarkista  paluuarvo 1, jos kopio ei ole ajan tasalla
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LAHDE = 'yhteinen/esitys.mjs', KOPIO = 'claude/tiimi/lisaosat/tiimi-agentit/hooks/esitys.mjs'
const polku = p => fileURLToPath(new URL(`../${p}`, import.meta.url))

const uusi = `// Tuotettu tiedostosta ${LAHDE}, ei muokata käsin. Päivitys: node tyokalut/lisaosan-esitys.mjs\n${readFileSync(polku(LAHDE), 'utf8')}`
const ajanTasalla = existsSync(polku(KOPIO)) && readFileSync(polku(KOPIO), 'utf8') === uusi
if (process.argv.includes('--tarkista')) {
  if (!ajanTasalla) { console.error(`${KOPIO} ei ole ajan tasalla. Aja: node tyokalut/lisaosan-esitys.mjs`); process.exit(1) }
} else {
  if (!ajanTasalla) writeFileSync(polku(KOPIO), uusi)
  console.log(`${KOPIO}: ${ajanTasalla ? 'ajan tasalla' : 'päivitetty'}`)
}
