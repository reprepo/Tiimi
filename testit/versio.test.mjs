// tiimi --versio ja tieto uudemmasta versiosta. Verkkoa ei käytetä: GitHubin tilalla on paikallinen palvelin.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const odota = ms => new Promise(r => setTimeout(r, ms))
async function kunnes(ehto) { for (let i = 0; i < 100 && !ehto(); i++) await odota(50); assert.ok(ehto(), `ei toteutunut ajoissa: ${ehto}`) }

// Asennettu versio tyhjässä kodissa ja palvelin, joka vastaa funktiolla vastaa(res).
async function ymparisto(t, asennettu, vastaa) {
  const koti = mkdtempSync(join(tmpdir(), 'tiimi-versio-')), osat = join(koti, '.local/share/tiimi'), tieto = join(osat, 'uusin-versio')
  mkdirSync(osat, { recursive: true })
  if (asennettu) writeFileSync(join(osat, 'VERSIO'), `${asennettu}\n`)
  const pyynnot = []
  const palvelin = createServer((req, res) => { pyynnot.push(req); vastaa(res) })
  await new Promise(r => palvelin.listen(0, '127.0.0.1', r))
  t.after(async () => {
    palvelin.closeAllConnections?.(); await new Promise(r => palvelin.close(r))
    rmSync(koti, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const { TMUX, TIIMI_OSAT, TIIMI_PAIVITYSTARKISTUS, ...muut } = process.env
  const env = { ...muut, HOME: koti, TMUX_TMPDIR: koti, TIIMI_VERSIO_OSOITE: `http://127.0.0.1:${palvelin.address().port}/VERSIO` }
  const aja = (args = ['--versio'], lisa = {}, cwd = koti) => {
    const alku = Date.now(), r = spawnSync(join(REPO, 'bin/tiimi'), args, { cwd, env: { ...env, ...lisa }, encoding: 'utf8', timeout: 20e3 })
    return { ulos: r.stdout, huom: r.stderr, tulos: r.status, ms: Date.now() - alku }
  }
  return { koti, osat, tieto, pyynnot, aja, luettu: () => existsSync(tieto) ? readFileSync(tieto, 'utf8').trim() : '' }
}

test('uudemmasta versiosta kerrotaan, ja se tarkistetaan kerran vuorokaudessa', async t => {
  const y = await ymparisto(t, '1.9.0', res => res.end('1.10.0\n'))
  assert.deepEqual([y.aja()].map(r => [r.ulos, r.huom, r.tulos])[0], ['tiimi 1.9.0\n', '', 0])
  await kunnes(() => y.luettu() === '1.10.0')
  const r = y.aja()
  assert.equal(r.ulos, 'tiimi 1.9.0\n')
  assert.match(r.huom, /Uudempi versio 1\.10\.0 on julkaistu \(asennettu 1\.9\.0\)\. Päivitä: tiimi paivita/)
  await odota(300); assert.equal(y.pyynnot.length, 1)
  const eilen = new Date(Date.now() - 25 * 3600e3); utimesSync(y.tieto, eilen, eilen)
  y.aja(); await kunnes(() => y.pyynnot.length === 2)
})

test('pyyntö ei kerro käyttäjästä mitään, vaikka ~/.curlrc lisäisi tunnisteita', async t => {
  const y = await ymparisto(t, '1.0.0', res => res.end('1.0.0\n'))
  writeFileSync(join(y.koti, '.curlrc'), 'user = "nimi:salasana"\n')
  y.aja(); await kunnes(() => y.pyynnot.length === 1)
  const [p] = y.pyynnot, { host, ...otsakkeet } = p.headers
  assert.deepEqual([p.method, p.url, otsakkeet], ['GET', '/VERSIO', { 'user-agent': 'tiimi', accept: '*/*' }])
})

test('samasta tai vanhemmasta versiosta ei kerrota', async t => {
  const y = await ymparisto(t, '1.10.0', res => res.end('1.10.0\n'))
  for (const v of ['1.10.0', '1.9.9']) { writeFileSync(y.tieto, `${v}\n`); assert.equal(y.aja().huom, '') }
})

test('kelvoton vastaus ei näy eikä korvaa aiempaa tietoa', async t => {
  const y = await ymparisto(t, '1.0.0', res => res.end('\x1b[31m<html>Kirjaudu verkkoon 2.0.0</html>\n'))
  writeFileSync(y.tieto, '1.1.0\n'); utimesSync(y.tieto, 0, 0)
  y.aja(); await kunnes(() => y.pyynnot.length === 1); await odota(300)
  assert.equal(y.luettu(), '1.1.0')
  writeFileSync(y.tieto, '\x1b[31m9.9\n'); assert.equal(y.aja().huom, '')
})

test('hidas tai puuttuva verkko ei hidasta eikä kaada komentoa, eikä yritystä toisteta', async t => {
  const y = await ymparisto(t, '1.0.0', () => {}) // ei vastaa koskaan
  const hidas = y.aja(); await kunnes(() => y.pyynnot.length === 1)
  assert.equal(hidas.tulos, 0); assert.ok(hidas.ms < 3000, `kesti ${hidas.ms} ms`)
  y.aja(); await odota(300); assert.equal(y.pyynnot.length, 1)
  rmSync(y.tieto)
  const poikki = y.aja(['--versio'], { TIIMI_VERSIO_OSOITE: 'http://127.0.0.1:1/' })
  assert.deepEqual([poikki.ulos, poikki.huom, poikki.tulos], ['tiimi 1.0.0\n', '', 0])
  assert.ok(existsSync(y.tieto))
})

test('tarkistuksen saa pois, eikä kehitysversio tarkista', async t => {
  const y = await ymparisto(t, '1.0.0', res => res.end('2.0.0\n'))
  y.aja(['--versio'], { TIIMI_PAIVITYSTARKISTUS: '0' })
  assert.match(y.aja(['--versio'], { TIIMI_OSAT: join(REPO, 'yhteinen') }).ulos, /^tiimi \d+\.\d+\.\d+\n$/)
  await odota(300); assert.equal(y.pyynnot.length, 0); assert.ok(!existsSync(join(REPO, 'yhteinen/uusin-versio')))
})

test('ennen numerointia asennettu versio on tuntematon', async t => {
  const y = await ymparisto(t, '', res => res.end('1.0.0\n')), r = y.aja()
  assert.deepEqual([r.ulos, r.huom, r.tulos], ['tiimi (versio tuntematon)\n', '', 0])
})

test('tiimi tila kertoo uudemmasta versiosta', async t => {
  const y = await ymparisto(t, '1.0.0', res => res.end('1.1.0\n')), repo = join(y.koti, 'koe')
  execFileSync('git', ['init', '-q', '-b', 'main', repo]); writeFileSync(y.tieto, '1.1.0\n')
  const r = y.aja(['tila'], {}, repo)
  assert.equal(r.tulos, 0, r.huom); assert.match(r.ulos, /Päätösjono on tyhjä/); assert.match(r.huom, /Uudempi versio 1\.1\.0/)
})
