#!/usr/bin/env node
// "tiimi katso": agenttilista terminaalissa. Toimii Claude- ja Gemini-tiimeille. Vain lukee.
//   katso.mjs <tilakansio> <repo> <tmux-istunto> <tiimi-komento>
import { spawnSync } from 'node:child_process'
import readline from 'node:readline'
import { lue, tila } from './agentit.mjs'
import { ika, jarjesta, lyhenna, lyhennaOsat, MERKKI, NIMI, tapahtumat, tilanVari, vari, yhteenveto } from './esitys.mjs'

const [tilakansio, repo, istunto, komento] = process.argv.slice(2)
if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error('tiimi katso tarvitsee terminaalin. Sama tekstinä: tiimi agentit'); process.exit(1) }

const n = { valittu: '', avoinna: null, valilehti: 'raportit', raportti: 0, vieritys: 0, ilmoitus: '' }
let t = tila(tilakansio, repo, istunto), sisalto = null, ajastin
const nahty = new Set(tapahtumat(t).map(x => x.avain))

const kirjoita = s => process.stdout.write(s)
// Rivitys pois (?7l): leveä merkki rivin lopussa vierittäisi muuten koko näkymää.
const avaaNaytto = () => { kirjoita('\x1b[?1049h\x1b[?25l\x1b[?7l'); process.stdin.setRawMode(true); process.stdin.resume() }
const suljeNaytto = () => { process.stdin.setRawMode(false); process.stdin.pause(); kirjoita('\x1b[?7h\x1b[?25h\x1b[?1049l') }

const rivit = () => jarjesta(t.agentit).flatMap(a => [{ avain: a.nimi, sid: a.sid, ikkuna: a.ikkuna ? a.nimi : '', otsikko: a.nimi, a, syvyys: 0 },
  ...a.alit.map(x => ({ avain: `${a.nimi}/${x.id}`, sid: a.sid, ali: x.id, ikkuna: a.ikkuna ? a.nimi : '', otsikko: x.kuvaus, a: x, syvyys: x.syvyys }))])

function rivita(teksti, leveys) {
  return teksti.split('\n').flatMap(r => {
    const ulos = []; let jaljella = r.replace(/\t/g, '  ')
    while ([...jaljella].length > leveys) {
      const pala = [...jaljella].slice(0, leveys).join(''), vali = pala.lastIndexOf(' ')
      const raja = vali > leveys / 2 ? vali : pala.length
      ulos.push(jaljella.slice(0, raja)); jaljella = jaljella.slice(raja).replace(/^ /, '')
    }
    return [...ulos, jaljella]
  })
}

