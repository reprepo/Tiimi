#!/usr/bin/env node
// Git-repon luominen käyttäjän kansioon. Verkkoa ei käytetä eikä etärepoa luoda.
//   repo.mjs tarkista [--ota <polku>]... [--jata <polku>]... [--kaikki]     kertoo, mitä tallennettaisiin; ei muuta mitään
//   repo.mjs luo <tunnus> [samat valinnat] [--nimi "<nimi>"]                luo repon ja ensimmäisen version
//   repo.mjs siirra-env <tiedosto> <NIMI> --tilalle '<koodi>'               siirtää salaisuuden koodista .env-tiedostoon tulostamatta sitä
// Tunnus tulee tarkistuksesta. Jos tiedostot tai valinnat ovat muuttuneet sen jälkeen, luo kieltäytyy: käyttäjä on hyväksynyt toisen listan.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, appendFileSync, chmodSync, closeSync, constants, copyFileSync, existsSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'

const ISO = 50 * 1024 * 1024, LUETAAN = 1024 * 1024, RIVEJA = 40, SAMASTA = 10
const KESKEN = '.tiimi-repo-' // tekeillä olevan repon kansio

// Nimet käsitellään tavuina (latin1), koska kaikki tiedostonimet eivät ole UTF-8:aa. Näytettäessä ne tulkitaan UTF-8:ksi.
export const tavuina = s => Buffer.from(s).toString('latin1')
export const polku = n => Buffer.from(n, 'latin1')
export const nayta = n => polku(n).toString('utf8').replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')

class Este extends Error {}
export const este = teksti => { throw new Este(teksti) }

// --- Git ----------------------------------------------------------------------------------------

const YMPARISTO = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|OBJECT_DIRECTORY|NAMESPACE)$/.test(k)))
export function git(args, { ok = true, input } = {}) {
  const r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], { // käyttäjän omat koukut eivät aja
    env: { ...YMPARISTO, LC_ALL: 'C' }, encoding: 'latin1', maxBuffer: 1 << 30, input: input ?? '' })
  if (r.error?.code === 'ENOENT') este('git puuttuu. Asenna se, esimerkiksi: sudo apt install git')
  if (ok && (r.error || r.status !== 0)) {
    const komento = args.find((a, i) => !a.startsWith('-') && !/^-[cC]$/.test(args[i - 1] ?? ''))
    este(`git ${komento} ei onnistunut: ${r.signal ? 'se keskeytettiin' : nayta(String(r.stderr || r.error || '').trim()) || `koodi ${r.status}`}`)
  }
  return { koodi: r.status, ulos: r.stdout ?? '', virhe: polku(r.stderr ?? '').toString().trim() }
}
export const nollista = s => s.split('\0').filter(Boolean)
const asetus = nimi => { const r = git(['config', '--get', nimi], { ok: false }); return r.koodi === 0 ? r.ulos.trim() : '' }

/**
 * Tallennettavat tiedostot ja riippuvuuskansiot, jotka eivät ole vielä .gitignoressa. Git-hakemisto on väliaikainen ja kansion ulkopuolella,
 * joten kansioon ei kirjoiteta mitään. Riippuvuuskansioita ei avata: niissä voi olla satojatuhansia tiedostoja.
 */
function luettele(kansio, ota) {
  const omat = join(kansio, '.git', 'info', 'exclude') // repo, jossa ei ole vielä versioita
  const vali = mkdtempSync(join(tmpdir(), 'tiimi-repo-'))
  try {
    git(['init', '-q', '--bare', vali]); git(['--git-dir', vali, 'config', 'core.bare', 'false'])
    if (existsSync(omat)) copyFileSync(omat, join(vali, 'info', 'exclude'))
    const g = [`--git-dir=${vali}`, `--work-tree=${kansio}`], saannot = join(vali, 'saannot')
    writeFileSync(saannot, polku([...[...RIIPPUVUUS].map(r => `${r}/`), ...ota.map(o => `!${saanto(o)}/`)].join('\n')))
    const ls = (...a) => nollista(git([...g, 'ls-files', '-z', '--others', ...a, `--exclude-from=${saannot}`]).ulos).filter(n => !n.startsWith(KESKEN))
    const kansiot = ls('--ignored', '--directory').filter(n => n.endsWith('/') && RIIPPUVUUS.has(basename(n)))
    const ohitetut = new Set(kansiot.length ? nollista(git([...g, 'check-ignore', '-z', '--stdin'], { ok: false, input: polku(kansiot.join('\0')) }).ulos) : [])
    return { tiedostot: ls('--exclude-standard'), riippuvuudet: kansiot.filter(k => !ohitetut.has(k)).map(k => k.slice(0, -1)),
      ohittaaItsensa: git([...g, 'check-ignore', '-q', '.gitignore'], { ok: false }).koodi === 0 }
  } finally { rmSync(vali, { recursive: true, force: true }) }
}

// --- Kansio -------------------------------------------------------------------------------------

