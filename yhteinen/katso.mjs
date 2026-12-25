#!/usr/bin/env node
// "tiimi katso": agenttilista terminaalissa. Toimii Claude- ja Gemini-tiimeille. Vain lukee.
//   katso.mjs <tilakansio> <repo> <tmux-istunto> <tiimi-komento>
import { spawnSync } from 'node:child_process'
import readline from 'node:readline'
import { lue, tila } from './agentit.mjs'
import { ika, jarjesta, kello, listanTila, lyhenna, lyhennaOsat, MERKKI, nappainrivi, neuvo, NIMI, sarakkeet, sarakkeita, tapahtumat, tayta, tilanNimi, tilanVari, toiminta, vari, yhteenveto } from './esitys.mjs'
import { kappale, markdown } from './markdown.mjs'

const [tilakansio, repo, istunto, komento] = process.argv.slice(2)
const VALI_MS = Number(process.env.TIIMI_KATSOVALI_MS) || 3000
if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error('tiimi katso tarvitsee terminaalin. Sama tekstinä: tiimi agentit'); process.exit(1) }

const n = { valittu: '', avoinna: null, valilehti: 'raportit', raportti: 0, vieritys: 0, ilmoitus: '', ilmoitetut: [], virhe: '' } // virhe poistuu, kun luku taas onnistuu
let t = tila(tilakansio, repo, istunto), sisalto = null, ajastin
const nahty = new Set(tapahtumat(t).map(x => x.avain))

const kirjoita = s => process.stdout.write(s)
// Rivitys pois (?7l): leveä merkki rivin lopussa vierittäisi muuten koko näkymää.
const avaaNaytto = () => { kirjoita('\x1b[?1049h\x1b[?25l\x1b[?7l'); process.stdin.setRawMode(true); process.stdin.resume() }
const suljeNaytto = () => { process.stdin.setRawMode(false); process.stdin.pause(); kirjoita('\x1b[?7h\x1b[?25h\x1b[?1049l') }

const rivit = () => jarjesta(t.agentit).flatMap(a => [{ avain: a.nimi, sid: a.sid, ikkuna: a.ikkuna ? a.nimi : '', otsikko: a.nimi, a, syvyys: 0 },
  ...a.alit.map(x => ({ avain: `${a.nimi}/${x.id}`, sid: a.sid, ali: x.id, ikkuna: a.ikkuna ? a.nimi : '', otsikko: x.kuvaus, a: x, syvyys: x.syvyys }))])

function listanRivi(r, leveys, s) {
  const a = r.a, alku = r.syvyys
    ? `${'  '.repeat(r.syvyys)}└ ${MERKKI[a.tila]} ${lyhenna(r.otsikko, Math.max(20, Math.floor(leveys * 0.45)))}  ${NIMI[a.tila]} ${ika(t.aika, a.toimintaAika)}`
    : `${MERKKI[a.tila]} ${tayta(a.nimi, s.nimi)}  ${tayta(listanTila(a), s.tila)}  ${ika(t.aika, a.toimintaAika).padEnd(6)}`
  const loppu = lyhenna(`${r.syvyys ? ' · ' : '  '}${toiminta(a)}`, Math.max(0, leveys - sarakkeita(alku)))
  if (r.avain === n.valittu) return vari(7, tayta(`${alku}${loppu}`, leveys))
  return `${vari(tilanVari(a.tila), lyhenna(alku, leveys))}${vari(2, loppu)}`
}

function piirraLista(leveys, korkeus) {
  const otsikko = `Tiimi ${lyhenna(repo, 24)}`, kaikki = rivit()
  const ulos = [lyhennaOsat([[otsikko, 1], ...yhteenveto(t, leveys - otsikko.length - 2).map(([x, h], i) => [`${i ? ' · ' : '  '}${x}`, h ? 33 : 0])], leveys), '']
  if (!kaikki.length) return [[...ulos, 'Tiimiä ei ole käynnistetty tässä projektissa.', ...kappale('Käynnistä se kirjoittamalla /tiimi Claude Codessa tai Geminissä.', leveys)], 'q lopeta']
  const paatoksia = t.paatokset.length, nayta = korkeus < 16 ? 1 : 3, paatokset = []
  if (paatoksia) {
    paatokset.push('', vari(33, lyhenna('Päätettävää sinulle. Vastaa johtajan istunnossa: /tiimi päätökset', leveys)))
    for (const p of t.paatokset.slice(0, nayta)) paatokset.push(vari(33, lyhenna(`? ${p.kuka}: ${p.kysymys}`, leveys)))
    if (paatoksia > nayta) paatokset.push(vari(33, `  ja ${paatoksia - nayta} muuta`))
  }
  const tilaa = Math.max(1, korkeus - 4 - paatokset.length)
  const i = Math.max(0, kaikki.findIndex(r => r.avain === n.valittu)); n.valittu = kaikki[i].avain
  const alku = Math.max(0, Math.min(i - Math.floor(tilaa / 2), kaikki.length - tilaa)), s = sarakkeet(t.agentit)
  ulos.push(...kaikki.slice(alku, alku + tilaa).map(r => listanRivi(r, leveys, s)), ...paatokset)
  return [ulos, nappainrivi([kaikki.length > tilaa && `${i + 1}/${kaikki.length}`, '↑↓ valitse', 'Enter lue', 'q lopeta', 'a avaa istunto'], leveys)]
}

