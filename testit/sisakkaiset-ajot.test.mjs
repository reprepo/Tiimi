// Ajot ja hiljaiset hetket toistensa sisällä. Aja: node --test testit/sisakkaiset-ajot.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, nuku, enintaan, odota, ymparisto } from './ymparisto.mjs'

test('hiljaa ajon sisällä mittaa eikä pysäytä itseään, ja ajo hiljaisen hetken sisällä kieltäytyy', async t => {
  const y = ymparisto(t)
  const a = y.taustalle('ajo', 'a', '--', KOMENTO, 'hiljaa', 'm', '--', 'echo', 'mitattu')
  const r = await enintaan(60e3, a.loppu); assert.ok(r, 'mittaus jäi jumiin'); assert.equal(r.koodi, 0); assert.match(r.ulos, /mitattu/)
  // Kutsuja on ehtinyt päättyä: mittaus kuuluu ajoon enää istuntonsa kautta.
  const o = y.taustalle('ajo', 'a', '--', 'bash', '-c', `( '${KOMENTO}' hiljaa m -- touch '${y.juuri}/orpo' & ); until [ -e '${y.juuri}/orpo' ]; do '${SLEEP}' 0.1; done`)
  const s = await enintaan(60e3, o.loppu); if (!s) spawnSync('pkill', ['-KILL', '-f', `hiljaa m -- touch ${y.juuri}/orpo`]); assert.ok(s, 'orvoksi jäänyt mittaus jäi jumiin'); assert.equal(s.koodi, 0)
  const b = y.taustalle('hiljaa', 'm', '--', KOMENTO, 'ajo', 'a', '--', 'true')
  const q = await enintaan(60e3, b.loppu); assert.ok(q, 'ajo jäi odottamaan'); assert.equal(q.koodi, 1); assert.match(q.ulos, /hiljaisen hetken sisällä/)
})

test('sisäkkäinen ajo ja sisäkkäinen hiljainen hetki eivät jää odottamaan itseään', async t => {
  const y = ymparisto(t); y.ok('ajo', 'raja', '1')
  for (const laji of ['ajo', 'hiljaa']) {
    const r = await enintaan(60e3, y.taustalle(laji, 'a', '--', KOMENTO, laji, 'b', '--', 'sh', '-c', 'echo sisempi; exit 3').loppu)
    assert.ok(r, `${laji} jäi jumiin`); assert.equal(r.koodi, 3); assert.match(r.ulos, /sisempi/)
  }
  assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/1, jonossa 0\.\n$/)
})

test('taustalle jäänyt sisempi ajo vie paikan ja pysähtyy hiljaisen hetken ajaksi, vaikka ulompi on päättynyt', async t => {
  const y = ymparisto(t), laskuri = join(y.juuri, 'laskuri'), portti = join(y.juuri, 'portti'), lue = () => readFileSync(laskuri, 'utf8'); y.ok('ajo', 'raja', '1')
  const sisempi = `'${KOMENTO}' ajo sisempi -- sh -c "while [ -d '${y.juuri}' ] && [ ! -e '${portti}' ]; do printf + >> '${laskuri}'; '${SLEEP}' 0.1; done"`
  assert.equal((await y.taustalle('ajo', 'u', '--', 'sh', '-c', `${sisempi} >/dev/null 2>&1 & until [ -s '${laskuri}' ]; do '${SLEEP}' 0.05; done`).loppu).koodi, 0)
  assert.match(y.ok('ajo', 'tila'), /käynnissä 1\/1[^]*käynnissä: sisempi/)
  const toinen = y.taustalle('ajo', 'toinen', '--', 'sh', '-c', `printf x >> '${laskuri}'`)
  assert.match(y.ok('hiljaa', 'h', '--', 'sh', '-c', `'${SLEEP}' 0.3; wc -c < '${laskuri}'; '${SLEEP}' 0.8; wc -c < '${laskuri}'`), /^(\d+)\n\1$/m)
  const ennen = lue().length; await odota(() => lue().length > ennen, 'sisempi jatkuu'); assert.match(lue(), /^\++$/); writeFileSync(portti, '')
  assert.equal((await toinen.loppu).koodi, 0); assert.match(lue(), /^\++x$/) // odotti sisempää
  assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/1/)
})

