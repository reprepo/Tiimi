// tiimi repo pura: tiimin luoman git-repon purkaminen väliaikaisessa kansiossa. Aja: node --test testit/purku.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { YKSI, ymparisto } from './ymparisto.mjs'

// Projekti, jonka repon tiimi on luonut komennolla tiimi repo luo.
function projekti(t) {
  const y = ymparisto(t), k = join(y.juuri, 'oma projekti'); mkdirSync(k)
  const kirjoita = (n, sisalto = 'x\n', missa = k) => { mkdirSync(dirname(join(missa, n)), { recursive: true }); writeFileSync(join(missa, n), sisalto) }
  const git = (...a) => execFileSync('git', a, { cwd: k, env: y.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const ok = (...a) => y.ok(...a, { cwd: k }), tunnus = s => /^Tunnus: ([0-9a-f]{12})$/m.exec(s)[1]
  kirjoita('a.txt'); kirjoita('src/b.js'); kirjoita('.env'); ok('repo', 'luo', tunnus(ok('repo', 'tarkista')))
  const tyopuu = nimi => { const p = join(y.juuri, nimi); git('worktree', 'add', '-q', p, '-b', `feat/${nimi}`, 'main'); return p }
  return { y, k, kirjoita, git, ok, tyopuu, tunnus: () => tunnus(ok('repo', 'pura')),
    este: (args, ehto, lisa = {}) => { const r = y.aja('repo', 'pura', ...args, { cwd: k, ...lisa }); assert.equal(r.koodi, 1, r.kaikki); assert.match(r.virhe, ehto); assert.equal(r.ulos, ''); assert.ok(existsSync(join(k, '.git/HEAD'))) } }
}
const tiedostot = k => readdirSync(k, { recursive: true }).filter(n => !/^\.git(\/|$)/.test(n)).sort()

test('purku näyttää ensin, mitä katoaa, ja poistaa sitten repon mutta ei kansion tiedostoja', t => {
  const p = projekti(t), x = p.tyopuu('x'); p.kirjoita('uusi.txt', 'tallentamaton\n'); p.kirjoita('a.txt', 'muokattu\n')
  const ennen = tiedostot(p.k), ulos = p.ok('repo', 'pura')
  assert.match(ulos, /Mitään ei ole vielä purettu/); assert.match(ulos, /historia: 1 tallennettu versio\./); assert.match(ulos, /Nämä työpuut poistetaan:\n {2}.*\/x\n\nTunnus/); assert.doesNotMatch(ulos, /ei ole tässä kansiossa/)
  assert.ok(existsSync(join(p.k, '.git'))); assert.ok(existsSync(x))
  assert.match(p.ok('repo', 'pura', p.tunnus()), /^Repo on purettu, ja kansion tiedostot ovat ennallaan\. Työpuita poistettiin 1\./)
  assert.deepEqual(readdirSync(p.k).sort(), ['.env', '.gitignore', 'a.txt', 'src', 'uusi.txt']); assert.deepEqual(tiedostot(p.k), ennen)
  assert.equal(readFileSync(join(p.k, 'a.txt'), 'utf8'), 'muokattu\n'); assert.equal(existsSync(x), false)
  assert.match(p.y.aja('repo', 'pura', { cwd: p.k }).virhe, /ei ole git-repo/); assert.match(p.ok('repo', 'tarkista'), /Sen voi luoda/)
})

test('työ, joka ei ole käyttäjän kansiossa, luetellaan ennen lupaa', t => {
  const p = projekti(t), x = p.tyopuu('x'), z = p.tyopuu('z'); p.git('worktree', 'add', '-q', '--detach', join(p.y.juuri, 'irti'), 'main')
  for (const [missa, viesti] of [[x, 'kesken 1'], [x, 'kesken 2'], [join(p.y.juuri, 'irti'), 'irrallinen']]) p.git('-C', missa, 'commit', '-q', '--allow-empty', '-m', viesti)
  p.kirjoita('uusi/c.txt', 'x', z); p.kirjoita('a.txt', 'muutos', z); p.kirjoita('.env', 'x', z); p.kirjoita('node_modules/i.js', 'x', z); writeFileSync(join(p.k, '.gitignore'), `${readFileSync(join(p.k, '.gitignore'), 'utf8')}node_modules\n`)
  writeFileSync(join(z, '.gitignore'), readFileSync(join(p.k, '.gitignore'))); symlinkSync(p.k, join(x, 'node_modules')); writeFileSync(join(x, '.gitignore'), readFileSync(join(p.k, '.gitignore')))
  rmSync(join(p.k, 'src/b.js')); p.kirjoita('a.txt', 'stash'); p.git('stash', 'push', '-q', '--', 'a.txt')
  const ulos = p.ok('repo', 'pura')
  assert.match(ulos, /feat\/x: 2 versiota, viimeisin "kesken 2"/); assert.match(ulos, /työpuu irti: 1 versio, viimeisin "irrallinen"/); assert.doesNotMatch(ulos, /feat\/z:/)
  assert.match(ulos, /vain historiassa ja katoavat:\n {2}src\/b\.js\n/); assert.match(ulos, /\(stash\): 1/); assert.match(ulos, /historia: [34] tallennettua versiota/)
  assert.match(ulos, /\/z\n {4}tallentamatonta työtä:\n {6}\.gitignore\n {6}a\.txt\n {6}uusi\/c\.txt\n {4}gitin ohittamia tiedostoja:\n {6}\.env\n/); assert.doesNotMatch(ulos, /node_modules/)
  p.ok('repo', 'pura', p.tunnus()); assert.ok(existsSync(join(p.k, 'a.txt'))); assert.ok(existsSync(join(p.k, '.env'))) // linkin kohdetta ei poisteta
  for (const w of [x, z, join(p.y.juuri, 'irti')]) assert.equal(existsSync(w), false)
})

test('purku kieltäytyy, jos tilanne on muuttunut listan näyttämisen jälkeen', t => {
  const p = projekti(t), x = p.tyopuu('x')
  for (const muutos of [() => p.kirjoita('c.txt', 'x', x), () => p.kirjoita('c.txt', 'pidempi', x), () => p.git('-C', x, 'commit', '-q', '--allow-empty', '-m', 'uusi'), () => p.git('branch', 'toinen'), () => rmSync(join(p.k, 'a.txt'))]) {
    const tunnus = p.tunnus(); muutos(); p.este([tunnus], /tilanne on muuttunut listan näyttämisen jälkeen, mitään ei purettu/); assert.ok(existsSync(x))
  }
  p.este(['--kylla'], /käyttö: tiimi repo pura/); p.este([p.tunnus(), '--kylla'], /käyttö/)
})

test('purku kieltäytyy: repo ei ole tiimin luoma, siinä on etärepo tai komento ajetaan työpuussa', t => {
  const p = projekti(t), x = p.tyopuu('x'), tunnus = p.tunnus()
  assert.match(p.y.aja('repo', 'pura').virhe, /tiimi ei ole luonut tätä repoa/); assert.ok(existsSync(join(p.y.repo, '.git')))
  p.este([], /aja komento kansiossa .*\/oma projekti/, { cwd: x }); p.este([], /aja komento kansiossa/, { cwd: join(p.k, 'src') })
  p.git('remote', 'add', 'toinen', '/ei-ole'); p.este([], /repolla on etärepo/); p.este([tunnus], /repolla on etärepo/); p.git('remote', 'remove', 'toinen')
  p.git('worktree', 'lock', x); p.este([], /on lukittu/); p.git('worktree', 'unlock', x)
  mkdirSync(join(p.k, '.git/modules/ali'), { recursive: true }); p.este([], /alimoduuleja/); assert.ok(existsSync(x))
})

test('kansiosta puuttuvat tiedostot luetellaan, vaikka git ei pidä niitä poistettuina', t => {
  const p = projekti(t); for (let i = 0; i < 12; i++) p.kirjoita(`iso/${i}.txt`); p.kirjoita('src/c.js'); p.git('add', '-A'); p.git('commit', '-qm', 'lisää')
  p.git('rm', '-q', 'src/c.js'); p.git('sparse-checkout', 'set', 'src'); assert.equal(existsSync(join(p.k, 'iso')), false)
  assert.match(p.ok('repo', 'pura'), /vain historiassa ja katoavat:\n {2}iso\/0\.txt\n[^]* {2}ja 3 muuta\n[^]*Kaikki omilla riveillään: tiimi repo pura --kaikki/)
  const kaikki = p.ok('repo', 'pura', '--kaikki'); for (const n of ['iso/9.txt', 'iso/11.txt', 'src/c.js']) assert.ok(kaikki.includes(`\n  ${n}\n`), n); assert.doesNotMatch(kaikki, /muuta\n/)
})

test('käsin siirretyn irrallisen työpuun commitit luetellaan, ja siirretty kansio säilyy', t => {
  const p = projekti(t), x = join(p.y.juuri, 'irti'); p.git('worktree', 'add', '-q', '--detach', x, 'main'); p.git('-C', x, 'commit', '-q', '--allow-empty', '-m', 'irrallinen')
  renameSync(x, `${x}-siirretty`); writeFileSync(join(`${x}-siirretty`, 'oma.txt'), 'x')
  const ulos = p.ok('repo', 'pura'); assert.match(ulos, /kadonnut työpuu irti: 1 versio, viimeisin "irrallinen"/); assert.doesNotMatch(ulos, /Nämä työpuut poistetaan/)
  p.ok('repo', 'pura', p.tunnus()); assert.ok(existsSync(join(`${x}-siirretty`, 'oma.txt')))
})

test('työpuun sisällä oleva toinen repo estää purkamisen, oma sisäkkäinen työpuu ei', t => {
  const p = projekti(t), x = p.tyopuu('x'), ali = join(x, 'loki/oma'); writeFileSync(join(x, '.gitignore'), 'loki/\n')
  for (const missa of [ali, join(x, 'toinen')]) {
    mkdirSync(missa, { recursive: true }); p.git('init', '-q', missa)
    p.este([], new RegExp(`sisällä on toinen git-repo, joka katoaisi historioineen:\n {2}${missa.slice(x.length + 1)}\n`)); rmSync(missa, { recursive: true })
  }
  p.git('worktree', 'add', '-q', join(x, 'sisempi'), '-b', 'feat/sisempi', 'main'); assert.match(p.ok('repo', 'pura', p.tunnus()), /Työpuita poistettiin 2/); assert.equal(existsSync(x), false)
})

test('muutos ohitetun kansion sisällä tai tiedostossa, jota git ei seuraa, muuttaa tunnuksen', t => {
  const p = projekti(t), x = p.tyopuu('x'); writeFileSync(join(x, '.gitignore'), 'loki/\n'); p.kirjoita('loki/a/1.txt', 'x', x)
  let tunnus = p.tunnus(); p.kirjoita('loki/a/2.txt', 'x', x); p.este([tunnus], /tilanne on muuttunut/)
  tunnus = p.tunnus(); p.kirjoita('loki/a/2.txt', 'pidempi', x); p.este([tunnus], /tilanne on muuttunut/)
  tunnus = p.tunnus(); p.git('-C', x, 'update-index', '--skip-worktree', 'a.txt'); p.kirjoita('a.txt', 'piilossa', x); p.este([tunnus], /tilanne on muuttunut/)
  assert.match(p.ok('repo', 'pura'), /tallentamatonta työtä:\n {6}\.gitignore\n {6}a\.txt\n/); p.este(['--kaikki', p.tunnus()], /käyttö/)
})

test('purun jälkeen kerrotaan, mitä jäi, eikä .gitignorea neuvota poistamaan', t => {
  const p = projekti(t), x = p.tyopuu('x'); p.kirjoita('.env', 'x', x)
  p.kirjoita('AGENTS.md', '# Oma\n\n## Tiimityö\n'); p.kirjoita('CLAUDE.md', 'oma ohje\n'); p.kirjoita('docs/AVOIMET.md')
  const ulos = p.ok('repo', 'pura', p.tunnus())
  assert.match(ulos, /\nKansion oma \.env säilyi\. Poistetut \.env-tiedostot olivat työpuissa\.\nSäilytä \.gitignore: .*\nTiimin ohjeet jäivät: .*enää \(AGENTS\.md\)\.\nAvointen asioiden lista jäi: docs\/AVOIMET\.md\.\n$/)
  const q = projekti(t); rmSync(join(q.k, '.env')); rmSync(join(q.k, '.gitignore'))
  assert.equal(q.ok('repo', 'pura', q.tunnus()), 'Repo on purettu, ja kansion tiedostot ovat ennallaan.\n')
})

test('purku kieltäytyy, kun tiimi on käynnissä tai jokin ohjelma käyttää työpuuta', async t => {
  const p = projekti(t), x = p.tyopuu('x'), tunnus = p.tunnus()
  const l = spawn('/bin/sleep', ['60'], { cwd: x, stdio: 'ignore' }); await new Promise(r => l.once('spawn', r))
  p.este([tunnus], /käyttää yhä: sleep \(\d+\)/); l.kill('SIGKILL'); await new Promise(r => l.once('close', r))
  p.ok(...YKSI); p.este([], /tiimi on käynnissä\. Sulje se ensin/); p.este([tunnus], /tiimi on käynnissä/)
  p.ok('lopeta', '--kylla'); p.ok('repo', 'pura', p.tunnus()); assert.equal(existsSync(join(p.k, '.git')), false)
})

test('vieras kansio kadonneen työpuun paikalla säilyy', t => {
  const p = projekti(t), x = p.tyopuu('x'); rmSync(x, { recursive: true }); mkdirSync(x); writeFileSync(join(x, 'oma.txt'), 'x')
  p.este([], /ei ole enää tämän repon työpuu/); assert.ok(existsSync(join(x, 'oma.txt')))
  rmSync(x, { recursive: true }); p.ok('repo', 'pura', p.tunnus()) // kokonaan poistettu työpuu ei estä purkamista
})
