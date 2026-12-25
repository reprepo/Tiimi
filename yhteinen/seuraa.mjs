#!/usr/bin/env node
// Johtajan seuranta Gemini-tiimissä: odottaa taustalla, kunnes johtajalle tulee viesti tai tiimissä tapahtuu jotain,
// mistä käyttäjän pitää tietää. Tulostaa sen ja päättyy, jolloin Antigravity CLI herättää johtajan.
//   seuraa.mjs <tilakansio> <repo> <tmux-istunto> [--heti]     --heti: tulosta odottavat ja päätä
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tila } from './agentit.mjs'
import { tapahtumat } from './esitys.mjs'
import { listaa, lueJson } from './perus.mjs'

const [tilakansio, repo, istunto, valinta] = process.argv.slice(2)
const VALI_MS = Number(process.env.TIIMI_SEURANTAVALI_MS) || 4000
const saapuneet = join(tilakansio, 'viestit', 'johtaja'), luetut = join(saapuneet, 'luetut')
const muistio = join(tilakansio, 'gemini', 'kerrottu.json'), vartija = join(tilakansio, 'gemini', 'seuraa.pid')
mkdirSync(luetut, { recursive: true }); mkdirSync(join(tilakansio, 'gemini'), { recursive: true })
const heti = valinta === '--heti'
if (!heti) writeFileSync(vartija, String(process.pid))

let edelliset = new Set()
for (;;) {
  const ulos = []
  for (const f of listaa(saapuneet).filter(f => f.endsWith('.txt')).sort()) {
    try { renameSync(join(saapuneet, f), join(luetut, f)) } catch { continue } // toinen seuranta ehti ottaa viestin
    ulos.push(readFileSync(join(luetut, f), 'utf8').trim())
  }
  const kerrottu = new Set(lueJson(muistio) ?? [])
  // Raportit näkyvät tilarivillä ja näkymässä "tiimi katso": niihin ei herätetä. Muu kerrotaan, kun se näkyy kahdesti peräkkäin.
  let kaikki = []; try { kaikki = tapahtumat(tila(tilakansio, repo, istunto)) } catch { /* otetut viestit tulostetaan silti */ }
  const nyt = kaikki.filter(t => t.laji !== 'raportti' && !kerrottu.has(t.avain))
  for (const t of nyt) if (heti || t.laji === 'paatos' || edelliset.has(t.avain)) { ulos.push(`[Tiimin tapahtuma] ${t.teksti}`); kerrottu.add(t.avain) }
  edelliset = new Set(nyt.map(t => t.avain))
  if (ulos.length) {
    writeFileSync(muistio, JSON.stringify([...kerrottu].slice(-300)))
    console.log(ulos.join('\n\n'))
    if (!heti) console.log('\nKäsittele nämä ja käynnistä seuranta uudestaan: tiimi seuraa')
    break
  }
  if (heti) { console.log('Ei uusia viestejä eikä tapahtumia.'); break }
  await new Promise(r => setTimeout(r, VALI_MS))
  let haltija = ''; try { haltija = readFileSync(vartija, 'utf8') } catch { /* tilakansio poistettiin */ }
  if (haltija !== String(process.pid)) { console.log('Uudempi seuranta korvasi tämän. Älä käynnistä uutta.'); break }
}
