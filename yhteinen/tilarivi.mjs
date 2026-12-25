#!/usr/bin/env node
// Antigravity CLI:n tilarivi. Tiimin istunnossa kirjaa istunnon tilan agenttilistaa varten, johtajan istunnossa näyttää
// tiimin yhteenvedon. Muissa istunnoissa näyttää vain käyttäjän oman tilarivin, joka ajetaan aina ensin.
//   tilarivi.mjs                         agy kutsuu: istunnon tiedot JSONina syötteessä
//   tilarivi.mjs --asetukset [<lupa>]    tiimin istunnon asetukset (agy --settings)
//   tilarivi.mjs --luvat                 käyttäjän lupa-asetus (toolPermission)
//   tilarivi.mjs --asenna | --poista     lisää tilarivin asetuksiin tai palauttaa alkuperäisen
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KOTI, tilatiedosto } from './gemini.mjs'
import { kaynnistyshetki, listaa, lueJson, rivina } from './perus.mjs'

const OSAT = dirname(fileURLToPath(import.meta.url))
const ASETUKSET = join(KOTI, 'settings.json')
const ALKUPERAINEN = join(OSAT, 'alkuperainen-tilarivi.json')
const KOMENTO = `node "${fileURLToPath(import.meta.url)}"`

function kirjoita(nimi, sisalto) { // vaihto nimeämällä; linkki ja tiedoston oikeudet säilyvät
  const polku = existsSync(nimi) ? realpathSync(nimi) : nimi, mode = existsSync(polku) ? statSync(polku).mode & 0o777 : 0o600
  mkdirSync(dirname(polku), { recursive: true }); writeFileSync(`${polku}.${process.pid}`, sisalto, { mode }); renameSync(`${polku}.${process.pid}`, polku)
}
const omaKomento = rivi => String(rivi?.command ?? '').includes('tilarivi.mjs')
const kayttajanRivi = () => {
  const nykyinen = lueJson(ASETUKSET)?.statusLine
  return nykyinen && !omaKomento(nykyinen) ? nykyinen : lueJson(ALKUPERAINEN)?.statusLine ?? null
}
// Ilman käyttäjän omaa komentoa ohjelman tavallinen tilarivi pysyy näkyvissä meidän rivimme kanssa.
// Käyttäjän pois kytkemä rivi ei saa kytkeä pois meidän riviämme: istunnon tila kirjautuu vain sen kautta.
function tiiminRivi(oma) {
  const { enabled, ...muut } = oma ?? {}
  return { ...muut, ...(oma && enabled !== false ? {} : { stack_with_default: true }), type: 'command', command: KOMENTO }
}

// --- Asetukset ----------------------------------------------------------------------------------

function asenna() {
  let asetukset = {}
  if (existsSync(ASETUKSET)) {
    try { asetukset = JSON.parse(readFileSync(ASETUKSET, 'utf8')) } catch { console.error(`asetustiedostoa ei voitu lukea: ${ASETUKSET}`); process.exit(1) }
  }
  if (omaKomento(asetukset.statusLine) && asetukset.statusLine.command === KOMENTO) return
  if (!omaKomento(asetukset.statusLine)) kirjoita(ALKUPERAINEN, JSON.stringify({ statusLine: asetukset.statusLine ?? null }, null, 2))
  kirjoita(ASETUKSET, `${JSON.stringify({ ...asetukset, statusLine: tiiminRivi(kayttajanRivi()) }, null, 2)}\n`)
}
function poista() {
  const asetukset = lueJson(ASETUKSET)
  if (asetukset && omaKomento(asetukset.statusLine)) {
    const oma = lueJson(ALKUPERAINEN)?.statusLine
    if (oma) asetukset.statusLine = oma; else delete asetukset.statusLine
    kirjoita(ASETUKSET, `${JSON.stringify(asetukset, null, 2)}\n`)
  }
  rmSync(ALKUPERAINEN, { force: true })
}

// --- Tilarivi -----------------------------------------------------------------------------------

function agynTunnus() { // agy käynnistää tilarivin yleensä komentotulkin kautta
  let pid = process.ppid
  for (let i = 0; i < 4 && pid > 1; i++) {
    try {
      if (/^agy/.test(readFileSync(`/proc/${pid}/comm`, 'utf8'))) return pid
      pid = Number(/^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0)
    } catch { break }
  }
  return process.ppid
}

