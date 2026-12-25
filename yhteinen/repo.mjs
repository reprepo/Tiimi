#!/usr/bin/env node
// Git-repon luominen käyttäjän kansioon. Verkkoa ei käytetä eikä etärepoa luoda.
//   repo.mjs tarkista [--ota <polku>]... [--jata <polku>]... [--kaikki]     kertoo, mitä tallennettaisiin; ei muuta mitään
//   repo.mjs luo <tunnus> [samat valinnat] [--nimi "<nimi>"]                luo repon ja ensimmäisen version
// Tunnus tulee tarkistuksesta. Jos tiedostot tai valinnat ovat muuttuneet sen jälkeen, luo kieltäytyy: käyttäjä on hyväksynyt toisen listan.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, lstatSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'

const ISO = 50 * 1024 * 1024, LUETAAN = 1024 * 1024, RIVEJA = 40
const KESKEN = '.tiimi-repo-' // tekeillä olevan repon kansio

// Nimet käsitellään tavuina (latin1), koska kaikki tiedostonimet eivät ole UTF-8:aa. Näytettäessä ne tulkitaan UTF-8:ksi.
const tavuina = s => Buffer.from(s).toString('latin1')
const polku = n => Buffer.from(n, 'latin1')
const nayta = n => polku(n).toString('utf8').replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')

class Este extends Error {}
const este = teksti => { throw new Este(teksti) }

// --- Git ----------------------------------------------------------------------------------------

const YMPARISTO = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|OBJECT_DIRECTORY|NAMESPACE)$/.test(k)))
function git(args, { ok = true, env = {} } = {}) {
  const r = spawnSync('git', args, { env: { ...YMPARISTO, LC_ALL: 'C', ...env }, encoding: 'latin1', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] })
  if (r.error?.code === 'ENOENT') este('git puuttuu. Asenna se, esimerkiksi: sudo apt install git')
  if (ok && (r.error || r.status !== 0)) {
    const komento = args.find((a, i) => !a.startsWith('-') && !/^-[cC]$/.test(args[i - 1] ?? ''))
    este(`git ${komento} ei onnistunut: ${r.signal ? 'se keskeytettiin' : nayta(String(r.stderr || r.error || '').trim()) || `koodi ${r.status}`}`)
  }
  return { koodi: r.status, ulos: r.stdout ?? '', virhe: polku(r.stderr ?? '').toString().trim() }
}
const nollista = s => s.split('\0').filter(Boolean)
const asetus = nimi => { const r = git(['config', '--get', nimi], { ok: false }); return r.koodi === 0 ? r.ulos.trim() : '' }

/** Väliaikainen git-hakemisto kansion ulkopuolella: sen avulla git luettelee tiedostot niin, ettei kansioon kirjoiteta mitään. */
function luettele(kansio) {
  const omat = join(kansio, '.git', 'info', 'exclude') // repo, jossa ei ole vielä versioita
  const vali = mkdtempSync(join(tmpdir(), 'tiimi-repo-'))
  try {
    git(['init', '-q', '--bare', vali]); git(['--git-dir', vali, 'config', 'core.bare', 'false'])
    return nollista(git([`--git-dir=${vali}`, `--work-tree=${kansio}`, 'ls-files', '-z', '--others', '--exclude-standard', ...(existsSync(omat) ? [`--exclude-from=${omat}`] : [])]).ulos)
      .filter(n => !n.startsWith(KESKEN))
  } finally { rmSync(vali, { recursive: true, force: true }) }
}

// --- Kansio -------------------------------------------------------------------------------------