// Avoin rivi voi puuttua listasta. Valmis aliagentti poistuu siitä hetken päästä, mutta jos koko agentti puuttuu, se on suljettu.
const avoinRivi = r => t.agentit.some(a => a.nimi === r.avain.split('/')[0]) ? r : { ...r, a: { ...r.a, tila: 'suljettu', syy: '' } }

function piirraLuku(leveys, korkeus) {
  const r = avoinRivi(n.avoinna), raportit = sisalto.raportit
  const valittu = raportit[n.raportti], onRaportit = n.valilehti === 'raportit'
  const nimi = lyhenna(r.syvyys ? `${r.ikkuna || r.avain.split('/')[0]} › ${r.otsikko}` : r.otsikko, Math.max(10, leveys - 40))
  const teksti = onRaportit
    ? valittu ? markdown(valittu.teksti, leveys) : ['Ei vielä raportteja. Työvaiheet näkyvät näppäimellä t.']
    : sisalto.vaiheet.flatMap(v => kappale(`${kello(v.aika, t.aika)}  ${v.laji === 'puhe' ? `“${v.teksti}”` : v.teksti}`, leveys, 7).map(x => v.laji === 'teko' || v.laji === 'tapahtuma' ? vari(2, x) : x))
  if (!teksti.length) teksti.push('Ei vielä työvaiheita.')
  const tilaa = Math.max(1, korkeus - 5), enintaan = Math.max(0, teksti.length - tilaa)
  if (n.vieritys === Infinity) n.vieritys = enintaan
  n.vieritys = Math.max(0, Math.min(n.vieritys, enintaan))
  const kohta = enintaan ? ` · ${Math.round(100 * n.vieritys / enintaan)} %` : ''
  const tieto = !onRaportit ? 'Työvaiheet, uusin alimpana' : valittu ? `Raportti ${n.raportti + 1}/${raportit.length} · ${kello(valittu.aika, t.aika)}${valittu.kenelle ? ` · viesti: ${valittu.kenelle}` : ''}` : 'Raportit'
  // Vain ne näppäimet, jotka tässä kohdassa tekevät jotain.
  const nappaimet = ['Esc takaisin', enintaan && '↑↓ vieritä', onRaportit ? 't työvaiheet' : 'r raportit',
    onRaportit && n.raportti < raportit.length - 1 && 'v vanhempi', onRaportit && n.raportti > 0 && 'u uudempi', 'a istunto', 'q lopeta']
  return [[`${vari(1, nimi)}  ${vari(tilanVari(r.a.tila), lyhenna(`${MERKKI[r.a.tila]} ${tilanNimi(r.a)}`, leveys - sarakkeita(nimi) - 2))}`,
    vari(2, lyhenna(tieto, leveys - kohta.length) + kohta), '', ...teksti.slice(n.vieritys, n.vieritys + tilaa)], nappainrivi(nappaimet, leveys)]
}

