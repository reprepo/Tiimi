// Merge-vuoron ja selaimen lukot väliaikaisessa repossa. Aja: node --test testit/lukot.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const komento = fileURLToPath(new URL('../bin/tiimi', import.meta.url))
const koe = mkdtempSync(join(tmpdir(), 'tiimi-lukot-'))
after(() => rmSync(koe, { recursive: true, force: true }))
const repo = join(koe, 'repo')
execFileSync('git', ['init', '-q', '-b', 'main', repo])
const env = { ...process.env, HOME: koe, TMUX_TMPDIR: koe }
delete env.TMUX

const ajaYmparistossa = (env, ...args) => new Promise(valmis => execFile('bash', [komento, ...args], { cwd: repo, env }, (virhe, ulos, err) => valmis({ koodi: virhe ? virhe.code : 0, ulos, err })))
const aja = (...args) => ajaYmparistossa(env, ...args)
const tila = join(repo, '.git', 'tiimi')
const lukko = (nimi, kuka, alku) => { mkdirSync(join(tila, nimi), { recursive: true }); writeFileSync(join(tila, nimi, 'kuka'), `${kuka}\n`); writeFileSync(join(tila, nimi, 'alku'), `${alku}\n`) }
const nyt = () => Math.floor(Date.now() / 1000)

for (const [mika, valinnat] of [['vuoro', []], ['selain', ['--muisti', '1']]]) {
  test(`${mika}: yhtä aikaa pyytävistä täsmälleen yksi saa lukon`, async () => {
    for (let kierros = 0; kierros < 30; kierros++) {
      if (kierros % 2) lukko(mika, 'kaatunut', 1000) // joka toisella kierroksella vanhentunut lukko
      const tulokset = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(n => aja(mika, 'ota', `istunto-${n}`, ...valinnat)))
      assert.equal(tulokset.filter(t => t.koodi === 0).length, 1, `kierros ${kierros}`)
      rmSync(join(tila, mika), { recursive: true })
    }
  })

  test(`${mika}: vain haltija vapauttaa, ja tuore lukko pitää`, async () => {
    lukko(mika, 'toinen', nyt())
    assert.equal((await aja(mika, 'ota', 'minä', ...valinnat)).koodi, 1)
    assert.equal((await aja(mika, 'vapauta', 'minä')).koodi, 1)
    assert.ok(existsSync(join(tila, mika)))
    assert.equal((await aja(mika, 'vapauta', 'toinen')).koodi, 0)
    assert.ok(!existsSync(join(tila, mika)))
  })

  test(`${mika}: kesken jäänyt lukko ei jää pysyväksi, ja --odota 08 kelpaa`, async () => {
    mkdirSync(join(tila, mika), { recursive: true }) // ottaja kuoli ennen kuin kirjasi nimensä
    const t = await aja(mika, 'ota', 'minä', '--odota', '08', ...valinnat)
    assert.equal(t.koodi, 0, t.err)
    assert.equal((await aja(mika, 'vapauta', 'minä')).koodi, 0)
  })
}

test('ilman flockia lukkoa ei anneta, ja syy kerrotaan', async () => {
  const polku = join(koe, 'ohjelmat')
  mkdirSync(polku)
  for (const o of ['bash', 'basename', 'cat', 'date', 'git', 'mkdir', 'rm', 'sed', 'tr']) symlinkSync(execFileSync('bash', ['-c', `command -v ${o}`], { encoding: 'utf8' }).trim(), join(polku, o))
  const t = await ajaYmparistossa({ ...env, PATH: polku }, 'vuoro', 'ota', 'minä')
  assert.equal(t.koodi, 1)
  assert.match(t.err, /flock puuttuu/)
  assert.ok(!existsSync(join(tila, 'vuoro')))
})

test('johtaja: yhtä aikaa avautuvat istunnot kirjautuvat kaikki', async () => {
  const tunnisteet = [1, 2, 3, 4, 5, 6].map(n => `tunniste-${n}`)
  for (let kierros = 0; kierros < 10; kierros++) {
    rmSync(join(tila, 'johtajat'), { force: true })
    for (const t of await Promise.all(tunnisteet.map(t => aja('johtaja', t)))) assert.equal(t.koodi, 0, t.err)
    assert.deepEqual(readFileSync(join(tila, 'johtajat'), 'utf8').trim().split('\n').sort(), tunnisteet)
  }
})