/** Syy, miksi tähän kansioon ei koskaan luoda repoa. */
function kielletty(kansio, koti) {
  const kodista = relative(kansio, koti)
  if (kansio === koti) return 'kansio on kotihakemistosi'
  if (!kodista.startsWith('..')) return 'kotihakemistosi on tämän kansion sisällä'
  if (dirname(kansio) === '/') return 'kansio on levyn juuressa'
  if (/^\/(etc|usr|var|bin|sbin|lib|lib64|boot|dev|proc|sys|run|opt|root)\//.test(kansio) && relative(koti, kansio).startsWith('..')) return 'kansio kuuluu käyttöjärjestelmälle'
  if (/^\/mnt\/[a-z]$/i.test(kansio)) return 'kansio on Windowsin levyn juuri'
  if (/^\/mnt\/[a-z]\/users(\/[^/]+)?$/i.test(kansio)) return 'kansio on Windowsin käyttäjäkansio'
  if (/^\/mnt\/[a-z]\/(windows|program files( \(x86\))?|programdata)(\/|$)/i.test(kansio)) return 'kansio kuuluu Windowsille'
  const ali = relative(koti, kansio)
  if (/^\.[^./]/.test(ali)) return `kansio on ohjelmien asetuskansiossa ~/${ali.split('/')[0]}`
  return ''
}

/** Kansion tila: uusi, tyhja-repo (ei vielä yhtään versiota), valmis tai sisalla. */
function kansionTila(kansio) {
  const r = git(['rev-parse', '--show-toplevel'], { ok: false })
  if (r.koodi !== 0) {
    if (/not a git repository/.test(r.virhe) && !existsSync(join(kansio, '.git'))) return { tila: 'uusi' }
    este(`git ei avaa tätä kansiota. Gitin viesti:\n${r.virhe}`)
  }
  const juuri = polku(r.ulos.replace(/\n$/, '')).toString()
  if (juuri !== kansio) return { tila: 'sisalla', juuri }
  return { tila: git(['rev-parse', '-q', '--verify', 'HEAD'], { ok: false }).koodi === 0 ? 'valmis' : 'tyhja-repo', juuri }
}

// --- Mitä jätetään pois -------------------------------------------------------------------------

const RIIPPUVUUS = new Set(['node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.nuxt', '.svelte-kit', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.tox'])
// Näillä nimillä voi olla myös omia tiedostoja: kansio on käännöstulos vain, jos vieressä on sen työkalun tiedosto.
const KAANNOS = { target: ['Cargo.toml', 'pom.xml'], dist: ['package.json', 'setup.py', 'pyproject.toml'], build: ['package.json', 'build.gradle', 'build.gradle.kts', 'setup.py', 'pyproject.toml', 'CMakeLists.txt'],
  bin: ['*.csproj'], obj: ['*.csproj'] }
const ROSKA = /^(\.DS_Store|Thumbs\.db|desktop\.ini|~\$.*)$/is // s: nimessä voi olla rivinvaihto
const MALLI = /\.(example|sample|template|dist|malli|esimerkki)$/is
const SALAISUUS = /^(\.env\..+|.*\.env|\.envrc|\.netrc|_netrc|\.pgpass|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)|.*\.(p12|pfx|jks|keystore|kdbx?|ppk)|(credentials|client_secret.*|service[-_]?account.*|secrets?)\.(json|ya?ml|toml|ini|txt))$/is
const SISALTO = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'yksityinen avain'], [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, 'AWS-tunnus'], [/\bgh[pousr]_[A-Za-z0-9]{36}/, 'GitHub-tunnus'], [/\bgithub_pat_[A-Za-z0-9_]{50}/, 'GitHub-tunnus'],
  [/\bsk-(ant-|proj-)[A-Za-z0-9_-]{20}/, 'tekoälypalvelun avain'], [/\bxox[abprs]-[A-Za-z0-9-]{10}/, 'Slack-tunnus'], [/\bAIza[A-Za-z0-9_-]{35}/, 'Google-avain'], [/_authToken\s*=\s*[^\s$]/, 'npm-tunnus'],
]

function alku(kansio, n, tavuja) {
  const fd = openSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(n)]), 'r')
  try { const p = Buffer.alloc(tavuja); return p.toString('latin1', 0, readSync(fd, p, 0, tavuja, 0)) } finally { closeSync(fd) }
}
function salaisuus(kansio, n, tieto) {
  const nimi = n.split('/').pop()
  if (!MALLI.test(nimi) && SALAISUUS.test(nimi)) return 'nimi viittaa salaisuuteen'
  if (!tieto.isFile() || !tieto.size) return ''
  if (/\.key$/i.test(nimi)) return alku(kansio, n, 2) === 'PK' ? '' : 'nimi viittaa salaisuuteen' // Keynote-esitys on zip-tiedosto
  if (tieto.size > LUETAAN) return ''
  const teksti = alku(kansio, n, tieto.size)
  if (teksti.includes('\0')) return ''
  for (const [ehto, mika] of SISALTO) { const m = ehto.exec(teksti); if (m) return `sisältää: ${mika}, rivi ${teksti.slice(0, m.index).split('\n').length}` }
  return ''
}