test('kolmannen tason ajo vie paikan, vuorottelee ja pysähtyy hiljaisen hetken ajaksi', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''; y.ok('ajo', 'raja', '1')
  const skripti = (nimi, sisalto) => { const p = join(y.juuri, nimi); writeFileSync(p, `#!/bin/bash\n${sisalto}\n`); chmodSync(p, 0o755); return p }, portti = join(y.juuri, 'portti')
  const tyo = skripti('tyo', `printf + >> '${loki}'; while [ -d '${y.juuri}' ] && [ ! -e '${portti}' ]; do printf . >> '${loki}'; '${SLEEP}' 0.1; done; printf - >> '${loki}'`)
  const keski = skripti('keski', `for i in 1 2 3; do '${KOMENTO}' ajo "k$i" -- '${tyo}' >/dev/null 2>&1 & done; '${SLEEP}' 0.5`)
  // Keskimmäinen ja ulompi päättyvät ennen sisimpiä: ne vuorottelevat silti, ja uusi ajo odottaa niitä.
  assert.equal((await y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', keski).loppu).koodi, 0)
  // Ensimmäinen sisin ajo on käynnissä, kunnes portti avautuu.
  await odota(() => /käynnissä 1\/1[^]*käynnissä: k/.test(y.ok('ajo', 'tila')), 'sisin ajo vie paikan')
  assert.match(y.ok('hiljaa', 'h', '--', 'sh', '-c', `'${SLEEP}' 0.2; wc -c < '${loki}'; '${SLEEP}' 0.8; wc -c < '${loki}'`), /^(\d+)\n\1$/m)
  assert.match(lue(), /^\+\.+$/); writeFileSync(portti, '')
  await odota(() => lue().split('-').length === 4 && /käynnissä 0\/1, jonossa 0/.test(y.ok('ajo', 'tila')), 'sisimmät valmiit'); assert.match(lue(), /^\+\.+-\+-\+-$/)
})

test('irrotettu sisempi ajo ei jää odottamaan ajoa, joka odottaa sitä', async t => {
  const y = ymparisto(t), merkki = join(y.juuri, 'valmis'), skripti = join(y.juuri, 'keski'); y.ok('ajo', 'raja', '1')
  writeFileSync(skripti, `#!/bin/bash\n('${KOMENTO}' ajo k -- sh -c "touch '${merkki}'; '${SLEEP}' 0.3" >/dev/null 2>&1 &)\nuntil [ -e '${merkki}' ]; do '${SLEEP}' 0.05; done; echo näkyi\n`); chmodSync(skripti, 0o755)
  const r = await enintaan(60e3, y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', skripti).loppu); assert.ok(r, 'jäi jumiin'); assert.equal(r.koodi, 0, r.ulos); assert.match(r.ulos, /näkyi/)
  assert.match(y.aja('hiljaa', 'h', '--', 'sh', '-c', `('${KOMENTO}' ajo x -- true &) 2>&1 | cat`).kaikki, /ajo ei ala hiljaisen hetken sisällä/)
})

test('sisempi ajo ei ala hiljaisen hetken aikana eikä edellisen sisemmän rinnalla, vaikka sen komento on tapettu', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''
  const portti = n => `while [ -d '${y.juuri}' ] && [ ! -e '${y.juuri}/${n}' ]; do '${SLEEP}' 0.05; done`, avaa = n => writeFileSync(join(y.juuri, n), ''), alkoi = `until [ -s '${loki}' ]; do '${SLEEP}' 0.05; done`
  const u = y.taustalle('ajo', 'u', '--', 'sh', '-c', `'${KOMENTO}' hiljaa m -- sh -c "printf '(' >> '${loki}'; '${SLEEP}' 1; printf ')' >> '${loki}'" & ${alkoi}; '${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'"; wait`)
  assert.equal((await u.loppu).koodi, 0); assert.equal(lue(), '()+'); writeFileSync(loki, '')
  const v = y.taustalle('ajo', 'v', '--', 'sh', '-c', `'${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'; ${portti('s')}; printf - >> '${loki}'" & echo $! > '${y.juuri}/pid'; ${alkoi}; '${KOMENTO}' ajo s2 -- sh -c "printf 2 >> '${loki}'"; wait`)
  await odota(() => lue() === '+', 's alkaa'); await nuku(300); process.kill(Number(readFileSync(join(y.juuri, 'pid'), 'utf8')), 'SIGKILL')
  await nuku(600); assert.equal(lue(), '+'); avaa('s')
  assert.equal((await v.loppu).koodi, 0); assert.equal(lue(), '+-2')
  const ulos = join(y.juuri, 'ulos'), w = y.taustalle('ajo', 'w', '--', 'sh', '-c', `'${KOMENTO}' ajo palvelin -- sh -c "touch '${y.juuri}/palvelin'; ${portti('w')}" & ${portti('palvelin')}; '${KOMENTO}' ajo testit -- true > '${ulos}' 2>&1`)
  await odota(() => existsSync(ulos) && /odottaa, että ajo "palvelin" päättyy/.test(readFileSync(ulos, 'utf8')), 'odotuksen syy'); avaa('w'); assert.equal((await w.loppu).koodi, 0)
})

test('sisemmät ajot kulkevat ulomman paikalla yksi kerrallaan ja odottavat muistia', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''
  const sisempi = `'${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'; '${SLEEP}' 0.3; printf - >> '${loki}'"`
  // Taustalle jäävä ohjelma ei pidä paikkaa.
  const r = await enintaan(60e3, y.taustalle('ajo', 'u', '--', 'sh', '-c', `'${KOMENTO}' ajo t -- sh -c "'${SLEEP}' 20 >/dev/null 2>&1 &"; ${sisempi} & ${sisempi} & ${sisempi} & wait`).loppu)
  assert.ok(r, 'jäi jumiin'); assert.equal(r.koodi, 0, r.ulos); assert.equal(lue(), '+-+-+-')
  const kolme = y.taustalle('ajo', 'a', '--', KOMENTO, 'ajo', 'b', '--', KOMENTO, 'ajo', 'c', '--', 'sh', '-c', 'exit 4'); assert.equal((await enintaan(60e3, kolme.loppu))?.koodi, 4)
  y.muisti(1000); const m = y.taustalle('ajo', 'u', '--muisti', '1', '--', 'sh', '-c', sisempi)
  await odota(() => /käynnissä 1\//.test(y.ok('ajo', 'tila')), 'ulompi alkaa'); await nuku(800); assert.equal(lue(), '+-+-+-')
  y.muisti(8000); assert.equal((await m.loppu).koodi, 0); assert.equal(lue(), '+-+-+-+-')
})