const oikeaKoti = () => realpathSync(homedir())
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
    if (/not a git repository \(or any/.test(r.virhe) && !existsSync(join(kansio, '.git'))) return { tila: 'uusi' }
    este(`git ei avaa tätä kansiota. Gitin viesti:\n${r.virhe}`)
  }
  const juuri = polku(r.ulos.replace(/\n$/, '')).toString()
  if (juuri !== kansio) return { tila: 'sisalla', juuri }
  if (git(['rev-parse', '-q', '--verify', 'HEAD'], { ok: false }).koodi === 0) return { tila: 'valmis', juuri }
  if (git(['rev-list', '-n1', '--all']).ulos) este('repossa on tallennettuja versioita, mutta auki olevassa haarassa ei ole yhtään, joten uutta ensimmäistä versiota ei luoda.\nVaihda haaraan, jossa työsi on. Haarat näyttää: git branch --all')
  return { tila: 'tyhja-repo', juuri }
}

// --- Mitä jätetään pois -------------------------------------------------------------------------

export const RIIPPUVUUS = new Set(['node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.nuxt', '.svelte-kit', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.tox'])
// Näillä nimillä voi olla myös omia tiedostoja: kansio on käännöstulos vain, jos vieressä on sen työkalun tiedosto.
const KAANNOS = { target: ['Cargo.toml', 'pom.xml'], dist: ['package.json', 'setup.py', 'pyproject.toml'], build: ['package.json', 'build.gradle', 'build.gradle.kts', 'setup.py', 'pyproject.toml', 'CMakeLists.txt'],
  bin: ['*.csproj'], obj: ['*.csproj'] }
const ROSKA = /^(\.DS_Store|Thumbs\.db|desktop\.ini|~\$.*)$/is // s: nimessä voi olla rivinvaihto
const MALLI = /\.(example|sample|template|dist|malli|esimerkki)$/is
const SALAISUUS = new RegExp(`^(${[
  String.raw`\.env([-_.~ ].*)?`, String.raw`.*\.env([-_~ ].*|\.(bak|old|orig|local|kopio))?`, String.raw`env\.(local|prod|dev|test|staging)(?!.*\.([cm]?[jt]sx?|py|rb|php|go)$).*`, String.raw`\.envrc`,
  String.raw`[._]netrc`, String.raw`\.(pgpass|pypirc|htpasswd|git-credentials)`, String.raw`id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)([-_.~ ].*)?`, String.raw`.*\.(p12|pfx|jks|keystore|kdbx?|ppk)`,
  String.raw`.*\.tfstate(\.backup)?`, 'credentials', String.raw`(credentials|client_secret.*|service[-_]?account.*|secrets?)\.(json|ya?ml|toml|ini|txt)`,
].join('|')})$`, 'is')
const SISALTO = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/, 'yksityinen avain'], [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, 'AWS-tunnus'], [/\bgh[pousr]_[A-Za-z0-9]{36}/, 'GitHub-tunnus'], [/\bgithub_pat_[A-Za-z0-9_]{50}/, 'GitHub-tunnus'],
  [/\bsk-((ant|proj|svcacct)-[A-Za-z0-9_-]{20}|[A-Za-z0-9]{48})/, 'tekoälypalvelun avain'], [/\b[sr]k_live_[A-Za-z0-9]{16}/, 'Stripe-avain'], [/\bglpat-[A-Za-z0-9_-]{20}/, 'GitLab-tunnus'],
  // Oman koneen tietokannan osoite ja mallisalasana eivät ole salaisuuksia.
  [/\b(postgres(ql)?|mysql|mariadb|mongodb(\+srv)?|rediss?|amqps?):\/\/[^\s:@/'"]*:(?!(password|pass|passwd|salasana|secret|example|changeme|x+)@)[^\s@/'"<>${}]+@(?!localhost|127\.|\[::1\]|db(?=[:/'"\s]|$))/i, 'tietokannan salasana'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10}/, 'Slack-tunnus'], [/\bAIza[A-Za-z0-9_-]{35}/, 'Google-avain'], [/_authToken\s*=\s*[^\s$]/, 'npm-tunnus'],
]

const SISALTOA = new RegExp(SISALTO.map(([ehto]) => ehto.source).join('|'), 'i') // nopea esitarkistus
const PUSKURI = Buffer.alloc(LUETAAN)
function alku(kansio, n, tavuja) {
  const fd = openSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(n)]), 'r')
  try { return PUSKURI.toString('latin1', 0, readSync(fd, PUSKURI, 0, tavuja, 0)) } finally { closeSync(fd) }
}
function salaisuus(kansio, n, tieto) {
  const nimi = n.split('/').pop()
  if (!MALLI.test(nimi) && SALAISUUS.test(nimi)) return 'nimi viittaa salaisuuteen'
  if (!tieto.isFile() || !tieto.size) return ''
  if (/\.key$/i.test(nimi)) return alku(kansio, n, 2) === 'PK' ? '' : 'nimi viittaa salaisuuteen' // Keynote-esitys on zip-tiedosto
  if (tieto.size > LUETAAN) return ''
  let teksti = alku(kansio, n, tieto.size)
  if (/^(\xff\xfe|\xfe\xff)/.test(teksti)) teksti = teksti.replace(/\0/g, '') // UTF-16, esimerkiksi PowerShellin kirjoittama
  if (!SISALTOA.test(teksti)) return ''
  if (teksti.includes('\0')) return ''
  const l = loydaSalaisuus(teksti)
  return l ? `sisältää: ${l.mika}, rivi ${l.rivi}` : ''
}
/** Tekstin ensimmäinen salaisuus. */
function loydaSalaisuus(teksti) {
  const osumat = SISALTO.flatMap(([ehto, mika]) => { const m = ehto.exec(teksti); return m ? [{ mika, alku: m.index, loppu: m.index + m[0].length }] : [] })
  const l = osumat.sort((a, b) => a.alku - b.alku)[0]
  return l && { ...l, rivi: teksti.slice(0, l.alku).split('\n').length }
}

