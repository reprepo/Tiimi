#!/usr/bin/env node
// Tiimin luoman git-repon purkaminen. Käyttäjän kansion tiedostot jäävät ennalleen, mutta historia ja työpuut poistuvat.
//   purku.mjs             kertoo, mitä katoaisi; ei muuta mitään
//   purku.mjs <tunnus>    purkaa repon, jos tilanne on sama kuin näytettäessä
// Komento tiimi repo pura tarkistaa ensin, että tiimi on suljettu.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { aja, este, git, maara, nayta, nollista, polku, RIIPPUVUUS, tavuina } from './repo.mjs'

const NAYTA = 10
const alla = (kansio, p) => p === kansio || p.startsWith(kansio === '/' ? '/' : `${kansio}/`)
const oikea = p => { try { return realpathSync(p) } catch { return '' } }

/** Ohjelmat, joiden työkansio on kansiossa: esimerkiksi rooli, joka on käynnistetty ilman tiimiä. */
function kayttajat(kansio) {
  return readdirSync('/proc').filter(p => /^\d+$/.test(p)).flatMap(pid => {
    try { return alla(kansio, readlinkSync(`/proc/${pid}/cwd`)) ? [`${readFileSync(`/proc/${pid}/comm`, 'utf8').trim()} (${pid})`] : [] } catch { return [] }
  })
}

function tyopuut(kansio) {
  const puut = git(['-C', kansio, 'worktree', 'list', '--porcelain']).ulos.split('\n\n').slice(1).filter(l => l.trim()).map(lohko => {
    const rivi = nimi => lohko.split('\n').find(r => r === nimi || r.startsWith(`${nimi} `))?.slice(nimi.length + 1)
    return { polku: polku(rivi('worktree')).toString(), haara: rivi('branch')?.replace('refs/heads/', '') ?? '', karki: rivi('HEAD'), lukittu: rivi('locked') !== undefined }
  })
  return puut.filter(p => existsSync(p.polku)).map(p => {
    const nimi = nayta(tavuina(p.polku)), todellinen = realpathSync(p.polku)
    if (alla(todellinen, kansio) || alla(todellinen, oikea(homedir()))) este(`työpuun ${nimi} sisällä on kotihakemistosi tai tämä kansio, joten sitä ei poisteta`)
    const yhteinen = git(['-C', p.polku, 'rev-parse', '--git-common-dir'], { ok: false }).ulos.trim()
    if (!yhteinen || oikea(polku(yhteinen.startsWith('/') ? yhteinen : `${tavuina(p.polku)}/${yhteinen}`)) !== join(kansio, '.git')) este(`kansio ${nimi} ei ole enää tämän repon työpuu. Tarkista se: git worktree list`)
    if (p.lukittu) este(`työpuu ${nimi} on lukittu. Avaa se, jos sen saa poistaa: git worktree unlock "${nimi}"`)
    const kaytossa = kayttajat(todellinen)
    if (kaytossa.length) este(`työpuuta ${nimi} käyttää yhä: ${kaytossa.slice(0, 5).join(', ')}. Sulje se ensin.`)
    const muutokset = [], ohitetut = [], rivit = nollista(git(['--no-optional-locks', '-C', p.polku, 'status', '--porcelain', '-z', '--no-renames', '--ignored=matching', '--untracked-files=all']).ulos)
    for (const r of rivit) {
      const n = r.slice(3), osa = n.replace(/\/$/, '')
      if (r.startsWith('!!') && osa.split('/').some(o => RIIPPUVUUS.has(o))) continue // syntyy uudelleen
      let t = null; try { t = lstatSync(Buffer.concat([Buffer.from(`${p.polku}/`), polku(osa)])) } catch { /* poistettu tiedosto */ }
      if (t?.isSymbolicLink() && r.startsWith('!!')) continue // linkki pääkopion riippuvuuksiin
      (r.startsWith('!!') ? ohitetut : muutokset).push({ nimi: n, koko: t?.size, aika: t?.mtimeMs })
    }
    return { ...p, muutokset, ohitetut }
  })
}

