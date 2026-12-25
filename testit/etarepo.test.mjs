// Projekti ilman etärepoa: sääntöjen komennot ajetaan sellaisinaan oikeassa repossa. Aja: node --test testit/etarepo.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { ymparisto } from './ymparisto.mjs'

const lue = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const SAANNOT = lue('claude/tiimi/SAANNOT.md')
const OSIO = SAANNOT.split('### Kun projektilla ei ole etärepoa\n')[1].split(/^##/m)[0]
const [LUO, HAARA, SIIRRA] = OSIO.match(/```bash\n([^]*?)```/)[1].trim().split('\n')

// Käyttäjän kansio (pääkopio) ja sen vieressä julkaisutyöpuu, joka on luotu säännön komennolla.
function projekti(t) {
  const y = ymparisto(t), kansio = y.repo, julkaisu = join(y.juuri, 'koe-julkaisu')
  const git = (missa, ...a) => execFileSync('git', a, { cwd: missa, env: y.env, encoding: 'utf8' }).trim()
  const saannosta = (komento, missa) => {
    const k = komento.replaceAll('<repo>', 'koe').replaceAll('<päähaara>', 'main').replaceAll('<pääkopio>', '"$PAAKOPIO"')
    assert.doesNotMatch(k, /[<>]/)
    const r = spawnSync('bash', ['-c', k], { cwd: missa, env: { ...y.env, PAAKOPIO: kansio }, encoding: 'utf8' })
    return { koodi: r.status, ulos: r.stdout.trim(), virhe: r.stderr }
  }
  const kirjoita = (missa, nimi, teksti) => writeFileSync(join(missa, nimi), teksti)
  const sisalto = nimi => readFileSync(join(kansio, nimi), 'utf8')
  kirjoita(kansio, '.gitignore', '*.env\n'); kirjoita(kansio, 'a.txt', 'a1\n'); kirjoita(kansio, 'b.txt', 'b1\n')
  git(kansio, 'add', '-A'); git(kansio, 'commit', '-qm', 'Ensimmäinen versio')
  const r = saannosta(LUO, kansio); assert.equal(r.koodi, 0, r.virhe)
  const era = (tiedostot, viesti = 'erä') => {
    for (const [n, s] of Object.entries(tiedostot)) kirjoita(julkaisu, n, s)
    git(julkaisu, 'add', '-Af'); git(julkaisu, 'commit', '-qm', viesti)
  }
  return { y, kansio, julkaisu, git, kirjoita, sisalto, era, saannosta, siirra: () => saannosta(SIIRRA, julkaisu), haara: () => saannosta(HAARA, julkaisu).ulos }
}

test('valmis erä siirtyy käyttäjän kansioon, ja muutoksen voi perua historiaa poistamatta', t => {
  const p = projekti(t); assert.equal(p.git(p.kansio, 'remote'), ''); assert.equal(p.haara(), 'main')
  p.git(p.julkaisu, 'checkout', '-qb', 'feat/x'); p.era({ 'a.txt': 'a2\n', 'uusi.txt': 'u\n' })
  p.git(p.julkaisu, 'checkout', '-q', 'julkaisu'); p.git(p.julkaisu, 'merge', '-q', '--no-ff', '-m', "Merge branch 'feat/x': uusi", 'feat/x')
  assert.equal(p.sisalto('a.txt'), 'a1\n')
  assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto('a.txt'), 'a2\n'); assert.equal(p.sisalto('uusi.txt'), 'u\n')
  assert.equal(p.git(p.kansio, 'status', '--short'), '')
  p.git(p.julkaisu, 'revert', '--no-edit', '-m', '1', 'HEAD')
  assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto('a.txt'), 'a1\n'); assert.equal(existsSync(join(p.kansio, 'uusi.txt')), false)
  assert.match(p.git(p.kansio, 'log', '--format=%s'), /Merge branch 'feat\/x': uusi/)
})

test('siirto ei korvaa käyttäjän tallentamattomia, uusia eikä gitin ohittamia tiedostoja', t => {
  for (const nimi of ['a.txt', 'uusi.txt', 'salaisuus.env']) {
    const p = projekti(t); p.kirjoita(p.kansio, nimi, 'käyttäjän oma\n'); p.era({ [nimi]: 'agentin\n', 'b.txt': 'b2\n' })
    const ennen = p.git(p.kansio, 'rev-parse', 'HEAD'), r = p.siirra()
    assert.notEqual(r.koodi, 0, nimi); assert.match(r.virhe, new RegExp(nimi.replace('.', '\\.')))
    assert.equal(p.sisalto(nimi), 'käyttäjän oma\n'); assert.equal(p.sisalto('b.txt'), 'b1\n'); assert.equal(p.git(p.kansio, 'rev-parse', 'HEAD'), ennen)
  }
})