// Rivi, joka tarkoittaa .gitignoressa täsmälleen tätä polkua. Rivinvaihtoa ei voi kirjoittaa, mutta ? vastaa sitä.
const saanto = n => `/${n.replace(/[\\*?[\]]/g, '\\$&').replace(/[\n\r]/g, '?').replace(/ $/, '\\ ')}`

/** Jakaa tiedostot tallennettaviin ja pois jätettäviin. Ei muuta mitään. */
export function suunnittele(kansio, { ota = [], jata = [] } = {}) {
  const kaikki = luettele(kansio), nimet = new Set(kaikki)
  const siisti = p => tavuina(p).replace(/^(\.\/)+/, '').replace(/\/+$/, '')
  ota = ota.map(siisti); jata = jata.map(siisti)
  const viereinen = new Set(kaikki.map(n => { const v = n.lastIndexOf('/'); return n.slice(0, v + 1) + (n.endsWith('.csproj') ? '*.csproj' : n.slice(v + 1)) }))
  const otetut = new Set()
  const kansiosta = n => { // ylin osa polusta, joka on riippuvuus- tai käännöskansio
    const osat = n.split('/')
    for (let i = 0; i < osat.length - 1; i++) {
      const yla = osat.slice(0, i).map(o => `${o}/`).join(''), p = yla + osat[i]
      const riippuvuus = RIIPPUVUUS.has(osat[i])
      if (!riippuvuus && !(Object.hasOwn(KAANNOS, osat[i]) && KAANNOS[osat[i]].some(v => viereinen.has(yla + v)))) continue
      if (ota.includes(p)) { otetut.add(p); continue }
      return riippuvuus ? { polku: p, syy: 'asentuu tai syntyy uudelleen', saanto: `${osat[i]}/` } : { polku: p, syy: 'käännöstulos', saanto: `${saanto(p)}/` }
    }
  }
  const pois = new Map(), repot = []
  const jataPois = (p, tiedot, koko = 0) => { const x = pois.get(p) ?? { polku: p, ...tiedot, maara: 0, koko: 0 }; x.maara++; x.koko += koko; pois.set(p, x) }
  const ehdolla = []
  for (const n of kaikki) {
    const oma = jata.find(j => n === j || n.startsWith(`${j}/`))
    const k = oma === undefined ? kansiosta(n) : null
    if (n.endsWith('/') && oma === undefined && !k) { repot.push(n.slice(0, -1)); continue }
    let tieto; try { tieto = lstatSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(n)])) } catch { este(`tiedostoa ei voi lukea: ${nayta(n)}`) }
    if (oma !== undefined) { jataPois(oma, { syy: 'oma valinta', saanto: saanto(oma) + (n === oma ? '' : '/') }, tieto.size); continue }
    if (k) { jataPois(k.polku, { syy: k.syy, saanto: k.saanto, kansio: true }, tieto.size); continue }
    let syy = ''
    const nimi = n.split('/').pop()
    try { syy = ROSKA.test(nimi) ? 'järjestelmän aputiedosto' : salaisuus(kansio, n, tieto) || (tieto.size > ISO ? 'iso tiedosto' : '') } catch (e) { este(`tiedostoa ei voi lukea: ${nayta(n)} (${e.code ?? e.message})`) }
    if (syy && !ota.includes(n)) { jataPois(n, { syy, saanto: ROSKA.test(nimi) && !nimi.startsWith('~') ? nimi : /^\.env(\..+)?$|\.env$/s.test(nimi) ? null : saanto(n) }, tieto.size); continue }
    if (syy) otetut.add(n)
    ehdolla.push({ nimi: n, koko: tieto.size, aika: tieto.mtimeMs })
  }
  for (const o of ota) if (!otetut.has(o)) este(`--ota ${nayta(o)}: polku ei ole pois jätettävien listalla`)
  for (const j of jata) if (!pois.has(j)) este(`--jata ${nayta(j)}: polkua ei löydy tallennettavista`)
  const saannot = [...new Set([...pois.values()].filter(p => p.saanto).map(p => p.saanto))]
  if ([...pois.values()].some(p => p.saanto === null)) { // .env-tiedostot: sääntö koskee myös myöhemmin syntyviä
    saannot.push('*.env', '.env.*')
    for (const { nimi } of ehdolla) { const v = nimi.split('/').pop(); if (/^\.env\..+|\.env$/s.test(v)) saannot.push(`!${saanto(nimi)}`) }
  }
  for (const o of ota) if (!saannot.includes(`!${saanto(o)}`)) saannot.push(`!${saanto(o)}${nimet.has(o) ? '' : '/'}`)
  return { ota: ehdolla, pois: [...pois.values()], repot, saannot }
}