// Syötteessä on myös tilin tietoja (sähköposti, käyttöraja): niistä ei tallenneta mitään.
function kirjaaTila(t, tilakansio, nimi) {
  const polku = tilatiedosto(tilakansio, nimi), ennen = lueJson(polku) ?? {}
  const sid = t.conversation_id || ennen.sid || '' // tunnisteeton syöte ei saa hävittää keskustelua: tiimi jatka tarvitsee sen. Tilakin voi puuttua
  const pid = agynTunnus(), nyt = { sid, tila: t.agent_state || ennen.tila || '', lupa: t.tool_confirmation_pending === true }
  const sama = ennen.sid === nyt.sid && ennen.tila === nyt.tila && ennen.lupa === nyt.lupa
  kirjoita(polku, JSON.stringify({ kaynnistetty: ennen.kaynnistetty ?? Date.now(), ...nyt, pid, hetki: kaynnistyshetki(pid), vaihtui: sama ? ennen.vaihtui : Date.now() }))
  // Viesti, jota ei voitu toimittaa kesken kysymyksen tai kirjoittamisen, toimitetaan, kun tila vaihtuu.
  if (listaa(join(tilakansio, 'viestit', nimi)).some(f => f.endsWith('.txt'))) {
    // Komento ajetaan git-hakemistossa: siitä repo löytyy myös alimoduulissa, jonka git-hakemisto on toisen repon sisällä.
    spawn(process.env.TIIMI_KOMENTO || join(homedir(), '.local/bin/tiimi'), ['toimita', nimi], { cwd: dirname(tilakansio), detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
  }
}

async function tiiminYhteenveto(johtaja, leveys) {
  const [{ tila }, { lyhenna, lyhennaOsat, vari, yhteenveto }] = await Promise.all([import('./agentit.mjs'), import('./esitys.mjs')])
  const t = tila(johtaja.tilakansio, johtaja.repo, johtaja.istunto)
  if (!t.agentit.length || t.lopetettu) return ''
  const syyt = t.agentit.filter(a => a.tila === 'tarvitsee').slice(0, 2).map(a => `${a.nimi}: ${a.syy} (tiimi avaa ${a.nimi})`)
  const neuvot = ['avaa lista: tiimi katso', t.agentit.some(a => a.tila === 'kaatunut') && 'palauta: /tiimi jatka', t.paatokset.length && 'vastaa: /tiimi päätökset'].filter(Boolean)
  const alku = 'Tiimi  ', osat = yhteenveto(t, leveys - alku.length), pituus = osat.map(([x]) => x).join(' · ').length
  const samalle = neuvot.length === 1 && !syyt.length && alku.length + pituus + 3 + neuvot[0].length <= leveys
  return [lyhennaOsat([[alku, 0], ...osat.map(([x, huomio], i) => [`${i ? ' · ' : ''}${x}`, huomio ? 33 : 0]), ...(samalle ? [[` · ${neuvot[0]}`, 0]] : [])], leveys),
    ...syyt.map(s => vari(33, lyhenna(`  ! ${s}`, leveys))), ...(samalle ? [] : [lyhenna(`  ${neuvot.join(' · ')}`, leveys)])].join('\n')
}

// Aikaraja lopettaa koko prosessiryhmän: pelkän sh:n jälkeen sen lapsi pitäisi putken auki ja tilarivi odottaisi sitä.
const OMA_ENINTAAN_MS = Number(process.env.TIIMI_OMA_TILARIVI_MS) || 3500
const ajaOma = (rivi, syote) => new Promise(valmis => {
  if (!rivi?.command || rivi.enabled === false) return valmis('')
  const p = spawn('sh', ['-c', String(rivi.command).replace(/^~(?=\/)/, homedir())], { stdio: ['pipe', 'pipe', 'ignore'], detached: true })
  let ulos = ''
  const loppu = () => { clearTimeout(raja); valmis(ulos.replace(/\n+$/, '')) }
  const raja = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL') } catch { /* päättyi juuri */ } p.stdout.destroy(); loppu() }, OMA_ENINTAAN_MS)
  p.stdout.setEncoding('utf8').on('data', d => { ulos += d })
  p.on('error', loppu).on('close', loppu)
  p.stdin.on('error', () => {}).end(syote)
})

async function tilarivi() {
  let syote = ''
  for await (const pala of process.stdin.setEncoding('utf8')) syote += pala
  let luettu = null; try { luettu = JSON.parse(syote) } catch { /* näytetään silti käyttäjän oma rivi */ }
  const t = luettu ?? {}
  const { TIIMI_NIMI: nimi, TIIMI_TILAKANSIO: tilakansio } = process.env
  if (luettu && nimi && tilakansio && /^[\w-]+$/.test(nimi)) try { kirjaaTila(t, tilakansio, nimi) } catch { /* lista näyttää vanhan tilan */ }
  const sid = /^[\w-]+$/.test(t.conversation_id ?? '') ? t.conversation_id : ''
  const johtaja = sid && lueJson(join(OSAT, 'johtajat', `${sid}.json`))
  const [oma, tiimi] = await Promise.all([ajaOma(kayttajanRivi(), syote), johtaja ? tiiminYhteenveto(johtaja, Number(t.terminal_width) || Infinity).catch(() => '') : ''])
  process.stdout.write([oma, tiimi].filter(Boolean).join('\n'))
}

const [valinta, arvo] = process.argv.slice(2)
if (valinta === '--asenna') asenna()
else if (valinta === '--poista') poista()
else if (valinta === '--luvat') console.log(rivina(lueJson(ASETUKSET)?.toolPermission ?? 'request-review'))
else if (valinta === '--asetukset') console.log(JSON.stringify({ statusLine: tiiminRivi(kayttajanRivi()), ...(arvo ? { toolPermission: arvo } : {}) }))
else await tilarivi()