test('siirto pysähtyy käyttäjän muutoksiin, vaikka hänen git-asetuksensa siirtäisi ne syrjään (merge.autoStash)', t => {
  const p = projekti(t); p.git(p.kansio, 'config', 'merge.autoStash', 'true'); p.kirjoita(p.kansio, 'a.txt', 'käyttäjän oma\n'); p.era({ 'a.txt': 'agentin\n' })
  assert.notEqual(p.siirra().koodi, 0); assert.equal(p.sisalto('a.txt'), 'käyttäjän oma\n'); assert.equal(p.git(p.kansio, 'stash', 'list'), '')
})

test('tiedosto, jonka seurannan erä lopettaa, huomataan ennen siirtoa ja säilyy, kun käyttäjä lopettaa seurannan itse', t => {
  const p = projekti(t), [tarkistus] = OSIO.match(/git diff --no-renames[^`]*/), listaa = () => p.saannosta(tarkistus, p.julkaisu).ulos
  p.kirjoita(p.kansio, 'oma.env', 'salaisuus\n'); p.git(p.kansio, 'add', '-f', 'oma.env'); p.git(p.kansio, 'commit', '-qm', 'vahingossa')
  p.git(p.julkaisu, 'merge', '-q', '--ff-only', 'main'); assert.equal(listaa(), '')
  p.git(p.julkaisu, 'rm', '-q', 'oma.env', 'b.txt'); p.git(p.julkaisu, 'commit', '-qm', 'erä'); assert.equal(listaa(), 'oma.env')
  p.git(p.kansio, 'rm', '-q', '--cached', 'oma.env'); p.git(p.kansio, 'commit', '-qm', 'seuranta pois'); p.git(p.julkaisu, 'merge', '-q', '--no-edit', 'main')
  assert.equal(listaa(), ''); assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto('oma.env'), 'salaisuus\n'); assert.equal(existsSync(join(p.kansio, 'b.txt')), false)
})

test('tiedosto, jonka erä nimeää uudelleen ja ohittaa, huomataan ennen siirtoa ja säilyy käyttäjän kansiossa', t => {
  const p = projekti(t), [tarkistus] = OSIO.match(/git diff --no-renames[^`]*/), [yhdista] = OSIO.match(/git merge --no-edit[^`]*/), listaa = () => p.saannosta(tarkistus, p.julkaisu).ulos
  const nimi = 'käyttäjän oma.env', teksti = 'A=1\nB=2\nC=3\n'; p.kirjoita(p.kansio, nimi, teksti); p.git(p.kansio, 'add', '-f', nimi); p.git(p.kansio, 'commit', '-qm', 'vahingossa')
  p.git(p.julkaisu, 'merge', '-q', '--ff-only', 'main'); p.git(p.julkaisu, 'mv', nimi, 'malli.txt'); p.git(p.julkaisu, 'commit', '-qm', 'erä')
  assert.match(p.git(p.julkaisu, 'show', '--format=', '--name-status', '-M'), /^R100/); assert.match(listaa(), /oma\.env/)
  p.git(p.kansio, 'rm', '-q', '--cached', nimi); p.git(p.kansio, 'commit', '-qm', 'seuranta pois')
  const r = p.saannosta(yhdista, p.julkaisu); assert.equal(r.koodi, 0, r.ulos + r.virhe); assert.equal(listaa(), '')
  assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto(nimi), teksti); assert.equal(p.sisalto('malli.txt'), teksti)
})

test('käyttäjän muutos muuhun tiedostoon ei estä siirtoa, ja liikkunut päähaara estää sen, kunnes se on yhdistetty', t => {
  const p = projekti(t); p.kirjoita(p.kansio, 'b.txt', 'käyttäjän oma\n'); p.era({ 'a.txt': 'a2\n' })
  assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto('a.txt'), 'a2\n'); assert.equal(p.sisalto('b.txt'), 'käyttäjän oma\n')
  p.git(p.kansio, 'commit', '-qam', 'Käyttäjän tallennus'); p.era({ 'a.txt': 'a3\n' })
  assert.notEqual(p.siirra().koodi, 0); assert.equal(p.sisalto('a.txt'), 'a2\n')
  p.git(p.julkaisu, 'merge', '-q', '--no-edit', 'main'); assert.equal(p.siirra().koodi, 0)
  assert.equal(p.sisalto('a.txt'), 'a3\n'); assert.equal(p.sisalto('b.txt'), 'käyttäjän oma\n')
})

test('etärepollisen projektin ohjeet ovat ennallaan, ja etärepoton projekti ohjataan sääntöihin', () => {
  assert.ok(SAANNOT.includes('git fetch origin && git worktree add ../<repo>-<nimi> -b feat/<nimi> origin/<päähaara>'))
  assert.ok(SAANNOT.includes('Käsiteltävä väli on `refs/tiimi/<viite>..origin/<päähaara>`'))
  assert.match(OSIO, /^\nTämä kohta koskee vain projektia, jossa `git remote` ei tulosta mitään\./)
  for (const kansio of ['claude/skills', 'gemini/config/skills']) for (const s of ['tiimi', 'tiimi-tila', 'tiimi-alusta'])
    assert.match(lue(`${kansio}/${s}/SKILL.md`), /`git remote`/, `${kansio}/${s}`)
})