function piirra() {
  const leveys = process.stdout.columns || 80, korkeus = process.stdout.rows || 24
  const kello = aika => aika ? new Date(aika).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' }) : ''
  let ulos = [], alarivi
  if (!n.avoinna) {
    ulos.push(lyhennaOsat([[`Tiimi ${repo}`, 1], ...yhteenveto(t).map(([x, h], i) => [`${i ? ' · ' : '  '}${x}`, h ? 33 : 0])], leveys), '')
    const kaikki = rivit(), tilaa = korkeus - 5 - Math.min(3, t.paatokset.length)
    const i = Math.max(0, kaikki.findIndex(r => r.avain === n.valittu)); n.valittu = kaikki[i]?.avain ?? ''
    const alku = Math.max(0, Math.min(i - Math.floor(tilaa / 2), kaikki.length - tilaa))
    for (const r of kaikki.slice(alku, alku + tilaa)) {
      const nimi = `${'  '.repeat(r.syvyys)}${r.syvyys ? '└ ' : ''}${MERKKI[r.a.tila]} ${r.otsikko}`
      const teksti = `${lyhenna(nimi, 32).padEnd(33)}${lyhenna(`${NIMI[r.a.tila]}${r.a.syy ? `: ${r.a.syy}` : ''}`, 28).padEnd(29)}${ika(t.aika, r.a.toimintaAika).padEnd(8)}${r.a.toiminta}`
      ulos.push(r.avain === n.valittu ? vari(7, lyhenna(teksti, leveys).padEnd(leveys)) : vari(tilanVari(r.a.tila), lyhenna(teksti, leveys)))
    }
    if (!kaikki.length) ulos.push('Tiimiä ei ole käynnistetty.')
    for (const p of t.paatokset.slice(0, 3)) ulos.push(vari(33, lyhenna(`? ${p.kuka}: ${p.kysymys}`, leveys)))
    alarivi = '↑↓ valitse · Enter lue · a avaa istunto · q lopeta'
  } else {
    const r = rivit().find(x => x.avain === n.avoinna.avain) ?? n.avoinna, raportit = sisalto.raportit
    const valittu = raportit[n.raportti]
    const tilanNimi = `  ${NIMI[r.a.tila]}`
    ulos.push(`${vari(1, lyhenna(r.otsikko, leveys - tilanNimi.length))}${vari(tilanVari(r.a.tila), tilanNimi)}`)
    ulos.push(n.valilehti === 'raportit'
      ? vari(2, valittu ? `Raportti ${n.raportti + 1}/${raportit.length} · ${kello(valittu.aika)}${valittu.kenelle ? ` · viesti: ${valittu.kenelle}` : ''}` : 'Ei vielä raportteja')
      : vari(2, 'Työvaiheet, uusin alimpana'), '')
    const teksti = n.valilehti === 'raportit' ? rivita(valittu?.teksti ?? '', leveys) : sisalto.vaiheet.flatMap(v => rivita(`${kello(v.aika)}  ${v.teksti}`, leveys))
    const tilaa = korkeus - 5, enintaan = Math.max(0, teksti.length - tilaa)
    if (n.vieritys === Infinity) n.vieritys = enintaan
    n.vieritys = Math.max(0, Math.min(n.vieritys, enintaan))
    ulos.push(...teksti.slice(n.vieritys, n.vieritys + tilaa))
    alarivi = `r raportit · t työvaiheet · v/u vanhempi/uudempi · ↑↓ vieritä · a avaa istunto · Esc takaisin${enintaan ? ` · ${Math.round(100 * n.vieritys / enintaan)} %` : ''}`
  }
  ulos = ulos.slice(0, korkeus - 2)
  while (ulos.length < korkeus - 2) ulos.push('')
  ulos.push(vari(33, lyhenna(n.ilmoitus, leveys)), vari(2, lyhenna(alarivi, leveys)))
  // Tyhjennys ennen tekstiä: täyden rivin jälkeen se pyyhkisi viimeisen merkin.
  kirjoita(`\x1b[H${ulos.map(r => `\x1b[K${r}`).join('\r\n')}`)
}

function paivita() {
  t = tila(tilakansio, repo, istunto)
  const uudet = tapahtumat(t).filter(x => !nahty.has(x.avain))
  for (const x of uudet) nahty.add(x.avain)
  if (uudet.length) { n.ilmoitus = `${uudet.length > 1 ? `(${uudet.length}) ` : ''}${uudet.at(-1).teksti}`; kirjoita('\x07') }
  if (n.avoinna) {
    const luettava = sisalto.raportit[n.raportti]?.id, pohjalla = n.valilehti === 'vaiheet'
    sisalto = lue(n.avoinna.sid, n.avoinna.ali)
    n.raportti = Math.max(0, sisalto.raportit.findIndex(r => r.id === luettava)) // uusi raportti ei vaihda luettavaa
    if (pohjalla && n.seuraa) n.vieritys = Infinity
  }
  piirra()
}

function avaaIstunto() {
  const ikkuna = (n.avoinna ?? rivit().find(r => r.avain === n.valittu))?.ikkuna
  if (!ikkuna) { n.ilmoitus = 'Istunnolla ei ole ikkunaa. Palauta se: tiimi jatka'; return piirra() }
  clearInterval(ajastin); suljeNaytto()
  const r = spawnSync(komento, ['avaa', ikkuna], { stdio: 'inherit' })
  n.ilmoitus = r.status ? `Istuntoa ${ikkuna} ei voitu avata` : ''
  avaaNaytto(); kaynnista()
}

function kaynnista() { paivita(); ajastin = setInterval(paivita, 3000) }
function lopeta() { clearInterval(ajastin); suljeNaytto(); process.exit(0) }

function nappain(merkki, k = {}) {
  if ((k.ctrl && k.name === 'c') || merkki === 'q') return lopeta()
  n.ilmoitus = ''
  const askel = { up: -1, k: -1, down: 1, j: 1, pageup: -15, pagedown: 15 }[k.name] ?? 0
  if (merkki === 'a') return avaaIstunto()
  if (!n.avoinna) {
    const kaikki = rivit(), i = kaikki.findIndex(r => r.avain === n.valittu)
    if (askel && kaikki.length) n.valittu = kaikki[Math.max(0, Math.min(kaikki.length - 1, i + askel))].avain
    if (k.name === 'escape') return lopeta()
    if (k.name === 'return' && kaikki[i]) {
      if (!kaikki[i].sid) n.ilmoitus = 'Istunto ei ole vielä käynnistynyt'
      else { n.avoinna = kaikki[i]; n.raportti = 0; n.vieritys = 0; sisalto = lue(kaikki[i].sid, kaikki[i].ali); n.valilehti = sisalto.raportit.length ? 'raportit' : 'vaiheet'; n.seuraa = true; if (n.valilehti === 'vaiheet') n.vieritys = Infinity }
    }
  } else {
    if (askel) { n.vieritys += askel; n.seuraa = false }
    if (merkki === 'r') { n.valilehti = 'raportit'; n.vieritys = 0 }
    if (merkki === 't') { n.valilehti = 'vaiheet'; n.vieritys = Infinity; n.seuraa = true }
    if (merkki === 'v' && n.raportti < sisalto.raportit.length - 1) { n.raportti++; n.vieritys = 0 }
    if (merkki === 'u' && n.raportti > 0) { n.raportti--; n.vieritys = 0 }
    if (k.name === 'escape') n.avoinna = null
  }
  piirra()
}

readline.emitKeypressEvents(process.stdin, { escapeCodeTimeout: 50 })
process.stdin.on('keypress', nappain)
process.stdout.on('resize', piirra)
for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, lopeta)
avaaNaytto(); kaynnista()