/** Mitä purkaminen poistaisi. Ei muuta mitään. */
export function tilanne(kansio) {
  const r = git(['rev-parse', '--show-toplevel'], { ok: false })
  if (r.koodi !== 0) este('tämä kansio ei ole git-repo, joten purettavaa ei ole')
  const g = ['-C', kansio], paakopio = polku(/^worktree (.*)$/m.exec(git(['worktree', 'list', '--porcelain']).ulos)[1]).toString()
  if (oikea(paakopio) !== kansio) este(`aja komento kansiossa ${paakopio}`)
  if (!lstatSync(join(kansio, '.git')).isDirectory()) este('.git ei ole tavallinen kansio, joten repoa ei pureta')
  const luotu = git([...g, 'config', '--local', '--get', 'tiimi.luotu'], { ok: false }).ulos.trim()
  if (!luotu) este('tiimi ei ole luonut tätä repoa, joten se ei pura sitä')
  if (git([...g, 'remote']).ulos.trim()) este('repolla on etärepo, joten tiimi ei pura sitä')
  const moduulit = join(kansio, '.git', 'modules')
  if (existsSync(moduulit) && readdirSync(moduulit).length) este('repossa on alimoduuleja, joiden historia katoaisi, joten tiimi ei pura sitä')

  const puut = tyopuut(kansio)
  const viitteet = git([...g, 'for-each-ref', '--format=%(objectname) %(refname)']).ulos.split('\n').filter(v => v && !v.includes(' refs/tiimi/'))
  const kohteet = [...viitteet.filter(v => !v.endsWith(' refs/stash')).map(v => { const [o, ...n] = v.split(' '); return { karki: o, nimi: n.join(' ').replace(/^refs\/(heads|tags)\//, '') } }),
    ...puut.filter(p => !p.haara).map(p => ({ karki: p.karki, nimi: tavuina(`työpuu ${basename(p.polku)}`) }))]
  const yhdistamatta = kohteet.flatMap(k => {
    const n = Number(git([...g, 'rev-list', '--count', k.karki, '--not', 'HEAD']).ulos)
    return n ? [{ nimi: k.nimi, maara: n, viimeisin: git([...g, 'log', '-1', '--format=%s', k.karki]).ulos.trim() }] : []
  })
  const poistetut = nollista(git(['--no-optional-locks', ...g, 'ls-files', '-z', '--deleted']).ulos)
  const muistissa = git([...g, 'stash', 'list']).ulos.split('\n').filter(Boolean).length
  const versioita = Number(git([...g, 'rev-list', '--count', '--exclude=refs/stash', '--exclude=refs/tiimi/*', '--all']).ulos), karki = git([...g, 'rev-parse', 'HEAD']).ulos.trim()
  const tunnus = createHash('sha256').update(JSON.stringify([kansio, luotu, karki, viitteet, puut, poistetut, muistissa])).digest('hex').slice(0, 12)
  return { kansio, luotu, versioita, puut, yhdistamatta, poistetut, muistissa, tunnus }
}

const nimet = (l, sisennys) => [...l.slice(0, NAYTA).map(n => `${sisennys}${nayta(n)}`), ...(l.length > NAYTA ? [`${sisennys}ja ${l.length - NAYTA} muuta`] : [])]

export function kerro(t) {
  const ulos = [`Kansio: ${nayta(tavuina(t.kansio))}`, `Tiimi loi repon ${t.luotu.slice(0, 10).split('-').reverse().map(Number).join('.')}. Mitään ei ole vielä purettu.`, '',
    'Säilyy: kaikki tämän kansion tiedostot sellaisina kuin ne ovat nyt.', '',
    'Katoaa lopullisesti:', `  historia: ${maara(t.versioita, 'tallennettu versio', 'tallennettua versiota')}. Muutoksia ei voi enää perua.`, '  tiimin tiedot: kokoonpano ja päätösjono']
  if (t.muistissa) ulos.push(`  gitin sivuun panemat muutokset (stash): ${t.muistissa}`)
  if (t.poistetut.length) ulos.push('', 'Nämä tiedostot ovat enää vain historiassa ja katoavat:', ...nimet(t.poistetut, '  '))
  if (t.yhdistamatta.length) ulos.push('', 'Tätä työtä ei ole tässä kansiossa, ja se katoaa:', ...t.yhdistamatta.map(y => `  ${nayta(y.nimi)}: ${maara(y.maara, 'versio', 'versiota')}, viimeisin "${nayta(y.viimeisin)}"`))
  if (t.puut.length) {
    ulos.push('', 'Nämä työpuut poistetaan:')
    for (const p of t.puut) {
      ulos.push(`  ${nayta(tavuina(p.polku))}`)
      if (p.muutokset.length) ulos.push('    tallentamatonta työtä:', ...nimet(p.muutokset.map(m => m.nimi), '      '))
      if (p.ohitetut.length) ulos.push('    gitin ohittamia tiedostoja:', ...nimet(p.ohitetut.map(m => m.nimi), '      '))
    }
  }
  return `${[...ulos, '', `Tunnus: ${t.tunnus}`].join('\n')}\n`
}

export function pura(kansio, tunnus) {
  const t = tilanne(kansio)
  if (t.tunnus !== tunnus) este('tilanne on muuttunut listan näyttämisen jälkeen, mitään ei purettu.\nAja tiimi repo pura uudestaan ja näytä uusi lista käyttäjälle.')
  // Sisäkkäisistä työpuista sisempi ensin.
  let poistettu = 0
  for (const p of [...t.puut].sort((a, b) => b.polku.length - a.polku.length)) {
    try { git(['-C', kansio, 'worktree', 'remove', '--force', p.polku]); poistettu++ }
    catch (e) { este(`työpuun ${nayta(tavuina(p.polku))} poisto ei onnistunut, ja purku jäi kesken. Työpuita poistettiin ${poistettu}. Repo ja historia ovat ennallaan.\n${e.message}`) }
  }
  // Ensin uusi nimi: keskeytys ei jätä kansioon puoliksi poistettua repoa.
  const pois = mkdtempSync(join(kansio, '.tiimi-purku-'))
  renameSync(join(kansio, '.git'), join(pois, 'git'))
  try { rmSync(pois, { recursive: true, force: true }) } catch (e) { este(`repo on purettu, mutta kansion ${pois} poisto ei onnistunut (${e.code}). Poista se itse.`) }
  return t
}

if (process.argv[1] && basename(process.argv[1]) === 'purku.mjs') aja(kansio => {
  const [tunnus, ...loput] = process.argv.slice(2)
  if (loput.length || (tunnus !== undefined && !/^[0-9a-f]{12}$/.test(tunnus))) este('käyttö: tiimi repo pura [<tunnus>] (ilman tunnusta komento vain näyttää, mitä katoaisi)')
  if (tunnus === undefined) return kerro(tilanne(kansio))
  const t = pura(kansio, tunnus)
  return `Repo on purettu, ja kansion tiedostot ovat ennallaan.${t.puut.length ? ` Työpuita poistettiin ${t.puut.length}.` : ''}\nTiedostot .gitignore ja CLAUDE.md (tai AGENTS.md) jäivät: voit poistaa ne, jos et tarvitse niitä.\n`
})
