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
const [KOMENNOT, POISTUVAT] = [...OSIO.matchAll(/```bash\n([^]*?)```/g)].map(m => m[1].trim()), [LUO, HAARA, SIIRRA] = KOMENNOT.split('\n')
const [YHDISTA] = OSIO.match(/git merge --no-edit[^`]*/)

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
  return { y, kansio, julkaisu, git, kirjoita, sisalto, era, saannosta, poistuvat: () => { const r = saannosta(POISTUVAT, julkaisu); assert.equal(r.koodi, 0, r.virhe); return r.ulos }, siirra: () => saannosta(SIIRRA, julkaisu), haara: () => saannosta(HAARA, julkaisu).ulos }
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

// Tiedosto on vahingossa repossa, ja käyttäjän kansiossa on sama tiedosto. Paluuarvo: käyttäjä lopettaa seurannan, ja päähaara yhdistetään erään.
function vahingossa(p, nimi, teksti) {
  p.kirjoita(p.kansio, nimi, teksti); p.git(p.kansio, 'add', '-f', nimi); p.git(p.kansio, 'commit', '-qm', 'vahingossa'); p.git(p.julkaisu, 'merge', '-q', '--ff-only', 'main'); assert.equal(p.poistuvat(), '')
  return () => { p.git(p.kansio, 'rm', '-q', '--cached', nimi); p.git(p.kansio, 'commit', '-qm', 'seuranta pois'); const r = p.saannosta(YHDISTA, p.julkaisu); assert.equal(r.koodi, 0, r.ulos + r.virhe); assert.equal(p.poistuvat(), '') }
}

test('ohitettu tiedosto, jonka erä poistaa tai nimeää uudelleen, huomataan ennen siirtoa ja säilyy käyttäjän kansiossa', t => {
  const nimi = 'käyttäjän "oma" tieto.txt', teksti = 'A=1\nB=2\nC=3\n'
  for (const komento of [['rm', '-q', nimi, 'b.txt'], ['mv', nimi, 'malli.txt']]) {
    const p = projekti(t), lopeta = vahingossa(p, nimi, teksti); p.git(p.julkaisu, ...komento); p.kirjoita(p.julkaisu, '.gitignore', '*.env\n*tieto.txt\n'); p.git(p.julkaisu, 'add', '-A'); p.git(p.julkaisu, 'commit', '-qm', 'erä')
    assert.equal(p.poistuvat(), JSON.stringify(nimi)); lopeta() // b.txt ei ole listalla
    assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto(nimi), teksti); assert.equal(existsSync(join(p.kansio, 'b.txt')), komento[0] === 'mv')
  }
})

test('salaisuustiedosto huomataan, vaikka erä ei lisää sitä .gitignoreen, eikä tavallisista poistoista kysytä', t => {
  for (const nimi of ['.env', '.env.local', 'käyttäjä.env', 'avain.pem']) {
    const p = projekti(t); p.kirjoita(p.kansio, '.gitignore', ''); p.git(p.kansio, 'commit', '-qam', 'ei ohituksia'); const lopeta = vahingossa(p, nimi, 'salaisuus\n')
    p.git(p.julkaisu, 'mv', nimi, 'malli.example'); p.git(p.julkaisu, 'rm', '-q', 'b.txt'); p.git(p.julkaisu, 'commit', '-qm', 'erä'); assert.equal(p.poistuvat(), nimi)
    lopeta(); assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto(nimi), 'salaisuus\n')
  }
  const p = projekti(t), nimet = ['avaimet.js', 'environment.ts', 'keyboard.key.ts', '.env.example', 'secrets.md']; p.era(Object.fromEntries(nimet.map(n => [n, 'x\n']))); assert.equal(p.siirra().koodi, 0)
  p.git(p.julkaisu, 'rm', '-q', ...nimet); p.git(p.julkaisu, 'commit', '-qm', 'poistot'); assert.equal(p.poistuvat(), ''); assert.equal(p.siirra().koodi, 0)
})

test('peruminen ei tuo salaisuustiedostoa takaisin repoon eikä muuta käyttäjän tiedostoa', t => {
  const p = projekti(t), lopeta = vahingossa(p, '.env', 'salaisuus\n'); p.git(p.julkaisu, 'checkout', '-qb', 'feat/x'); p.git(p.julkaisu, 'mv', '.env', '.env.example'); p.era({ 'a.txt': 'a2\n' })
  p.git(p.julkaisu, 'checkout', '-q', 'julkaisu'); p.git(p.julkaisu, 'merge', '-q', '--no-ff', '-m', 'erä', 'feat/x'); const era = p.git(p.julkaisu, 'rev-parse', 'HEAD'); lopeta(); assert.equal(p.siirra().koodi, 0)
  p.kirjoita(p.kansio, '.env', 'uusi salaisuus\n'); p.git(p.julkaisu, 'revert', '--no-edit', '-m', '1', era)
  assert.equal(p.git(p.julkaisu, 'ls-files', '.env'), '.env'); assert.notEqual(p.siirra().koodi, 0); assert.equal(p.sisalto('.env'), 'uusi salaisuus\n')
  p.git(p.julkaisu, 'rm', '-q', '.env'); p.git(p.julkaisu, 'commit', '-qm', 'salaisuus pois')
  assert.equal(p.siirra().koodi, 0); assert.equal(p.sisalto('.env'), 'uusi salaisuus\n'); assert.equal(p.sisalto('a.txt'), 'a1\n'); assert.equal(p.git(p.kansio, 'ls-files', '.env'), '')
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
