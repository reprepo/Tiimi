// Merge-vuoro, päätösjono, selainlukko, siivous, ohje ja kansio ilman git-repoa. Aja: node --test testit/komento.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, nuku, rivit, odota, ymparisto, levyTaynna, mista } from './ymparisto.mjs'

// --- Merge-vuoro --------------------------------------------------------------------------------

test('merge-vuoro on yhdellä kerrallaan, ja vain haltija vapauttaa sen', t => {
  const y = ymparisto(t); y.git('worktree', 'add', '-q', join(y.juuri, 'tyopuu'), '-b', 'feat/a')
  assert.match(y.ok('vuoro', 'tila'), /Vuoro: vapaa/)
  assert.match(y.ok('vuoro', 'ota', 'Koe: a'), /Vuoro on sinun/)
  assert.match(y.ok('vuoro', 'ota', 'Koe: a'), /Vuoro on sinun/) // sama istunto saa kysyä uudestaan
  const toinen = y.aja('vuoro', 'ota', 'Koe: b', { cwd: join(y.juuri, 'tyopuu') }) // työpuut näkevät saman vuoron
  assert.equal(toinen.koodi, 1); assert.match(toinen.ulos, /Vuoro: Koe: a, otettu .*\(0 min sitten\)/)
  const vaara = y.aja('vuoro', 'vapauta', 'Koe: b')
  assert.equal(vaara.koodi, 1); assert.match(vaara.virhe, /ei ole sinun vaan istunnon "Koe: a"/)
  assert.match(y.ok('vuoro', 'vapauta', 'Koe: a'), /vapautettu/)
  assert.match(y.ok('vuoro', 'vapauta', 'Koe: a'), /jo vapaa/)
  assert.match(y.ok('vuoro', 'ota', 'Koe: b'), /Vuoro on sinun/)
  assert.match(y.ok('vuoro', 'pakota-vapautus'), /Koe: b[^]*pakolla/); assert.match(y.ok('vuoro', 'tila'), /vapaa/)
})

test('merge-vuoro: jonottaja saa vuoron, kun se vapautuu', async t => {
  const y = ymparisto(t); y.ok('vuoro', 'ota', 'a')
  const b = y.taustalle('vuoro', 'ota', 'b', '--odota', '1')
  await nuku(300); assert.equal(b.exitCode, null)
  y.ok('vuoro', 'vapauta', 'a')
  assert.equal((await b.loppu).koodi, 0); assert.match(y.ok('vuoro', 'tila'), /Vuoro: b/)
})

test('täysi levy ei jätä vuoroa eikä selainta lukkoon', t => {
  const y = ymparisto(t)
  for (const [komento, kansio] of [['vuoro', 'vuoro'], ['selain', 'selain']]) {
    assert.notEqual(levyTaynna(y, 0, komento, 'ota', 'a').status, 0); assert.equal(existsSync(join(y.tila, kansio)), false, komento)
    // Vanhan version jäljiltä kirjaus voi olla kesken: aika on tyhjä.
    mkdirSync(join(y.tila, kansio)); writeFileSync(join(y.tila, kansio, 'alku'), '')
    const tila = y.aja(komento, 'tila'); assert.equal(tila.virhe, ''); assert.match(tila.ulos, /kirjaus jäi kesken/)
    const r = y.aja(komento, 'ota', 'b'); assert.equal(r.koodi, 0); assert.doesNotMatch(r.virhe, /01\.01\./) // tuntematon aika ei ole vuoden 1970 alku
    assert.match(y.ok(komento, 'tila'), /: b, otettu/)
  }
})