// Rivi, joka tarkoittaa .gitignoressa täsmälleen tätä polkua. Rivinvaihtoa ei voi kirjoittaa, mutta ? vastaa sitä.
const saanto = n => `/${n.replace(/[\\*?[\]]/g, '\\$&').replace(/[\n\r]/g, '?').replace(/ $/, '\\ ')}`

/** Määrääkö alikansion .gitignore tallentamaan tiedoston, jonka polku on suhteessa siihen? */
function alikansioOttaa(kansio, gitignore, n) {
  if (!/^!/m.test(readFileSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(gitignore)]), 'latin1'))) return false
  const vali = mkdtempSync(join(tmpdir(), 'tiimi-repo-'))
  try {
    git(['init', '-q', vali]); copyFileSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(gitignore)]), join(vali, '.gitignore'))
    const r = git(['-C', vali, '-c', 'core.excludesFile=/dev/null', 'check-ignore', '-v', '-n', '-z', '--stdin'], { ok: false, input: polku(n) })
    return (r.ulos.split('\0')[2] ?? '').startsWith('!')
  } finally { rmSync(vali, { recursive: true, force: true }) }
}

/** Jakaa tiedostot tallennettaviin ja pois jätettäviin. Ei muuta mitään. */
export function suunnittele(kansio, { ota = [], jata = [] } = {}) {
  const siisti = p => tavuina(p).replace(/^(\.\/)+/, '').replace(/\/+$/, '')
  ota = ota.map(siisti); jata = jata.map(siisti)
  const { tiedostot: kaikki, riippuvuudet, ohittaaItsensa } = luettele(kansio, ota), nimet = new Set(kaikki)
  const viereinen = new Set(kaikki.map(n => { const v = n.lastIndexOf('/'); return n.slice(0, v + 1) + (n.endsWith('.csproj') ? '*.csproj' : n.slice(v + 1)) }))
  const virtuaali = new Set(kaikki.filter(n => n.endsWith('/pyvenv.cfg')).map(n => n.slice(0, -'/pyvenv.cfg'.length))) // Pythonin ympäristö, esimerkiksi env/
  const otetut = new Set()
  const kansiosta = n => { // ylin osa polusta, joka on riippuvuus- tai käännöskansio
    const osat = n.split('/')
    for (let i = 0; i < osat.length - 1; i++) {
      const riippuvuus = RIIPPUVUUS.has(osat[i])
      if (!riippuvuus && !virtuaali.size && !Object.hasOwn(KAANNOS, osat[i])) continue
      const yla = osat.slice(0, i).map(o => `${o}/`).join(''), p = yla + osat[i], python = virtuaali.has(p)
      if (!riippuvuus && !python && !(Object.hasOwn(KAANNOS, osat[i]) && KAANNOS[osat[i]].some(v => viereinen.has(yla + v)))) continue
      if (ota.includes(p)) { otetut.add(p); continue }
      return { polku: p, syy: python ? 'asentuu tai syntyy uudelleen' : 'käännöstulos', saanto: `${saanto(p)}/` } // muut riippuvuuskansiot ohitettiin jo
    }
  }
  const pois = new Map(), repot = []
  const jataPois = (p, tiedot, koko = 0) => { const x = pois.get(p) ?? { polku: p, ...tiedot, koko }; pois.set(p, x) }
  for (const p of riippuvuudet) jataPois(p, { syy: 'asentuu tai syntyy uudelleen', saanto: `${basename(p)}/`, kansio: true })
  const ehdolla = []
  for (const n of kaikki) {
    const oma = jata.find(j => n === j || n.startsWith(`${j}/`))
    const k = oma === undefined ? kansiosta(n) : null
    if (n.endsWith('/') && oma === undefined && !k) { repot.push(n.slice(0, -1)); continue }
    if (oma !== undefined) { jataPois(oma, { syy: 'oma valinta', saanto: saanto(oma) + (n === oma ? '' : '/'), kansio: n !== oma }); continue }
    if (k) { jataPois(k.polku, { ...k, kansio: true }); continue }
    let tieto; try { tieto = lstatSync(Buffer.concat([Buffer.from(`${kansio}/`), polku(n)])) } catch { este(`tiedostoa ei voi lukea: ${nayta(n)}`) }
    let syy = ''
    const nimi = n.split('/').pop()
    try { syy = ROSKA.test(nimi) ? 'järjestelmän aputiedosto' : salaisuus(kansio, n, tieto) || (tieto.size > ISO ? 'iso tiedosto' : '') } catch (e) { este(`tiedostoa ei voi lukea: ${nayta(n)} (${e.code ?? e.message})`) }
    if (syy && !ota.includes(n)) { jataPois(n, { syy, saanto: ROSKA.test(nimi) && !nimi.startsWith('~') ? nimi : /^\.env(\..+)?$|\.env$/s.test(nimi) ? null : saanto(n) }, tieto.size); continue }
    if (syy) otetut.add(n)
    ehdolla.push({ nimi: n, koko: tieto.size, aika: tieto.mtimeMs })
  }
  for (const o of ota) if (!otetut.has(o)) este(`--ota ${nayta(o)}: polku ei ole pois jätettävien listalla`)
  for (const j of jata) if (!pois.has(j)) este(`--jata ${nayta(j)}: polkua ei löydy tallennettavista`)
  const saannot = []
  if ([...pois.values()].some(p => p.saanto === null)) { // .env-tiedostot: sääntö koskee myös myöhemmin syntyviä. Ensimmäisenä, jotta poikkeukset eivät kumoa muita.
    saannot.push('*.env', '.env.*')
    if (ehdolla.some(({ nimi }) => /(^|\/)([^/]*\.env|\.env\.[^/]*)\//s.test(nimi))) saannot.push('!*.env/', '!.env.*/') // samannimiset kansiot tallennetaan
    for (const { nimi } of ehdolla) { const v = nimi.split('/').pop(); if (/^\.env\..+|\.env$/s.test(v)) saannot.push(`!${saanto(nimi)}`) }
  }
  saannot.push(...new Set([...pois.values()].filter(p => p.saanto).map(p => p.saanto)))
  for (const o of ota) if (!saannot.includes(`!${saanto(o)}`)) saannot.push(`!${saanto(o)}${nimet.has(o) ? '' : '/'}`)
  if (saannot.length && ohittaaItsensa) saannot.push('!/.gitignore')
  for (const p of pois.values()) { // alikansion .gitignore voittaa ylimmän: sen rivi, joka alkaa huutomerkillä, tallentaisi tiedoston silti
    const osat = p.polku.split('/'), nimi = osat.pop()
    for (let i = osat.length; i > 0; i--) {
      const oma = `${osat.slice(0, i).join('/')}/.gitignore`
      if (!nimet.has(oma) || !alikansioOttaa(kansio, oma, [...osat.slice(i), nimi].join('/') + (p.kansio ? '/' : ''))) continue
      este(`tiedoston ${nayta(oma)} rivi, joka alkaa huutomerkillä, tallentaisi pois jätettävän tiedoston ${nayta(p.polku)}.\nPoista rivi tai tallenna tiedosto tietoisesti: --ota ${nayta(p.polku)}`)
    }
  }
  return { ota: ehdolla, pois: [...pois.values()], repot, saannot }
}

/** Kansion tarkistus: voiko repon luoda, mitä siihen tulee ja listan tunnus. */
export function tarkista(kansio, valinnat = {}) {
  const t = kansionTila(kansio)
  if (t.tila === 'valmis' || t.tila === 'sisalla') return { ...t, kansio }
  const syy = kielletty(kansio, oikeaKoti())
  if (syy) este(`tähän kansioon ei luoda repoa: ${syy}.\nSiirry projektin omaan kansioon tai tee sille uusi kansio.`)
  const s = suunnittele(kansio, valinnat)
  if (s.repot.length) este(`kansiossa on jo git-repoja, joten yhteistä ei luoda:\n${s.repot.map(r => `  ${nayta(r)}`).join('\n')}\nAvaa istunto siinä kansiossa, jossa haluat työskennellä.`)
  const huomiot = readdirSync(kansio).filter(n => n.startsWith(KESKEN)).map(n => `Kansio ${n} jäi keskeytyneestä luomisesta. Sen voi poistaa.`)
  if (/^\/mnt\/[a-z]\//i.test(kansio)) huomiot.push('Kansio on Windowsin levyllä. Git ja testit voivat olla siellä hitaampia kuin Linuxin puolella.')
  const pilvi = /\/(OneDrive|Dropbox|Google Drive|iCloudDrive|Nextcloud)[^/]*(\/|$)/i.exec(`${kansio}/`)
  if (pilvi) huomiot.push(`Kansio synkronoituu pilveen (${pilvi[1]}): synkronointi voi sotkea repon ja vie myös sen verkkoon.`)
  const tunnus = createHash('sha256').update(JSON.stringify([kansio, t.tila, s.ota, s.pois.map(p => p.polku), s.saannot])).digest('hex').slice(0, 12)
  return { ...t, ...s, kansio, huomiot, tunnus, nimi: nimiGitissa(), osoite: osoiteGitissa() }
}

const ymparistosta = mika => process.env[`GIT_COMMITTER_${mika}`] && process.env[`GIT_AUTHOR_${mika}`] // git tarvitsee molemmat
const osoiteGitissa = () => polku(asetus('user.email')).toString() || ymparistosta('EMAIL')
const nimiGitissa = () => polku(asetus('user.name')).toString() || ymparistosta('NAME')
const paikallinenOsoite = nimi => `${nimi.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'kayttaja'}@tiimi.invalid`

// --- Luominen -----------------------------------------------------------------------------------

export function luo(kansio, tunnus, valinnat = {}) {
  const t = tarkista(kansio, valinnat)
  if (t.tila === 'valmis' || t.tila === 'sisalla') este('kansio on jo git-repossa, mitään ei tehty')
  if (t.tunnus !== tunnus) este('tiedostot tai valinnat ovat muuttuneet listan näyttämisen jälkeen, mitään ei tehty.\nAja tiimi repo tarkista uudestaan ja näytä uusi lista käyttäjälle.')
  const annettu = (valinnat.nimi ?? '').trim(), nimi = annettu || t.nimi
  if (!nimi) este('git ei tiedä nimeäsi. Lisää valinta --nimi "<nimi>": se tallennetaan vain tähän repoon.')
  if (/[<>\u0000-\u001f]/.test(nimi) || !/[\p{L}\p{N}]/u.test(nimi)) este('nimessä pitää olla kirjaimia, eikä siinä saa olla merkkejä < ja >')
  if (annettu) for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) delete YMPARISTO[k] // annettu nimi voittaa
  const osoite = t.osoite ? '' : paikallinenOsoite(nimi)

  const uusi = t.tila === 'uusi', ohita = join(kansio, '.gitignore')
  let vanha = null
  try {
    if (!lstatSync(ohita).isFile()) este('.gitignore ei ole tavallinen tiedosto')
    vanha = readFileSync(ohita); if (t.saannot.length) accessSync(ohita, constants.W_OK)
  } catch (e) {
    if (e.code === 'EACCES') este('tiedostoon .gitignore ei voi kirjoittaa. Anna siihen kirjoitusoikeus: chmod u+w .gitignore')
    if (e.code !== 'ENOENT') throw e
  }
  // Uusi repo tehdään valmiiksi sivussa ja nimetään lopuksi: keskeytys ei jätä kansioon puolivalmista repoa.
  const hakemisto = uusi ? mkdtempSync(join(kansio, KESKEN)) : join(kansio, '.git')
  const g = uusi ? [`--git-dir=${hakemisto}`, `--work-tree=${kansio}`] : ['-C', kansio]
  const hakemistossa = uusi ? hakemisto : git([...g, 'rev-parse', '--absolute-git-dir']).ulos.trim()
  const indeksi = join(hakemistossa, 'index'), varalla = join(hakemistossa, 'index.tiimi')
  let gitignoreKirjoitettu = false; const asetetut = new Map()
  try {
    if (uusi) {
      git(['init', '-q', '--bare', hakemisto])
      git([...g, 'symbolic-ref', 'HEAD', 'refs/heads/main'])
      for (const [k, v] of [['core.bare', 'false'], ['core.logAllRefUpdates', 'true'], ['tiimi.luotu', new Date().toISOString()]]) git([`--git-dir=${hakemisto}`, 'config', k, v])
    } else if (existsSync(indeksi)) copyFileSync(indeksi, varalla)
    for (const [k, v] of [['user.name', annettu], ['user.email', osoite]]) if (v) {
      const oli = git([...g, 'config', '--local', '--get', k], { ok: false }); asetetut.set(k, oli.koodi === 0 ? polku(oli.ulos.replace(/\n$/, '')).toString() : null)
      git([...g, 'config', '--local', k, v])
    }
    if (t.saannot.length) {
      gitignoreKirjoitettu = true
      appendFileSync(ohita, Buffer.concat([Buffer.from(!vanha?.length ? '' : vanha.at(-1) === 10 ? '\n' : '\n\n'), Buffer.from('# Näitä ei tallenneta versioihin\n'), polku(t.saannot.map(s => `${s}\n`).join(''))]))
    }
    git([...g, '-c', 'core.safecrlf=false', 'add', '-A', '--', '.', `:(exclude,top)${KESKEN}*`])
    const odotettu = new Set(t.ota.map(x => x.nimi)); if (t.saannot.length) odotettu.add('.gitignore')
    const tuli = new Set(nollista(git([...g, 'ls-files', '-z']).ulos)), liikaa = [...tuli].filter(n => !odotettu.has(n)), puuttuu = [...odotettu].filter(n => !tuli.has(n))
    if (liikaa.length || puuttuu.length) este(`tallennettavat tiedostot eivät vastaa hyväksyttyä listaa, mitään ei tehty: ${[...liikaa, ...puuttuu].slice(0, 5).map(nayta).join(', ')}\nJokin .gitignore on ristiriidassa listan kanssa. Muuta sitä tai jätä tiedosto pois: --jata <polku>`)
    // Allekirjoitus voisi pysäyttää tallennuksen kysymykseen.
    git([...g, '-c', 'commit.gpgSign=false', 'commit', '-q', '--allow-empty', '-m', 'Ensimmäinen versio'])
    if (uusi) { if (existsSync(join(kansio, '.git'))) este('kansioon ilmestyi .git kesken kaiken, mitään ei tehty'); renameSync(hakemisto, join(kansio, '.git')) }
  } catch (e) {
    // Jokainen vaihe erikseen: yhden epäonnistuminen ei saa jättää muita tekemättä.
    const jai = [], palauta = (mika, vaihe) => { try { vaihe() } catch { jai.push(mika) } }
    if (uusi) palauta(hakemisto, () => rmSync(hakemisto, { recursive: true, force: true }))
    else {
      palauta(indeksi, () => { if (existsSync(varalla)) renameSync(varalla, indeksi); else rmSync(indeksi, { force: true }) })
      for (const [k, oli] of asetetut) palauta(k, () => { if (oli !== null) git([...g, 'config', '--local', k, oli]); else git([...g, 'config', '--local', '--unset', k], { ok: false }) })
    }
    if (gitignoreKirjoitettu) palauta(ohita, () => { if (vanha) truncateSync(ohita, vanha.length); else rmSync(ohita, { force: true }) })
    este(`${e instanceof Este ? e.message : `luominen ei onnistunut, mitään ei tehty: ${e.message}`}${jai.length ? `\nNäitä ei saatu palautettua, tarkista ne: ${jai.join(', ')}` : ''}`)
  }
  rmSync(uusi ? join(kansio, '.git', 'index.tiimi') : varalla, { force: true })
  return { maara: t.ota.length, nimi, osoite: osoite || t.osoite, keksitty: !!osoite, uusi }
}

// --- Salaisuuden siirto -------------------------------------------------------------------------

/**
 * Siirtää tiedoston ensimmäisen tunnetun salaisuuden .env-tiedostoon ja vaihtaa sen tilalle koodin, joka lukee sen sieltä. Agentti ei
 * tarvitse arvoa eikä .env-tiedoston sisältöä mihinkään, joten kumpaakaan ei tulosteta, ei myöskään virheessä.
 */
export function siirraEnv(kansio, tiedosto, muuttuja, koodi) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(muuttuja)) este('muuttujan nimessä saa olla vain kirjaimia A–Z, numeroita ja alaviivoja')
  if (!koodi.includes(muuttuja) || /[\r\n]/.test(koodi)) este(`valinnan --tilalle koodin pitää olla yhdellä rivillä ja lukea muuttuja ${muuttuja}, esimerkiksi process.env.${muuttuja}`)
  const kohde = join(kansio, tiedosto), env = join(kansio, '.env'), itse = 'Käyttäjän pitää siirtää se itse.'
  const tieto = p => { try { return lstatSync(p) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
  let todellinen = ''; try { todellinen = realpathSync(kohde) } catch { este(`tiedostoa ei löydy: ${tiedosto}`) }
  if (!todellinen.startsWith(`${kansio}/`) || !tieto(kohde).isFile()) este(`${tiedosto} ei ole tavallinen tiedosto tässä kansiossa`)
  if (/\.(json|ya?ml|toml|ini|cfg|conf|xml|html?|md|txt|env)$|^\.env/i.test(basename(kohde))) este(`${tiedosto} ei ole koodia, joten se ei voi lukea arvoa .env-tiedostosta. ${itse}`)
  if (tieto(kohde).size > LUETAAN) este(`${tiedosto} on liian iso. ${itse}`)
  const teksti = readFileSync(kohde, 'latin1'), l = teksti.includes('\0') ? null : loydaSalaisuus(teksti)
  if (!l) este(`tiedostosta ${tiedosto} ei löytynyt tunnettua salaisuutta`)
  // Koko merkkijono lainausmerkkeineen: sen voi vaihtaa koodiin.
  const epavarma = `rivin ${l.rivi} salaisuutta ei voi siirtää varmasti oikein. ${itse}`
  const alku = teksti.lastIndexOf('\n', l.alku) + 1, rivi = teksti.slice(alku).split(/\r?\n/, 1)[0]
  const jono = [...rivi.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].find(m => alku + m.index < l.alku && alku + m.index + m[0].length > l.loppu)
  if (!jono) este(epavarma)
  const osana = /[${}]|%[sd(]/.test(jono[2]) ? `\nSalaisuus on osa merkkijonoa, jossa on muuttujia. Pelkkä ${koodi} sen tilalla ei toimi, vaan ${jono[1] === '`' ? `merkkijonon sisään kirjoitetaan \${${koodi}}` : 'se pitää liittää merkkijonoon kielen omalla tavalla'}.` : ''
  const paikka = alku + jono.index, ennen = teksti.slice(0, paikka), jalkeen = teksti.slice(paikka + jono[0].length)
  if (/[\\'"`${}]|%[sd(]/.test(jono[2]) // muuttuja tai muotoilu siirtyisi kirjaimellisesti
    || /["'`]\s*$/.test(ennen) || /^\s*["'`:]/.test(jalkeen) // kolmoislainaus, peräkkäiset merkkijonot tai avain
    || /[A-Za-z0-9_@$]$/.test(ennen) || /<[A-Za-z][^<>]*\s[\w:-]+=$/.test(ennen)) este(epavarma + osana) // etuliite, kuten f"", tai JSX-attribuutti

  const vanha = tieto(env) ? (tieto(env).isFile() ? readFileSync(env) : este('.env ei ole tavallinen tiedosto')) : null
  if (vanha && new RegExp(`^\\s*(export\\s+)?${muuttuja}\\s*=`, 'm').test(vanha.toString('latin1'))) este(`.env-tiedostossa on jo ${muuttuja}. Valitse toinen nimi.`)
  const arvo = /^[A-Za-z0-9_.\/:@+=,-]+$/.test(jono[2]) ? jono[2] : `'${jono[2]}'`
  const uusi = ennen + tavuina(koodi) + jalkeen
  // Uusi koodi kirjoitetaan sivuun ja nimetään lopuksi paikalleen: virhe tai keskeytys ei voi katkaista kooditiedostoa eikä hävittää arvoa.
  const sivussa = join(dirname(kohde), `.tiimi-siirto-${process.pid}-${Date.now()}`); let lisatty = false
  try {
    accessSync(kohde, constants.W_OK)
    writeFileSync(sivussa, polku(uusi), { flag: 'wx', mode: 0o600 }); chmodSync(sivussa, tieto(kohde).mode & 0o7777)
    lisatty = true
    appendFileSync(env, polku(`${vanha?.length && vanha.at(-1) !== 10 ? '\n' : ''}${muuttuja}=${arvo}\n`), { mode: 0o600 })
    renameSync(sivussa, kohde)
  } catch (e) {
    let jai = ''
    try { rmSync(sivussa, { force: true }) } catch { jai += `\nPoista itse tiedosto ${sivussa}.` }
    if (lisatty) try { if (vanha) truncateSync(env, vanha.length); else rmSync(env, { force: true }) } catch { jai += `\nTiedoston .env loppuun jäi ylimääräinen rivi ${muuttuja}.` }
    este(`siirto ei onnistunut (${e.code ?? 'tuntematon syy'}), ja ${tiedosto} on ennallaan. Tarkista kirjoitusoikeudet ja levytila.${jai}`)
  }
  return { rivi: l.rivi, mika: l.mika, seuraava: loydaSalaisuus(uusi) }
}

// --- Tulosteet ----------------------------------------------------------------------------------

const kokona = b => b < 1024 ? 'alle 1 kt' : b < 1024 ** 2 ? `${Math.round(b / 1024)} kt` : b < 1024 ** 3 ? `${Math.round(b / 1024 ** 2)} Mt` : `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} Gt`
export const maara = (n, yksi, monta) => n === 1 ? `1 ${yksi}` : `${n} ${monta}`
const tiedostoa = n => maara(n, 'tiedosto', 'tiedostoa')
const summa = l => l.reduce((s, x) => s + x.koko, 0)

/** Tiedostot kansioittain enintään RIVEJA rivillä: suurin kansio avataan niin kauan kuin sen sisältö mahtuu. */
function lista(tiedostot) {
  if (tiedostot.length <= RIVEJA) return tiedostot.map(x => `  ${nayta(x.nimi)}`)
  const juuri = { nimi: '', maara: 0, koko: 0, lapset: new Map() }
  for (const x of tiedostot) {
    const osat = x.nimi.split('/'), viimeinen = osat.pop()
    let k = juuri
    for (const o of osat) { if (!k.lapset.has(`${o}/`)) k.lapset.set(`${o}/`, { nimi: `${k.nimi}${o}/`, maara: 0, koko: 0, lapset: new Map() }); k = k.lapset.get(`${o}/`); k.maara++; k.koko += x.koko }
    k.lapset.set(viimeinen, { nimi: x.nimi, maara: 1, koko: x.koko })
  }
  let rivit = [...juuri.lapset.values()], muut = []
  for (;;) {
    const auki = rivit.filter(r => r.lapset && rivit.length - 1 + r.lapset.size <= RIVEJA).sort((a, b) => b.maara - a.maara)[0]
    if (!auki) break
    rivit.splice(rivit.indexOf(auki), 1, ...auki.lapset.values())
  }
  if (rivit.length > RIVEJA) { rivit.sort((a, b) => b.maara - a.maara || b.koko - a.koko); muut = rivit.splice(RIVEJA) }
  rivit.sort((a, b) => a.nimi < b.nimi ? -1 : 1)
  return [...rivit.map(r => r.lapset ? `  ${nayta(r.nimi)}  ${tiedostoa(r.maara)}, ${kokona(r.koko)}` : `  ${nayta(r.nimi)}`),
    ...(muut.length ? [`  ja muualla ${tiedostoa(muut.reduce((n, r) => n + r.maara, 0))}, ${kokona(summa(muut))}`] : [])]
}
/** Pois jätettävät syittäin: samasta syystä näytetään ensimmäiset. */
function poisLista(pois, kaikki) {
  const syyt = new Map(); for (const p of pois) { const s = p.syy.split(':')[0]; syyt.set(s, [...(syyt.get(s) ?? []), p]) }
  return [...syyt.values()].flatMap(l => { const n = kaikki || l.length <= SAMASTA + 1 ? l.length : SAMASTA
    return [...l.slice(0, n).map(p => `  ${nayta(p.polku)}${p.kansio ? '/' : ''}  (${p.syy}${p.syy === 'iso tiedosto' ? `, ${kokona(p.koko)}` : ''})`), ...(n < l.length ? [`  ja ${l.length - n} muuta samasta syystä`] : [])] })
}

export function kerro(t, kaikki = false) {
  if (t.tila === 'valmis') return `Kansio on jo git-repo, ja siinä on tallennettu versio. Mitään ei tarvitse tehdä.\n`
  if (t.tila === 'sisalla') return `Kansio on git-repon ${nayta(tavuina(t.juuri))} sisällä. Sen sisään ei luoda toista repoa.\n${t.juuri === oikeaKoti() ? 'Ulompi repo on koko kotihakemistosi, joten tiimiä ei kannata käynnistää siinä. Jos projekti ei kuulu siihen, luo sille oma repo itse: git init' : 'Tiimi voi käyttää ulompaa repoa: avaa istunto siinä kansiossa.'}\n`
  const ulos = [`Kansio: ${nayta(tavuina(t.kansio))}`, t.tila === 'uusi' ? 'Kansio ei ole git-repo. Sen voi luoda.' : 'Kansiossa on git-repo, mutta ei vielä yhtään tallennettua versiota. Sen voi tallentaa.', '']
  ulos.push(t.ota.length ? `Tallennetaan ${tiedostoa(t.ota.length)}, ${kokona(summa(t.ota))}:` : 'Tallennettavia tiedostoja ei ole: ensimmäinen versio on tyhjä.', ...(kaikki ? t.ota.map(x => `  ${nayta(x.nimi)}`) : lista(t.ota)))
  if (t.pois.length) ulos.push('', `Jätetään pois ${t.pois.length} (säilyvät kansiossa):`, ...poisLista(t.pois, kaikki))
  const saannot = kaikki || t.saannot.length <= RIVEJA / 2 ? t.saannot : t.saannot.slice(0, RIVEJA / 2)
  if (saannot.length) ulos.push('', 'Tiedostoon .gitignore lisätään:', ...saannot.map(s => `  ${nayta(s)}`), ...(saannot.length < t.saannot.length ? [`  ja ${t.saannot.length - saannot.length} muuta riviä`] : []))
  if (!kaikki && (t.ota.length > RIVEJA || t.pois.length > SAMASTA || saannot.length < t.saannot.length)) ulos.push('', 'Kaikki omilla riveillään: tiimi repo tarkista --kaikki')
  if (t.huomiot.length) ulos.push('', ...t.huomiot.map(h => `Huom: ${h}`))
  ulos.push('', t.nimi ? `Tallentaja gitin asetuksista: ${t.nimi}${t.osoite ? ` <${t.osoite}>` : ' (sähköpostin paikalle tulee keksitty osoite)'}. Nimeä ei tarvitse kysyä.`
    : `Tallentajan nimi puuttuu gitistä: kysy se ja lisää valinta --nimi "<nimi>". ${t.osoite ? `Sähköposti tulee gitin asetuksista: ${t.osoite}.` : 'Sähköpostin paikalle tulee keksitty osoite.'}`, `Tunnus: ${t.tunnus}`)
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

/** Ajaa komennon nykyisessä kansiossa ja tulostaa sen palauttaman tekstin tai virheen. */
export function aja(komento) {
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => {}) // git pysähtyy keskeytykseen, ja luo siivoaa jälkensä
  try { process.stdout.write(komento(realpathSync(process.cwd()))) }
  catch (e) { process.stderr.write(`tiimi: ${e instanceof Este ? e.message : `odottamaton virhe: ${e.message}`}\n`); process.exitCode = 1 }
}

if (process.argv[1] && basename(process.argv[1]) === 'repo.mjs') aja(kansio => {
  const [komento, ...args] = process.argv.slice(2)
  if (komento === 'tarkista') { const v = valinnat(args); return kerro(tarkista(kansio, v), v.kaikki) }
  if (komento === 'siirra-env') {
    const [tiedosto, muuttuja, valinta, koodi, ...loput] = args
    if (!muuttuja || valinta !== '--tilalle' || !koodi || loput.length) este("käyttö: tiimi repo siirra-env <tiedosto> <NIMI> --tilalle '<koodi>'")
    const r = siirraEnv(kansio, tiedosto, muuttuja, koodi)
    return `Siirretty: ${nayta(tavuina(tiedosto))}, rivi ${r.rivi} (${r.mika}). Arvo on nyt .env-tiedostossa nimellä ${muuttuja}, ja sen tilalla koodissa on ${koodi}\n${r.seuraava ? `Tiedostossa on vielä: ${r.seuraava.mika}, rivi ${r.seuraava.rivi}. Siirrä sekin toisella nimellä.` : 'Muita tunnettuja salaisuuksia tiedostossa ei ole.'}\nSovelluksen pitää ladata .env käynnistyessään, muuten ${muuttuja} on tyhjä ja sovellus voi lakata toimimasta.\n`
  }
  if (komento !== 'luo') este('käyttö: tiimi repo tarkista | luo <tunnus> | siirra-env <tiedosto> <NIMI> --tilalle <koodi> | pura [<tunnus>]')
  const [tunnus, ...loput] = args
  if (!/^[0-9a-f]{12}$/.test(tunnus ?? '')) este('anna listan tunnus: tiimi repo luo <tunnus> (tunnuksen tulostaa tiimi repo tarkista)')
  const r = luo(kansio, tunnus, valinnat(loput))
  return `${r.uusi ? 'Repo on luotu tähän kansioon' : 'Ensimmäinen versio on tallennettu'}: ${tiedostoa(r.maara)}. Mitään ei lähetetty verkkoon.\nTallentaja: ${r.nimi} <${r.osoite}>${r.keksitty ? '. Osoite on keksitty, ja se on vain tässä repossa.' : ''}\n`
})