/** Kansion tarkistus: voiko repon luoda, mitä siihen tulee ja listan tunnus. */
export function tarkista(kansio, valinnat = {}) {
  const koti = realpathSync(homedir()), t = kansionTila(kansio)
  if (t.tila === 'valmis' || t.tila === 'sisalla') return { ...t, kansio }
  const syy = kielletty(kansio, koti)
  if (syy) este(`tähän kansioon ei luoda repoa: ${syy}.\nSiirry projektin omaan kansioon tai tee sille uusi kansio.`)
  const s = suunnittele(kansio, valinnat)
  if (s.repot.length) este(`kansiossa on jo git-repoja, joten yhteistä ei luoda:\n${s.repot.map(r => `  ${nayta(r)}`).join('\n')}\nAvaa istunto siinä kansiossa, jossa haluat työskennellä.`)
  const huomiot = []
  if (/^\/mnt\/[a-z]\//i.test(kansio)) huomiot.push('Kansio on Windowsin levyllä. Git ja testit voivat olla siellä hitaampia kuin Linuxin puolella.')
  const pilvi = /\/(OneDrive|Dropbox|Google Drive|iCloudDrive|Nextcloud)[^/]*(\/|$)/i.exec(`${kansio}/`)
  if (pilvi) huomiot.push(`Kansio synkronoituu pilveen (${pilvi[1]}): synkronointi voi sotkea repon ja vie myös sen verkkoon.`)
  const tunnus = createHash('sha256').update(JSON.stringify([kansio, t.tila, s.ota, s.pois.map(p => p.polku), s.saannot])).digest('hex').slice(0, 12)
  return { ...t, ...s, kansio, huomiot, tunnus, nimi: nimiGitissa() }
}

const nimiGitissa = () => process.env.GIT_AUTHOR_NAME || polku(asetus('user.name')).toString()
const paikallinenOsoite = nimi => `${nimi.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'kayttaja'}@tiimi.invalid`

// --- Luominen -----------------------------------------------------------------------------------

export function luo(kansio, tunnus, valinnat = {}) {
  const t = tarkista(kansio, valinnat)
  if (t.tila === 'valmis' || t.tila === 'sisalla') este('kansio on jo git-repossa, mitään ei tehty')
  if (t.tunnus !== tunnus) este('tiedostot tai valinnat ovat muuttuneet listan näyttämisen jälkeen, mitään ei tehty.\nAja tiimi repo tarkista uudestaan ja näytä uusi lista käyttäjälle.')
  const nimi = t.nimi || (valinnat.nimi ?? '').trim()
  if (!nimi) este('git ei tiedä nimeäsi. Lisää valinta --nimi "<nimi>": se tallennetaan vain tähän repoon.')
  if (/[<>\u0000-\u001f]/.test(nimi) || !/[\p{L}\p{N}]/u.test(nimi)) este('nimessä pitää olla kirjaimia, eikä siinä saa olla merkkejä < ja >')
  const osoite = process.env.GIT_AUTHOR_EMAIL || asetus('user.email') ? '' : paikallinenOsoite(nimi)

  const uusi = t.tila === 'uusi', ohita = join(kansio, '.gitignore')
  let vanha = null
  try { if (!lstatSync(ohita).isFile()) este('.gitignore ei ole tavallinen tiedosto'); vanha = readFileSync(ohita) } catch (e) { if (e.code !== 'ENOENT') throw e }
  // Uusi repo tehdään valmiiksi sivussa ja nimetään lopuksi: keskeytys ei jätä kansioon puolivalmista repoa.
  const hakemisto = uusi ? mkdtempSync(join(kansio, KESKEN)) : join(kansio, '.git')
  const g = uusi ? [`--git-dir=${hakemisto}`, `--work-tree=${kansio}`] : ['-C', kansio]
  const hakemistossa = uusi ? hakemisto : git([...g, 'rev-parse', '--absolute-git-dir']).ulos.trim()
  const indeksi = join(hakemistossa, 'index'), varalla = join(hakemistossa, 'index.tiimi')
  let gitignoreKirjoitettu = false, tallennettu = false
  try {
    if (uusi) {
      git(['init', '-q', '--bare', hakemisto])
      git([...g, 'symbolic-ref', 'HEAD', 'refs/heads/main'])
      for (const [k, v] of [['core.bare', 'false'], ['core.logAllRefUpdates', 'true'], ['tiimi.luotu', new Date().toISOString()]]) git([`--git-dir=${hakemisto}`, 'config', k, v])
    } else if (existsSync(indeksi)) copyFileSync(indeksi, varalla)
    if (!t.nimi) git([...g, 'config', 'user.name', nimi])
    if (osoite) git([...g, 'config', 'user.email', osoite])
    if (t.saannot.length) {
      const alkuosa = vanha?.length ? Buffer.concat([vanha, Buffer.from(vanha.at(-1) === 10 ? '\n' : '\n\n')]) : Buffer.alloc(0)
      gitignoreKirjoitettu = true
      writeFileSync(ohita, Buffer.concat([alkuosa, Buffer.from('# Näitä ei tallenneta versioihin\n'), polku(t.saannot.map(s => `${s}\n`).join(''))]))
    }
    git([...g, '-c', 'core.safecrlf=false', 'add', '-A', '--', '.', `:(exclude,top)${KESKEN}*`])
    const odotettu = new Set(t.ota.map(x => x.nimi)); if (t.saannot.length) odotettu.add('.gitignore')
    const tuli = nollista(git([...g, 'ls-files', '-z']).ulos), liikaa = tuli.filter(n => !odotettu.has(n)), puuttuu = [...odotettu].filter(n => !tuli.includes(n))
    if (liikaa.length || puuttuu.length) este(`tallennettavat tiedostot eivät vastaa hyväksyttyä listaa, mitään ei tehty: ${[...liikaa, ...puuttuu].slice(0, 5).map(nayta).join(', ')}`)
    // Käyttäjän omat git-koukut ja allekirjoitus voisivat pysäyttää tallennuksen kysymykseen.
    git([...g, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', 'commit', '-q', '--allow-empty', '-m', 'Ensimmäinen versio'])
    if (uusi) { if (existsSync(join(kansio, '.git'))) este('kansioon ilmestyi .git kesken kaiken, mitään ei tehty'); renameSync(hakemisto, join(kansio, '.git')) }
    tallennettu = true
  } finally {
    if (!tallennettu) {
      if (gitignoreKirjoitettu) { if (vanha) writeFileSync(ohita, vanha); else rmSync(ohita, { force: true }) }
      if (uusi) rmSync(hakemisto, { recursive: true, force: true })
      else if (existsSync(varalla)) renameSync(varalla, indeksi)
      else rmSync(indeksi, { force: true })
    } else rmSync(uusi ? join(kansio, '.git', 'index.tiimi') : varalla, { force: true })
  }
  return { maara: t.ota.length, nimi, osoite, uusi }
}

// --- Tulosteet ----------------------------------------------------------------------------------

const kokona = b => b < 1024 ? 'alle 1 kt' : b < 1024 ** 2 ? `${Math.round(b / 1024)} kt` : b < 1024 ** 3 ? `${Math.round(b / 1024 ** 2)} Mt` : `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Gt`
const tiedostoa = n => n === 1 ? '1 tiedosto' : `${n} tiedostoa`
const summa = l => l.reduce((s, x) => s + x.koko, 0)

function lista(tiedostot, kaikki) {
  if (kaikki || tiedostot.length <= RIVEJA) return tiedostot.map(x => `  ${nayta(x.nimi)}`)
  const ryhmat = new Map()
  for (const x of tiedostot) { const v = x.nimi.indexOf('/'), k = v < 0 ? '' : x.nimi.slice(0, v + 1); ryhmat.set(k, [...(ryhmat.get(k) ?? []), x]) }
  const juuressa = ryhmat.get('') ?? []; ryhmat.delete('')
  return [...[...ryhmat].map(([k, l]) => `  ${nayta(k)}  ${tiedostoa(l.length)}, ${kokona(summa(l))}`),
    ...(juuressa.length > RIVEJA ? [`  tässä kansiossa  ${tiedostoa(juuressa.length)}, ${kokona(summa(juuressa))}`] : juuressa.map(x => `  ${nayta(x.nimi)}`)),
    'Jokainen tiedosto omalla rivillään: tiimi repo tarkista --kaikki']
}

export function kerro(t, kaikki = false) {
  if (t.tila === 'valmis') return `Kansio on jo git-repo, ja siinä on tallennettu versio. Mitään ei tarvitse tehdä.\n`
  if (t.tila === 'sisalla') return `Kansio on git-repon ${nayta(tavuina(t.juuri))} sisällä. Sen sisään ei luoda toista repoa.\nTiimi voi käyttää ulompaa repoa: avaa istunto siinä kansiossa.\n`
  const ulos = [`Kansio: ${nayta(tavuina(t.kansio))}`, t.tila === 'uusi' ? 'Kansio ei ole git-repo. Sen voi luoda.' : 'Kansiossa on git-repo, mutta ei vielä yhtään tallennettua versiota. Sen voi tallentaa.', '']
  ulos.push(t.ota.length ? `Tallennetaan ${tiedostoa(t.ota.length)}, ${kokona(summa(t.ota))}:` : 'Tallennettavia tiedostoja ei ole: ensimmäinen versio on tyhjä.', ...lista(t.ota, kaikki))
  if (t.pois.length) ulos.push('', 'Jätetään pois (tiedostot säilyvät kansiossa):', ...t.pois.map(p => `  ${nayta(p.polku)}${p.kansio ? `/  ${tiedostoa(p.maara)}, ${kokona(p.koko)}` : ''}  (${p.syy}${p.syy === 'iso tiedosto' ? `, ${kokona(p.koko)}` : ''})`))
  if (t.saannot.length) ulos.push('', 'Tiedostoon .gitignore lisätään:', ...t.saannot.map(s => `  ${nayta(s)}`))
  if (t.huomiot.length) ulos.push('', ...t.huomiot.map(h => `Huom: ${h}`))
  ulos.push('', t.nimi ? `Tallentajan nimi: ${t.nimi}` : 'Tallentajan nimi puuttuu gitistä: kysy se ja lisää valinta --nimi "<nimi>".', `Tunnus: ${t.tunnus}`)
  return `${ulos.join('\n')}\n`
}

function valinnat(args) {
  const v = { ota: [], jata: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--kaikki') v.kaikki = true
    else if (a === '--ota' || a === '--jata' || a === '--nimi') {
      const arvo = args[++i]; if (!arvo) este(`${a} vaatii arvon`)
      if (a === '--nimi') v.nimi = arvo; else v[a.slice(2)].push(arvo)
    } else este(`tuntematon valinta: ${a}`)
  }
  return v
}

if (process.argv[1] && basename(process.argv[1]) === 'repo.mjs') {
  process.on('SIGINT', () => {}); process.on('SIGTERM', () => {}) // git pysähtyy keskeytykseen, ja luo siivoaa jälkensä
  try {
    const [komento, ...args] = process.argv.slice(2), kansio = realpathSync(process.cwd())
    if (komento === 'tarkista') { const v = valinnat(args); process.stdout.write(kerro(tarkista(kansio, v), v.kaikki)) }
    else if (komento === 'luo') {
      const [tunnus, ...loput] = args; if (!/^[0-9a-f]{12}$/.test(tunnus ?? '')) este('anna listan tunnus: tiimi repo luo <tunnus> (tunnuksen tulostaa tiimi repo tarkista)')
      const r = luo(kansio, tunnus, valinnat(loput))
      process.stdout.write(`${r.uusi ? 'Repo on luotu tähän kansioon' : 'Ensimmäinen versio on tallennettu'}: ${tiedostoa(r.maara)}. Mitään ei lähetetty verkkoon.\n${r.osoite ? `Tallentaja: ${r.nimi}. Sähköpostin paikalla on keksitty osoite ${r.osoite}, vain tässä repossa.\n` : ''}`)
    } else este('käyttö: tiimi repo tarkista | tiimi repo luo <tunnus>')
  } catch (e) { process.stderr.write(`tiimi: ${e instanceof Este ? e.message : `odottamaton virhe: ${e.message}`}\n`); process.exitCode = 1 }
}