function piirra() {
  const leveys = process.stdout.columns || 80, korkeus = process.stdout.rows || 24
  let [ulos, alarivi] = (n.avoinna ? piirraLuku : piirraLista)(leveys, korkeus)
  ulos = ulos.slice(0, korkeus - 2)
  while (ulos.length < korkeus - 2) ulos.push('')
  ulos.push(vari(33, lyhenna(n.virhe || n.ilmoitus, leveys)), vari(2, lyhenna(alarivi, leveys)))
  // Tyhjennys ennen tekstiä: täyden rivin jälkeen se pyyhkisi viimeisen merkin.
  kirjoita(`\x1b[H${ulos.map(r => `\x1b[K${r}`).join('\r\n')}`)
}

function lueSisalto(r) { // lukuvirhe ei saa sulkea näkymää: edellinen sisältö jää näkyviin
  try { sisalto = lue(r.sid, r.ali) } catch (v) { sisalto ??= { raportit: [], vaiheet: [] }; n.virhe = `Lokia ei voitu lukea: ${v.message}` }
}

function naytaValilehti(valilehti) { // raportti alkaa alusta, työvaiheissa uusin on alimpana
  n.valilehti = valilehti; n.seuraa = valilehti === 'vaiheet'; n.vieritys = n.seuraa ? Infinity : 0
}
function avaaLuku(r) {
  n.avoinna = r; n.raportti = 0; sisalto = null; lueSisalto(r)
  naytaValilehti(sisalto.raportit.length ? 'raportit' : 'vaiheet')
}

const ilmoitusrivi = x => (x.length ? `${x.length > 1 ? `(${x.length}) ` : ''}${x.at(-1).teksti}` : '')

function paivita() {
  try { t = tila(tilakansio, repo, istunto); n.virhe = '' } catch (v) { n.virhe = `Tilaa ei voitu lukea: ${v.message}`; return piirra() }
  const kaikki = tapahtumat(t, 'sinua'), uudet = kaikki.filter(x => !nahty.has(x.avain))
  // Hoitunut asia poistuu. Raportti jää: uudempi korvaa sen, vaikka sitä ei olisi luettu.
  const auki = n.ilmoitetut.filter(x => x.laji === 'raportti' || kaikki.some(y => y.avain === x.avain))
  if (n.ilmoitus && n.ilmoitus === ilmoitusrivi(n.ilmoitetut)) n.ilmoitus = ilmoitusrivi(auki)
  n.ilmoitetut = auki
  for (const x of uudet) nahty.add(x.avain)
  if (uudet.length) { n.ilmoitetut = uudet; n.ilmoitus = ilmoitusrivi(uudet) }
  if (uudet.some(x => x.laji !== 'raportti')) kirjoita('\x07') // äänimerkki vain, kun käyttäjää tarvitaan: raportti voi odottaa
  if (n.avoinna) {
    const luettava = sisalto.raportit[n.raportti]?.id
    const nyt = rivit().find(r => r.avain === n.avoinna.avain)
    // Tila on uusi, ja /clear vaihtaa tunnisteenkin. Alusta aloitetulla Gemini-istunnolla sitä ei vielä ole.
    if (nyt) n.avoinna = { ...nyt, sid: nyt.sid || n.avoinna.sid }
    lueSisalto(n.avoinna)
    n.raportti = Math.max(0, sisalto.raportit.findIndex(r => r.id === luettava)) // uusi raportti ei vaihda luettavaa
    if (n.seuraa) n.vieritys = Infinity
  }
  piirra()
}

function avaaIstunto() {
  const rivi = n.avoinna ?? rivit().find(r => r.avain === n.valittu), ikkuna = rivi?.ikkuna
  if (!ikkuna) { n.ilmoitus = `Istunnolla ei ole ikkunaa · ${neuvo(t.agentit.find(a => a.nimi === rivi?.avain.split('/')[0]) ?? {})}`; return piirra() }
  clearInterval(ajastin); suljeNaytto()
  const r = spawnSync(komento, ['avaa', ikkuna], { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8' })
  const syy = r.stderr?.trim().split('\n').at(-1).replace(/^tiimi: /, '') // muuten syy jäisi näkymän alle
  n.ilmoitus = r.status ? syy || `Istuntoa ${ikkuna} ei voitu avata` : ''
  avaaNaytto(); kaynnista()
  // Komennon oma viesti jäi näkymän alle: tiimi lopeta <ikkuna> päättää myös katselun.
  if (!t.agentit.some(a => a.nimi === ikkuna)) { n.avoinna = null; n.ilmoitus = `${ikkuna} suljettiin`; piirra() }
}

function kaynnista() { paivita(); ajastin = setInterval(paivita, VALI_MS) }
function lopeta() { clearInterval(ajastin); suljeNaytto(); process.exit(0) }

function nappain(merkki, k = {}) {
  if ((k.ctrl && k.name === 'c') || merkki === 'q') return lopeta()
  n.ilmoitus = n.virhe = ''
  const askel = { up: -1, k: -1, down: 1, j: 1, pageup: -15, pagedown: 15 }[k.name] ?? 0
  if (merkki === 'a') return avaaIstunto()
  if (!n.avoinna) {
    const kaikki = rivit(), i = kaikki.findIndex(r => r.avain === n.valittu)
    if (askel && kaikki.length) n.valittu = kaikki[Math.max(0, Math.min(kaikki.length - 1, i + askel))].avain
    if (k.name === 'escape') return lopeta()
    if (k.name === 'return' && kaikki[i]) {
      if (!kaikki[i].sid) n.ilmoitus = 'Istunto ei ole vielä käynnistynyt'
      else avaaLuku(kaikki[i])
    }
  } else {
    if (askel) { n.vieritys += askel; n.seuraa = false }
    if (merkki === 'r') naytaValilehti('raportit')
    if (merkki === 't') naytaValilehti('vaiheet')
    if (merkki === 'v' && n.raportti < sisalto.raportit.length - 1) { n.raportti++; n.vieritys = 0 }
    if (merkki === 'u' && n.raportti > 0) { n.raportti--; n.vieritys = 0 }
    if (k.name === 'escape') n.avoinna = null
  }
  piirra()
}

readline.emitKeypressEvents(process.stdin, { escapeCodeTimeout: 50 })
process.stdin.on('keypress', nappain)
process.stdout.on('resize', piirra)
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, lopeta)
process.on('uncaughtException', v => { suljeNaytto(); console.error(v); process.exit(1) }) // terminaali ei saa jäädä sekaisin
avaaNaytto(); kaynnista()