test('merge-vuoro: vanhentunut vuoro siirtyy seuraavalle, tuoreempi ei', t => {
  const y = ymparisto(t); y.ok('vuoro', 'ota', 'a')
  const otettu = min => writeFileSync(join(y.tila, 'vuoro/alku'), `${Math.floor(Date.now() / 1000) - min * 60}\n`)
  otettu(170); assert.equal(y.aja('vuoro', 'ota', 'b').koodi, 1)
  otettu(181); const r = y.aja('vuoro', 'ota', 'b')
  assert.equal(r.koodi, 0); assert.match(r.virhe, /Vanhentunut vuoro vapautettu \(oli: a/); assert.match(y.ok('vuoro', 'tila'), /Vuoro: b/)
})

// --- Päätösjono ---------------------------------------------------------------------------------

test('päätösjono: lisäys, lista ja poisto', t => {
  const y = ymparisto(t)
  assert.match(y.ok('paatos', 'lista'), /tyhjä/)
  y.ok('paatos', 'lisaa', 'Koe: a', 'Kysymys\nkahdella\trivillä?', 'Kyllä (suositus)', 'Ei')
  y.ok('paatos', 'lisaa', 'Koe: b', 'Toinen?'); assert.match(y.ok('paatos', 'lisaa', 'Koe: c', 'Kolmas?'), /jonossa 3/)
  assert.match(y.ok('paatos', 'lista'), /^1\. \[Koe: a, .*\] Kysymys kahdella rivillä\?\n {5}- Kyllä \(suositus\)\n {5}- Ei\n2\. \[Koe: b, .*\] Toinen\?\n3\./)
  assert.match(y.ok('tila'), /Päätösjonossa 3 kysymystä/)
  assert.match(y.ok('paatos', 'poista', '1', '3'), /Jonossa 1/); assert.match(y.ok('paatos', 'lista'), /^1\. \[Koe: b, [^\n]*\n$/)
  y.ok('paatos', 'tyhjenna'); assert.match(y.ok('paatos', 'lista'), /tyhjä/)
})

test('päätösjono: virheellinen numero ei poista mitään', t => {
  const y = ymparisto(t); y.ok('paatos', 'lisaa', 'a', 'Yksi?')
  for (const n of ['x', '0', '2', '-1']) {
    const r = y.aja('paatos', 'poista', n)
    assert.equal(r.koodi, 1, `${n}: ${r.kaikki}`); assert.match(r.virhe, /^tiimi: /); assert.match(y.ok('paatos', 'lista'), /Yksi\?/)
  }
})

test('päätösjono: yhtaikaiset lisäykset ja poistot eivät hukkaa kysymyksiä', async t => {
  const y = ymparisto(t); for (let i = 0; i < 24; i++) y.ok('paatos', 'lisaa', 'a', 'Vanha?')
  const ajot = Array.from({ length: 48 }, (_, i) => i % 2 ? y.taustalle('paatos', 'poista', '1') : y.taustalle('paatos', 'lisaa', 'a', `K${i}?`))
  for (const a of ajot) { const r = await a.loppu; assert.equal(r.koodi, 0, r.ulos) }
  assert.equal(rivit(y.lue('paatokset.tsv')).length, 24)
})

// --- Selainlukko --------------------------------------------------------------------------------

test('selain on yhdellä kerrallaan ja vaatii muistia', async t => {
  const y = ymparisto(t)
  y.muisti(4000); assert.equal(y.aja('selain', 'ota', 'a', '--webgl').koodi, 1); assert.match(y.ok('selain', 'tila'), /vapaa/)
  assert.match(y.ok('selain', 'ota', 'a'), /Selain on sinun/); y.ok('selain', 'ota', 'a')
  const toinen = y.aja('selain', 'ota', 'b'); assert.equal(toinen.koodi, 1); assert.match(toinen.ulos, /Selain: a, otettu/)
  assert.equal(y.aja('selain', 'vapauta', 'b').koodi, 1)
  const b = y.taustalle('selain', 'ota', 'b', '--odota', '1'); await nuku(200); assert.equal(b.exitCode, null)
  y.ok('selain', 'vapauta', 'a'); assert.equal((await b.loppu).koodi, 0); assert.match(y.ok('selain', 'tila'), /Selain: b/)
  writeFileSync(join(y.tila, 'selain/alku'), `${Math.floor(Date.now() / 1000) - 3601}\n`) // yli tunnin vanha lukko vapautuu
  y.ok('selain', 'ota', 'c'); y.ok('selain', 'vapauta', 'c'); assert.match(y.ok('selain', 'odota', '0'), /vapaa/)
})

test('hiljaisen hetken aikana selaimen saa vain sen pitäjä', t => {
  const y = ymparisto(t)
  const r = y.aja('hiljaa', 'm', '--', 'bash', '-c', `'${KOMENTO}' selain ota toinen >/dev/null; echo $?; '${KOMENTO}' selain ota m >/dev/null; echo $?`)
  assert.equal(r.ulos, '1\n0\n')
})

test('kaatunut hiljaisen hetken pyytäjä ei estä selainta', t => {
  const y = ymparisto(t); mkdirSync(join(y.tila, 'hiljaa'), { recursive: true })
  const kuollut = spawnSync('true').pid
  writeFileSync(join(y.tila, 'hiljaa/pid'), `${process.pid}\n`); writeFileSync(join(y.tila, 'hiljaa/kuka'), 'mittaaja\n')
  const r = y.aja('selain', 'ota', 'a'); assert.equal(r.koodi, 1); assert.match(r.ulos, /Hiljainen hetki: mittaaja/)
  writeFileSync(join(y.tila, 'hiljaa/pid'), `${kuollut}\n`); y.ok('selain', 'ota', 'a')
})

// --- Siivous ------------------------------------------------------------------------------------

test('siivoa poistaa vain mergetyt, puhtaat ja vanhat työpuut', t => {
  const y = ymparisto(t, { origin: true })
  const polku = n => join(y.juuri, `Koe-${n}`)
  const tyopuu = n => y.git('worktree', 'add', '-q', polku(n), '-b', `feat/${n}`, 'origin/main')
  const vanhenna = (n, tuntia) => {
    const aika = new Date(Date.now() - tuntia * 3600e3)
    for (const f of execFileSync('find', [join(y.repo, '.git/worktrees', `Koe-${n}`), '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) utimesSync(f, aika, aika)
  }
  for (const n of ['valmis', 'mergeamaton', 'likainen', 'tuore', 'keski']) tyopuu(n)
  y.git('-C', polku('mergeamaton'), 'commit', '-q', '--allow-empty', '-m', 'kesken'); writeFileSync(join(polku('likainen'), 'uusi.txt'), 'x')
  for (const n of ['valmis', 'mergeamaton', 'likainen']) vanhenna(n, 8)
  vanhenna('keski', 3)
  const nykyiset = () => rivit(y.git('for-each-ref', '--format=%(refname:short)', 'refs/heads/feat'))
  const lista = y.ok('siivoa'); assert.match(lista, /Siivottava: .*Koe-valmis {2}feat\/valmis {2}koskematon 8 h\nPoista nämä 1:/); assert.equal(rivit(lista).length, 2)
  assert.equal(nykyiset().length, 5)
  assert.match(y.ok('siivoa', '--poista'), /^Poistettu: .*Koe-valmis \(feat\/valmis\)\n$/)
  assert.equal(existsSync(polku('valmis')), false); assert.deepEqual(nykyiset(), ['feat/keski', 'feat/likainen', 'feat/mergeamaton', 'feat/tuore'])
  assert.match(y.ok('siivoa', '--poista', '--ika', '2'), /Koe-keski/); assert.match(y.ok('siivoa'), /Ei siivottavaa/)
})

test('siivoa kertoo, jos työpuu irtosi gitistä mutta kansio jäi', { skip: process.getuid() === 0 }, t => {
  const y = ymparisto(t, { origin: true }), polku = join(y.juuri, 'Koe-a'), esto = join(polku, 'ohitettu')
  y.git('worktree', 'add', '-q', polku, '-b', 'feat/a', 'origin/main'); writeFileSync(join(y.repo, '.git/info/exclude'), 'ohitettu\n')
  mkdirSync(esto); writeFileSync(join(esto, 'x'), ''); chmodSync(esto, 0o555); t.after(() => { if (existsSync(esto)) chmodSync(esto, 0o755) })
  try { assert.match(y.ok('siivoa', '--poista', '--ika', '0'), /Poistettu gitistä, mutta kansio jäi\. Poista se itse: .*Koe-a \(feat\/a\)/) } finally { chmodSync(esto, 0o755) }
  assert.equal(y.git('for-each-ref', 'refs/heads/feat'), '')
})

test('siivoa listaa ennen poistoa gitin ohittamat tiedostot, isot kansiot yhtenä rivinä', t => {
  const y = ymparisto(t, { origin: true }), polku = n => join(y.juuri, `Koe-${n}`)
  writeFileSync(join(y.repo, '.git/info/exclude'), 'node_modules/\n*.env\n*.o\n')
  for (const n of ['a', 'puhdas']) y.git('worktree', 'add', '-q', polku(n), '-b', `feat/${n}`, 'origin/main')
  mkdirSync(join(polku('a'), 'node_modules/paketti'), { recursive: true })
  for (const f of ['node_modules/paketti/x.js', 'node_modules/y.js', 'oma ä.env']) writeFileSync(join(polku('a'), f), 'x')
  const lista = y.ok('siivoa', '--ika', '0')
  assert.match(lista, /Koe-a {2}feat\/a .*\n {2}Poistuu samalla, ei ole gitissä:\n {4}oma ä\.env\n {4}node_modules\/\nSiivottava: .*Koe-puhdas .*\nPoista nämä 2:/)
  assert.ok(existsSync(join(polku('a'), 'oma ä.env')))
  for (let i = 0; i < 30; i++) writeFileSync(join(polku('a'), `${i}.o`), '')
  const pitka = y.ok('siivoa', '--ika', '0'); assert.equal(rivit(pitka).filter(r => r.startsWith('    ')).length, 22); assert.match(pitka, /\n {4}ja 11 muuta/)
  // Kansio, jota ei ole itseään ohitettu, ei saa peittää sen ainoita tiedostoja.
  mkdirSync(join(polku('puhdas'), 'asetukset/syva'), { recursive: true }); for (const f of ['tuotanto.env', 'avain.o']) writeFileSync(join(polku('puhdas'), 'asetukset/syva', f), 'x')
  assert.match(y.ok('siivoa', '--ika', '0'), /Koe-puhdas .*\n {2}Poistuu samalla, ei ole gitissä:\n {4}asetukset\/syva\/tuotanto\.env\n {4}asetukset\/syva\/avain\.o\n/)
  assert.match(y.ok('siivoa', '--poista', '--ika', '0'), /^Poistettu: .*Koe-a \(feat\/a\)\nPoistettu: .*Koe-puhdas \(feat\/puhdas\)\n$/)
  assert.ok(!existsSync(polku('a')))
})

test('siivoa näyttää .env-tiedostot aina ensimmäisinä, myös ohitetun kansion sisältä', t => {
  const y = ymparisto(t, { origin: true }), polku = join(y.juuri, 'Koe-a')
  writeFileSync(join(y.repo, '.git/info/exclude'), 'node_modules/\n.env*\n!.env.malli\nkansio*/\n')
  y.git('worktree', 'add', '-q', polku, '-b', 'feat/a', 'origin/main')
  const tee = f => { mkdirSync(join(polku, f, '..'), { recursive: true }); writeFileSync(join(polku, f), 'x') }
  for (let i = 10; i < 37; i++) tee(`kansio${i}/x`)
  for (const f of ['.env', 'asetukset/.env', 'kansio35/tuotanto.env', 'kansio36/syvä polku/.env.local', 'node_modules/p/.env', 'zz/.env\nrivi']) tee(f)
  const lista = rivit(y.ok('siivoa', '--ika', '0')).filter(r => r.startsWith('    ')).map(r => r.slice(4))
  assert.deepEqual(lista.slice(0, 6), ['.env', 'asetukset/.env', 'kansio35/tuotanto.env', 'kansio36/syvä polku/.env.local', 'zz/.env?rivi', 'kansio10/'])
  assert.equal(lista.length, 5 + 20 + 1); assert.match(lista.at(-1), /^ja 8 muuta/)
  writeFileSync(join(polku, '.env.malli'), 'x'); assert.match(y.ok('siivoa', '--ika', '0'), /Ei siivottavaa/) // ei ohitettu: työ on kesken
})

test('siivoa: tiedostonimi, joka ei ole UTF-8:aa, ei katkaise ohitettujen listaa', t => {
  const y = ymparisto(t, { origin: true }), polku = join(y.juuri, 'Koe-a'); writeFileSync(join(y.repo, '.git/info/exclude'), '*.o\n')
  y.git('worktree', 'add', '-q', polku, '-b', 'feat/a', 'origin/main'); for (const f of ['a.o', 'ty\xf6.o', 'z.o']) writeFileSync(Buffer.from(join(polku, f), 'latin1'), '')
  const r = y.aja('siivoa', '--ika', '0', { env: { LC_ALL: 'C.UTF-8' } }); assert.equal(r.virhe, ''); assert.match(r.ulos, /\n {4}a\.o\n {4}ty.+\.o\n {4}z\.o\n/)
})

test('siivoa: pelkkä tarkistus ei tee työpuusta tuoretta', t => {
  const y = ymparisto(t, { origin: true }), polku = join(y.juuri, 'Koe-a')
  y.git('worktree', 'add', '-q', polku, '-b', 'feat/a', 'origin/main')
  const vanha = new Date(Date.now() - 8 * 3600e3)
  for (const f of execFileSync('find', [join(y.repo, '.git/worktrees/Koe-a'), '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) utimesSync(f, vanha, vanha)
  utimesSync(join(polku, 'a.txt'), vanha, vanha) // sisältö on sama, mutta git status päivittäisi indeksin
  assert.match(y.ok('siivoa'), /Koe-a/); assert.match(y.ok('siivoa'), /Koe-a/)
})

test('siivoa ei poista työpuuta, jossa on työ kesken', async t => {
  const y = ymparisto(t, { origin: true }), polku = n => join(y.juuri, `Koe-${n}`)
  const nimet = ['piilossa', 'rebase', 'lukittu', 'ohjelma', 'oma']
  for (const n of nimet) y.git('worktree', 'add', '-q', polku(n), '-b', `feat/${n}`, 'origin/main')
  // Käyttäjän asetus piilottaa seuraamattomat tiedostot myös git worktree removelta.
  y.git('config', 'status.showUntrackedFiles', 'no'); writeFileSync(join(polku('piilossa'), 'uusi.txt'), 'x')
  y.git('-C', polku('rebase'), 'commit', '-q', '--allow-empty', '-m', 'kesken')
  assert.throws(() => execFileSync('git', ['-C', polku('rebase'), 'rebase', '-q', '--force-rebase', '--exec', 'false', 'HEAD~1'], { env: y.env, stdio: 'ignore' }))
  y.git('-C', polku('rebase'), 'reset', '-q', '--hard', 'origin/main')
  y.git('worktree', 'lock', polku('lukittu'))
  const ohjelma = spawn(SLEEP, ['60'], { cwd: polku('ohjelma'), stdio: 'ignore' }); t.after(() => ohjelma.kill())
  const vanha = new Date(Date.now() - 8 * 3600e3)
  for (const f of execFileSync('find', [join(y.repo, '.git/worktrees'), '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) utimesSync(f, vanha, vanha)
  const ulos = y.ok('siivoa', '--poista', { cwd: polku('oma') })
  for (const n of nimet) assert.equal(existsSync(polku(n)), true, `${n}: ${ulos}`)
  assert.match(ulos, /Koe-lukittu on lukittu/); assert.match(ulos, /Koe-ohjelma on jonkin ohjelman työkansio/); assert.match(ulos, /Koe-oma on jonkin/)
  assert.match(ulos, /Ei siivottavaa/)
  assert.match(y.ok('siivoa', '--poista'), /Poistettu: .*Koe-oma/) // pääkopiosta ajettuna se on vapaa
})

test('siivoa ei poista päähaaraa eikä työpuuta, jonka sisällä on toinen', t => {
  const y = ymparisto(t), ulko = join(y.juuri, 'Koe-ulko'), sisa = join(ulko, '.claude/worktrees/sisa'), paa = join(y.juuri, 'Koe-paa')
  writeFileSync(join(y.repo, '.gitignore'), '.claude/worktrees/\n'); y.git('add', '.'); y.git('commit', '-qm', 'b'); y.git('checkout', '-q', '-b', 'dev')
  y.git('worktree', 'add', '-q', paa, 'main'); y.git('worktree', 'add', '-q', ulko, '-b', 'feat/ulko', 'main'); y.git('-C', ulko, 'worktree', 'add', '-q', sisa, '-b', 'feat/sisa')
  writeFileSync(join(sisa, 'uusi.txt'), 'x')
  const vanha = new Date(Date.now() - 8 * 3600e3)
  for (const f of execFileSync('find', [join(y.repo, '.git/worktrees'), '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) utimesSync(f, vanha, vanha)
  assert.match(y.ok('siivoa', '--poista'), /Koe-ulko sisältää toisen työpuun/)
  assert.equal(existsSync(join(sisa, 'uusi.txt')), true); assert.equal(existsSync(paa), true); y.git('rev-parse', '--verify', 'refs/heads/main')
})

// --- Kansio, jossa ei ole git-repoa ---------------------------------------------------------------

test('ilman git-repoa komento neuvoo eteenpäin eikä luo mitään, ja repoa tarvitsemattomat komennot toimivat', t => {
  const y = ymparisto(t), cwd = join(y.juuri, 'ei repoa'); mkdirSync(cwd)
  for (const a of [['tila'], ['--kuiva'], ['--ei-liity'], ['jatka'], ['siivoa'], ['polku']]) {
    const r = y.aja(...a, { cwd }); assert.equal(r.koodi, 1, a[0]); assert.equal(r.ulos, '')
    assert.match(r.virhe, /^tiimi: tämä hakemisto ei ole git-repo: .*\/ei repoa\nSiirry projektisi kansioon\..* \/tiimi-alusta: /)
  }
  assert.equal(y.ok('muisti', { cwd }), 'Käytettävissä 8000 Mt.\n'); assert.equal(y.aja('muisti', '9000', { cwd }).koodi, 1)
  assert.match(y.ok('--versio', { cwd }), /^tiimi /); assert.match(y.ok('--apua', { cwd }), /tiimi muisti/)
  const sid = 'aaaa-1'; mkdirSync(join(y.koti, '.claude/projects/p'), { recursive: true })
  writeFileSync(join(y.koti, `.claude/projects/p/${sid}.jsonl`), `${JSON.stringify({ type: 'assistant', uuid: 'u', timestamp: '2026-01-01T10:00:00Z', message: { id: 'm', content: [{ type: 'text', text: 'Raportti' }] } })}\n`)
  assert.match(y.ok('lue', sid, { cwd }), /Raportti/)
  assert.deepEqual(readdirSync(cwd), [])
})

test('tiimi repo luo hyväksytyn listan mukaisen repon, ja tiimi käynnistyy siinä heti', t => {
  const y = ymparisto(t), cwd = join(y.juuri, 'uusi projekti'); mkdirSync(cwd); writeFileSync(join(cwd, 'a.txt'), 'a\n'); writeFileSync(join(cwd, '.env'), 'S=1\n')
  assert.match(y.aja('tila', { cwd }).virhe, /tiimi-alusta/)
  const lista = y.ok('repo', 'tarkista', { cwd }); assert.match(lista, / {2}a\.txt\n[^]* {2}\.env {2}\(nimi viittaa salaisuuteen\)/); assert.deepEqual(readdirSync(cwd).sort(), ['.env', 'a.txt'])
  assert.equal(y.aja('repo', 'luo', '0'.repeat(12), { cwd }).koodi, 1); assert.deepEqual(readdirSync(cwd).sort(), ['.env', 'a.txt'])
  assert.match(y.ok('repo', 'luo', /^Tunnus: (.*)$/m.exec(lista)[1], { cwd }), /^Repo on luotu/)
  assert.match(y.ok('tila', { cwd }), /Tiimi ei ole käynnissä/); assert.match(y.ok('--kuiva', { cwd }), /katselmus/)
  assert.equal(y.aja('siivoa', { cwd }).virhe, '') // ei etärepoa, joten haun epäonnistumisesta ei huomauteta
  assert.match(y.aja('repo', { cwd }).virhe, /^tiimi: käyttö: tiimi repo tarkista/)
})

test('puuttuva git ja repo, jota git ei suostu avaamaan, kerrotaan omina virheinään', t => {
  const y = ymparisto(t), polku = join(y.juuri, 'vain-bash'); mkdirSync(polku); symlinkSync(mista('bash'), join(polku, 'bash'))
  const r = y.aja('tila', { env: { PATH: polku } }); assert.equal(r.koodi, 1); assert.match(r.virhe, /^tiimi: git puuttuu\. Asenna se/)
  const v = y.aja('tila', { env: { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' } }); assert.equal(v.koodi, 1)
  assert.match(v.virhe, /^tiimi: git ei avaa tätä repoa: .*dubious ownership[^]*safe\.directory/); assert.doesNotMatch(v.virhe, /ei ole git-repo/)
})

test('työpuu, jonka pääkopio on siirretty, ei ole kansio ilman repoa: virhe kertoo gitin syyn', t => {
  const y = ymparisto(t), cwd = join(y.juuri, 'tyopuu'); y.git('worktree', 'add', '-q', cwd, '-b', 'feat/x'); renameSync(y.repo, join(y.juuri, 'siirretty'))
  const r = y.aja('tila', { cwd }); assert.equal(r.koodi, 1); // git 2.56 kertoo työpuun oman .git-tiedoston, vanhempi git puuttuvan pääkopion
  assert.match(r.virhe, /^tiimi: git ei avaa tätä repoa: fatal: (not a git repository: .*\/Koe repo\.v1\/\.git\/worktrees\/tyopuu|gitfile does not point to a valid repository: .*\/tyopuu\/\.git)\n$/); assert.doesNotMatch(r.virhe, /tiimi-alusta/)
})

test('tiimi ei käynnisty repossa, jossa ei ole yhtään committia: agentit eivät voisi luoda työpuita', t => {
  const y = ymparisto(t), cwd = join(y.juuri, 'tyhja'); execFileSync('git', ['init', '-q', '-b', 'main', cwd])
  for (const a of ['--ei-liity', '--kuiva']) { const r = y.aja(a, { cwd }); assert.equal(r.koodi, 1); assert.match(r.virhe, /ei ole vielä yhtään committia[^]*\/tyhja\n.*\/tiimi-alusta/) }
  assert.equal(y.kutsut().length, 0); assert.equal(y.aja('tila', { cwd }).koodi, 0)
})

test('ohje mahtuu 80 merkin terminaaliin', () => {
  const ohje = execFileSync(new URL('../bin/tiimi', import.meta.url).pathname, ['--apua'], { encoding: 'utf8' })
  assert.deepEqual(ohje.split('\n').filter(r => [...r].length > 80), [])
})
