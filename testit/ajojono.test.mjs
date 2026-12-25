// Ajojono, muistiraja ja hiljainen hetki. Aja: node --test testit/ajojono.test.mjs
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, nuku, tauolla, rivit, odota, ymparisto } from './ymparisto.mjs'

test('ajo palauttaa komennon tulosteen ja paluuarvon ja siivoaa jälkensä', t => {
  const y = ymparisto(t)
  const r = y.aja('ajo', 'a', '--', 'bash', '-c', 'echo "$1"; nice; exit 7', '-', 'kaksi sanaa')
  assert.deepEqual([r.koodi, r.ulos], [7, 'kaksi sanaa\n19\n']); assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/2, jonossa 0/)
  for (const vika of [['ajo', 'a'], ['ajo', 'a', '--tarkeys', 'x', '--', 'true'], ['ajo', 'raja', '0']]) assert.equal(y.aja(...vika).koodi, 1)
})

test('ajojono: raja pitää, ja pienempi tärkeysluku pääsee ensin', async t => {
  const y = ymparisto(t); y.ok('ajo', 'raja', '1')
  const portti = join(y.juuri, 'portti'), jarjestys = join(y.juuri, 'jarjestys')
  const ajo = (nimi, tarkeys) => y.taustalle('ajo', nimi, '--tarkeys', tarkeys, '--', 'bash', '-c', `echo ${nimi} >> '${jarjestys}'; until [ -e '${portti}' ]; do '${SLEEP}' 0.05; done`)
  const jonossa = n => odota(() => y.ok('ajo', 'tila').includes(`jonossa ${n}.`), `jonossa ${n}`)
  const kaikki = [ajo('eka', '9')]; await odota(() => existsSync(jarjestys), 'ensimmäinen ajo')
  kaikki.push(ajo('viides', '5')); await jonossa(1); kaikki.push(ajo('kiire', '1')); await jonossa(2)
  const tila = y.ok('ajo', 'tila')
  assert.match(tila, /käynnissä 1\/1, jonossa 2\.\n {2}käynnissä: eka, 0 min, bash[^]*jonossa: kiire, tärkeys 1[^]*jonossa: viides, tärkeys 5/)
  writeFileSync(portti, '')
  for (const a of kaikki) assert.equal((await a.loppu).koodi, 0)
  assert.deepEqual(rivit(readFileSync(jarjestys, 'utf8')), ['eka', 'kiire', 'viides'])
})

test('ajo odottaa muistia', async t => {
  const y = ymparisto(t); y.muisti(1000)
  const a = y.taustalle('ajo', 'a', '--muisti', '2000', '--', 'echo', 'valmis')
  await odota(() => y.ok('ajo', 'tila').includes('jonossa 1.'), 'jonoon'); await nuku(300); assert.equal(a.exitCode, null)
  y.muisti(3000); assert.deepEqual((({ koodi, ulos }) => [koodi, ulos])(await a.loppu), [0, 'valmis\n'])
})

test('tuntematon muisti ei ole riittävä', t => {
  const y = ymparisto(t); y.muisti('')
  for (const a of [['muisti'], ['muisti', '1'], ['ajo', 'a', '--muisti', '1', '--', 'echo', 'ajettiin'], ['selain', 'ota', 'a', '--muisti', '1', '--odota', '9']]) {
    const r = y.aja(...a); assert.equal(r.koodi, 1, a.join(' ')); assert.equal(r.ulos, ''); assert.equal(r.virhe, 'tiimi: vapaan muistin määrää ei saatu selville (free -m)\n')
  }
  assert.match(y.ok('tila'), /Selain: vapaa[^]*käynnissä 0\/2, jonossa 0[^]*Päätösjono on tyhjä/) // muu tila näkyy silti
  y.muisti(1000); assert.match(y.aja('muisti', '9'.repeat(20)).virhe, /raja megatavuina/)
  assert.match(y.ok('muisti', '1000'), /Muisti riittää: käytettävissä 1000 Mt/); assert.equal(y.aja('muisti', '1001').koodi, 1)
})

test('keskeytetty ajo lopettaa komentonsa lapsineen ja vapauttaa paikan', async t => {
  const y = ymparisto(t), pidit = join(y.juuri, 'pidit')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `'${SLEEP}' 60 & echo $$ $! > '${pidit}.uusi'; mv '${pidit}.uusi' '${pidit}'; wait`)
  await odota(() => existsSync(pidit), 'ajo käynnistyy')
  a.kill('SIGTERM'); assert.equal((await a.loppu).koodi, 143)
  for (const pid of readFileSync(pidit, 'utf8').trim().split(' ')) await odota(() => !existsSync(`/proc/${pid}`), `prosessi ${pid} päättyy`)
  assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/2, jonossa 0/)
})

test('kesken kirjanpidon keskeytetty ajo ei jätä lukkoa muiden tielle', async t => {
  const y = ymparisto(t); writeFileSync(join(y.juuri, 'hidas'), '') // muistin tarkistus tehdään lukon sisällä
  const a = y.taustalle('ajo', 'a', '--', 'true')
  await odota(() => existsSync(join(y.juuri, 'hidas.alkoi')), 'muistin tarkistus'); a.kill('SIGTERM')
  assert.equal((await a.loppu).koodi, 143); assert.equal(existsSync(join(y.tila, 'ajot/lukko')), false)
})

test('hiljaa pysäyttää jonon ajot komennon ajaksi', async t => {
  const y = ymparisto(t), pidi = join(y.juuri, 'pidi'), portti = join(y.juuri, 'portti')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `echo $$ > '${pidi}.uusi'; mv '${pidi}.uusi' '${pidi}'; until [ -e '${portti}' ]; do '${SLEEP}' 0.05; done; exit 3`)
  await odota(() => existsSync(pidi), 'ajo käynnistyy')
  const tila = pid => readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0], pid = readFileSync(pidi, 'utf8').trim()
  const r = y.aja('hiljaa', 'mittaaja', '--', 'bash', '-c', `${tauolla(pid)}; '${KOMENTO}' ajo tila; exit 5`)
  assert.equal(r.koodi, 5); assert.match(r.ulos, /^T\n[^]*Hiljainen hetki: mittaaja/)
  await odota(() => tila(pid) !== 'T', 'ajo jatkuu'); writeFileSync(portti, '')
  assert.equal((await a.loppu).koodi, 3); assert.doesNotMatch(y.ok('ajo', 'tila'), /Hiljainen/)
})

test('tauko ja keskeytys tavoittavat myös lapsen, jolla on oma prosessiryhmä', async t => {
  const y = ymparisto(t), pidi = join(y.juuri, 'pidi')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `timeout 60 bash -c 'echo $$ > "${pidi}.uusi"; mv "${pidi}.uusi" "${pidi}"; while :; do "${SLEEP}" 0.05; done'; true`)
  await odota(() => existsSync(pidi), 'ajo käynnistyy'); const pid = readFileSync(pidi, 'utf8').trim()
  assert.match(y.ok('hiljaa', 'm', '--', 'sh', '-c', tauolla(pid)), /^T/)
  a.kill('SIGTERM'); assert.equal((await a.loppu).koodi, 143); await odota(() => !existsSync(`/proc/${pid}`), 'lapsi päättyy')
})

test('tauko ja keskeytys tavoittavat irrottautuneen lapsen', async t => {
  const y = ymparisto(t), pidi = join(y.juuri, 'pidi')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `setsid bash -c 'echo $$ > "${pidi}.uusi"; mv "${pidi}.uusi" "${pidi}"; exec "${SLEEP}" 30' & wait`)
  await odota(() => existsSync(pidi), 'ajo käynnistyy'); const pid = readFileSync(pidi, 'utf8').trim(); t.after(() => { try { process.kill(+pid) } catch {} })
  assert.match(y.ok('hiljaa', 'm', '--', 'sh', '-c', tauolla(pid)), /^T/)
  a.kill('SIGTERM'); assert.equal((await a.loppu).koodi, 143); await odota(() => !existsSync(`/proc/${pid}`), 'lapsi päättyy')
  const r = y.aja('ajo', '', '--', 'true'); assert.equal(r.koodi, 1); assert.match(r.virhe, /istunnon nimen/)
})

test('ajon lapset eivät jää tauolle, jos ajon oma prosessi kuolee tauon aikana', async t => {
  const y = ymparisto(t), pidit = join(y.juuri, 'pidit')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `'${SLEEP}' 30 >/dev/null 2>&1 & echo $$ $! > '${pidit}.uusi'; mv '${pidit}.uusi' '${pidit}'; wait`)
  await odota(() => existsSync(pidit), 'ajo käynnistyy'); const [paa, lapsi] = readFileSync(pidit, 'utf8').trim().split(' ').map(Number)
  t.after(() => { try { process.kill(lapsi, 'SIGKILL') } catch {} })
  const tila = () => readFileSync(`/proc/${lapsi}/stat`, 'utf8').split(') ')[1][0]
  y.ok('hiljaa', 'm', '--', 'bash', '-c', `${tauolla(lapsi)}; kill -9 ${paa}`); await a.loppu
  await odota(() => tila() === 'S', 'lapsi jatkuu')
})

test('ajojono: mahdoton muistivaatimus hylätään, ja odotuksen syy näkyy', async t => {
  const y = ymparisto(t); y.muisti(1000)
  const r = y.aja('ajo', 'iso', '--muisti', '999999999', '--', 'true'); assert.equal(r.koodi, 1); assert.match(r.virhe, /koneessa on yhteensä/)
  const a = y.taustalle('ajo', 'a', '--muisti', '2000', '--', 'true')
  await odota(() => /jonossa: a, tärkeys 5, odottaa muistia \(2000 Mt\), true/.test(y.ok('ajo', 'tila')), 'odotuksen syy')
  y.muisti(3000); assert.equal((await a.loppu).koodi, 0)
})

test('ajojen rajaa ei voi muuttaa kirjoitussuojatussa repossa, ja syy kerrotaan', { skip: process.getuid() === 0 }, t => {
  const y = ymparisto(t); y.ok('polku'); mkdirSync(y.tila, { recursive: true }); chmodSync(y.tila, 0o555)
  try { const r = y.aja('ajo', 'raja', '3'); assert.deepEqual([r.koodi, r.ulos, r.virhe], [1, '', `tiimi: tiimin tietoihin ei voi kirjoittaa: ${y.tila}\n`]) } finally { chmodSync(y.tila, 0o755) }
  y.ok('ajo', 'raja', '3'); assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/3/)
})

test('koneen uudelleenkäynnistys tyhjentää ajojen kirjanpidon', t => {
  const y = ymparisto(t); y.ok('ajo', 'tila')
  const merkinta = join(y.tila, 'ajot/kaynnissa', String(process.pid)) // sama numero on nyt toisella elävällä ohjelmalla
  writeFileSync(merkinta, 'vanha\t1000\tx\n'); assert.match(y.ok('ajo', 'tila'), /käynnissä 1/)
  writeFileSync(join(y.tila, 'ajot/kone'), 'edellinen\n'); assert.match(y.ok('ajo', 'tila'), /käynnissä 0/); assert.equal(existsSync(merkinta), false)
})
