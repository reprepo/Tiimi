// Komennon bin/tiimi testit. Aja: node --test testit/komento.test.mjs
// Jokainen testi saa oman kotihakemiston, repon ja tmux-palvelimen väliaikaiseen kansioon. Oikeaan tiimiin, kotihakemistoon ja
// verkkoon ei kosketa: tmux kulkee aina kääreen kautta testin omaan pistokkeeseen, ja claude on jäljitelmä.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const KOMENTO = process.env.TIIMI_TESTATTAVA ?? new URL('../bin/tiimi', import.meta.url).pathname
const OSAT = new URL('../yhteinen', import.meta.url).pathname
const mista = ohjelma => execFileSync('bash', ['-c', 'command -v "$1"', '-', ohjelma], { encoding: 'utf8' }).trim()
const TMUX = mista('tmux'), SLEEP = mista('sleep')
// Tiedosto, jota taustaprosessi voi lukea samaan aikaan: writeFileSync tyhjentäisi sen ensin.
const vaihda = (polku, sisalto) => { writeFileSync(`${polku}.uusi`, sisalto); renameSync(`${polku}.uusi`, polku) }
const nuku = ms => new Promise(r => setTimeout(r, ms))
const rivit = teksti => teksti.split('\n').filter(Boolean)

async function odota(ehto, mita, ms = 15e3) {
  for (const loppu = Date.now() + ms; Date.now() < loppu; await nuku(40)) if (ehto()) return
  assert.fail(`ei tapahtunut ajoissa: ${mita}`)
}

// Claude-jäljitelmä: kirjaa valintansa, luo keskustelun ja istunnon tilan kuten Claude Code ja päättyy, kun sille kirjoittaa "sulje".
const CLAUDE = `#!/bin/bash
{ printf '%s\\x1f' "$@"; echo; } >> "$HOME/claude.loki"
while [ $# -gt 0 ]; do case "$1" in --session-id|--resume) sid="$2" ;; -n) nimi="$2" ;; esac; shift; done
mkdir -p "$HOME/.claude/projects/p" "$HOME/.claude/sessions"
# Uusi keskustelu viittaa istuntoon, josta Claude käynnistettiin: tiimissä se on johtaja.
[ -e "$HOME/.claude/projects/p/$sid.jsonl" ] || printf '{"type":"derived-from","v":1,"sessionId":"%s","sessions":[{"type":"session","id":"johtajan-sid","via":"subprocess","started":"%s"}]}\n' "$sid" "$sid" > "$HOME/.claude/projects/p/$sid.jsonl"
[ -e "$HOME/ei-vastaa" ] || echo '{"type":"assistant"}' >> "$HOME/.claude/projects/p/$sid.jsonl"
tila="$HOME/.claude/sessions/$$.json"; trap 'rm -f "$tila"' EXIT
kirjaa() { printf '{"pid":%s,"procStart":"%s","sessionId":"%s","name":"%s","status":"idle","startedAt":1,"statusUpdatedAt":1}' "$$" "$(cut -d' ' -f22 /proc/$$/stat)" "$sid" "$nimi" > "$tila.uusi"; mv "$tila.uusi" "$tila"; }
kirjaa
while printf '> '; read -r rivi; do
  printf '%s: %s\\n' "$nimi" "$rivi" >> "$HOME/saadut"
  case "$rivi" in sulje) break ;; "/clear "*) # vaihtaa tunnisteen ja luo heti tiedoston, joka viittaa edelliseen keskusteluun
    printf '{"type":"derived-from","v":1,"sessionId":"%s","sessions":[{"type":"session","id":"%s","via":"clear"}]}\n' "\${rivi#* }" "$sid" > "$HOME/.claude/projects/p/\${rivi#* }.jsonl"
    sid="\${rivi#* }"; kirjaa ;; esac
done
`

function ymparisto(t, { origin = false } = {}) {
  const juuri = realpathSync(mkdtempSync(join(tmpdir(), 'tiimi-komento-')))
  const koti = join(juuri, 'koti'), repo = join(juuri, 'Koe repo.v1'), kaareet = join(juuri, 'bin'), pistoke = join(juuri, 'tmux.sock')
  for (const d of [koti, repo, kaareet]) mkdirSync(d)
  const kaare = (nimi, sisalto) => { writeFileSync(join(kaareet, nimi), sisalto); chmodSync(join(kaareet, nimi), 0o755) }
  // Tiedosto katkaise: komento, jonka jälkeen sen ajanut tiimi-komento tapetaan.
  kaare('tmux', `#!/bin/sh\n[ "$1" = "$(cat '${juuri}/katkaise' 2>/dev/null)" ] || exec '${TMUX}' -f /dev/null -S '${pistoke}' "$@"\nrm '${juuri}/katkaise'; '${TMUX}' -S '${pistoke}' "$@"
yla=$(ps -o ppid= -p $PPID | tr -d ' '); grep -q bin/tiimi "/proc/$yla/cmdline" || yla=; kill -9 $yla $PPID\n`)
  kaare('claude', CLAUDE)
  kaare('sleep', `#!/bin/sh\nexec '${SLEEP}' 0.05\n`) // komennon odotukset ovat sekunteja, testien ei tarvitse
  kaare('free', `#!/bin/sh\n[ -e '${juuri}/hidas' ] && { touch '${juuri}/hidas.alkoi'; '${SLEEP}' 0.5; }\nprintf 'Mem: 0 0 0 0 0 %s\\n' "$(cat '${juuri}/muisti')"\n`)
  const muisti = mt => vaihda(join(juuri, 'muisti'), String(mt)); muisti(8000)
  const env = {
    PATH: `${kaareet}:${process.env.PATH}`, HOME: koti, SHELL: '/bin/bash', TERM: 'xterm-256color', LANG: 'C.UTF-8', TMPDIR: juuri, TMUX_TMPDIR: juuri,
    TIIMI_OSAT: OSAT, TIIMI_CLAUDE: join(kaareet, 'claude'), TIIMI_AGY: join(kaareet, 'ei-agya'), TIIMI_AJOVALI_S: '0', TIIMI_ASENNIN: 'file:///ei-ole',
    GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Testi', GIT_AUTHOR_EMAIL: 'testi@example.invalid', GIT_COMMITTER_NAME: 'Testi', GIT_COMMITTER_EMAIL: 'testi@example.invalid',
  }
  const lapset = new Set()
  t.after(async () => {
    for (const l of lapset) if (l.exitCode === null && l.signalCode === null) l.kill('SIGTERM')
    await Promise.all([...lapset].map(l => l.loppu))
    spawnSync(TMUX, ['-S', pistoke, 'kill-server'], { env })
    rmSync(juuri, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const git = (...a) => execFileSync('git', a, { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'alku')
  if (origin) {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(juuri, 'origin.git')], { env })
    git('remote', 'add', 'origin', join(juuri, 'origin.git')); git('push', '-q', '-u', 'origin', 'main'); git('remote', 'set-head', 'origin', 'main')
  }
  const valinnat = (lisaa = {}) => ({ cwd: lisaa.cwd ?? repo, env: { ...env, ...lisaa.env } })
  const tulos = r => ({ koodi: r.status, ulos: r.stdout, virhe: r.stderr, kaikki: r.stdout + r.stderr })
  const y = {
    juuri, koti, repo, env, git, muisti, istunto: 'tiimi-Koe repo-v1', tila: join(repo, '.git/tiimi'),
    aja: (...a) => { const v = typeof a.at(-1) === 'object' ? a.pop() : {}; return tulos(spawnSync(KOMENTO, a, { ...valinnat(v), input: v.syote ?? '', encoding: 'utf8', timeout: 60e3 })) },
    // Onnistunut ajo: palauttaa tulosteen.
    ok: (...a) => { const r = y.aja(...a); assert.equal(r.koodi, 0, `tiimi ${a.filter(x => typeof x === 'string').join(' ')}: ${r.kaikki}`); return r.ulos },
    // Taustalle jäävä ajo; loppu täyttyy, kun se päättyy.
    taustalle: (...a) => {
      const v = typeof a.at(-1) === 'object' ? a.pop() : {}
      const l = spawn(KOMENTO, a, { ...valinnat(v), stdio: ['ignore', 'pipe', 'pipe'] }); lapset.add(l)
      let ulos = ''; for (const s of [l.stdout, l.stderr]) s.on('data', d => { ulos += d })
      l.loppu = new Promise(r => l.on('close', (koodi, signaali) => r({ koodi, signaali, ulos })))
      return l
    },
    tmux: (...a) => spawnSync(TMUX, ['-S', pistoke, ...a], { env, encoding: 'utf8' }).stdout.trimEnd(),
    ikkunat: () => rivit(y.tmux('list-windows', '-t', `=${y.istunto}`, '-F', '#{window_name}')),
    lue: polku => { try { return readFileSync(join(y.tila, polku), 'utf8') } catch { return '' } },
    kokoonpano: () => rivit(y.lue('kokoonpano.tsv')).map(r => r.split('\t')),
    kutsut: () => { try { return rivit(readFileSync(join(koti, 'claude.loki'), 'utf8')).map(r => r.split('\x1f').slice(0, -1)) } catch { return [] } },
    agentit: () => Object.fromEntries(JSON.parse(y.ok('agentit', '--json')).agentit.map(a => [a.nimi, a.tila])),
    // Käynnistää tiimin ja odottaa, että jokainen jäljitelmä on elossa.
    kaynnista: async (...a) => { const ulos = y.ok('--ei-liity', ...a); await y.kaikkiElossa(); return ulos },
    kaikkiElossa: () => odota(() => Object.values(y.agentit()).every(x => x === 'odottaa'), 'istuntojen käynnistyminen'),
    // Agentin ohjelma päättyy, ja ikkunaan jää komentorivi.
    sulje: async nimi => { y.tmux('send-keys', '-t', `=${y.istunto}:=${nimi}`, 'sulje', 'Enter'); await odota(() => y.agentit()[nimi] === 'kaatunut', `${nimi} päättyy`) },
  }
  return y
}
const valinta = (kutsu, nimi) => kutsu[kutsu.indexOf(nimi) + 1]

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

// Levy on täynnä: tiedoston voi luoda, mutta siihen mahtuu enintään kt kilotavua.
const levyTaynna = (y, kt, ...a) => spawnSync('bash', ['-c', `ulimit -f ${kt}; ` + 'exec "$0" "$@"', KOMENTO, ...a], { cwd: y.repo, env: y.env, encoding: 'utf8' })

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

// --- Ajojono ja hiljainen hetki -----------------------------------------------------------------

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
  const r = y.aja('hiljaa', 'mittaaja', '--', 'bash', '-c', `cut -d' ' -f3 /proc/${pid}/stat; '${KOMENTO}' ajo tila; exit 5`)
  assert.equal(r.koodi, 5); assert.match(r.ulos, /^T\n[^]*Hiljainen hetki: mittaaja/)
  await odota(() => tila(pid) !== 'T', 'ajo jatkuu'); writeFileSync(portti, '')
  assert.equal((await a.loppu).koodi, 3); assert.doesNotMatch(y.ok('ajo', 'tila'), /Hiljainen/)
})

test('tauko ja keskeytys tavoittavat myös lapsen, jolla on oma prosessiryhmä', async t => {
  const y = ymparisto(t), pidi = join(y.juuri, 'pidi')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `timeout 60 bash -c 'echo $$ > "${pidi}.uusi"; mv "${pidi}.uusi" "${pidi}"; while :; do "${SLEEP}" 0.05; done'; true`)
  await odota(() => existsSync(pidi), 'ajo käynnistyy'); const pid = readFileSync(pidi, 'utf8').trim()
  assert.match(y.ok('hiljaa', 'm', '--', 'cut', '-d ', '-f3', `/proc/${pid}/stat`), /^T/)
  a.kill('SIGTERM'); assert.equal((await a.loppu).koodi, 143); await odota(() => !existsSync(`/proc/${pid}`), 'lapsi päättyy')
})

test('tauko ja keskeytys tavoittavat irrottautuneen lapsen', async t => {
  const y = ymparisto(t), pidi = join(y.juuri, 'pidi')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `setsid bash -c 'echo $$ > "${pidi}.uusi"; mv "${pidi}.uusi" "${pidi}"; exec "${SLEEP}" 30' & wait`)
  await odota(() => existsSync(pidi), 'ajo käynnistyy'); const pid = readFileSync(pidi, 'utf8').trim(); t.after(() => { try { process.kill(+pid) } catch {} })
  assert.match(y.ok('hiljaa', 'm', '--', 'cut', '-d ', '-f3', `/proc/${pid}/stat`), /^T/)
  a.kill('SIGTERM'); assert.equal((await a.loppu).koodi, 143); await odota(() => !existsSync(`/proc/${pid}`), 'lapsi päättyy')
  const r = y.aja('ajo', '', '--', 'true'); assert.equal(r.koodi, 1); assert.match(r.virhe, /istunnon nimen/)
})

test('hiljaa ajon sisällä mittaa eikä pysäytä itseään, ja ajo hiljaisen hetken sisällä kieltäytyy', async t => {
  const y = ymparisto(t)
  const a = y.taustalle('ajo', 'a', '--', KOMENTO, 'hiljaa', 'm', '--', 'echo', 'mitattu')
  const r = await Promise.race([a.loppu, nuku(10e3)]); assert.ok(r, 'mittaus jäi jumiin'); assert.equal(r.koodi, 0); assert.match(r.ulos, /mitattu/)
  // Kutsuja on ehtinyt päättyä: mittaus kuuluu ajoon enää istuntonsa kautta.
  const o = y.taustalle('ajo', 'a', '--', 'bash', '-c', `( '${KOMENTO}' hiljaa m -- touch '${y.juuri}/orpo' & ); until [ -e '${y.juuri}/orpo' ]; do '${SLEEP}' 0.1; done`)
  const s = await Promise.race([o.loppu, nuku(10e3)]); if (!s) spawnSync('pkill', ['-KILL', '-f', `hiljaa m -- touch ${y.juuri}/orpo`]); assert.ok(s, 'orvoksi jäänyt mittaus jäi jumiin'); assert.equal(s.koodi, 0)
  const b = y.taustalle('hiljaa', 'm', '--', KOMENTO, 'ajo', 'a', '--', 'true')
  const q = await Promise.race([b.loppu, nuku(10e3)]); assert.ok(q, 'ajo jäi odottamaan'); assert.equal(q.koodi, 1); assert.match(q.ulos, /hiljaisen hetken sisällä/)
})

test('sisäkkäinen ajo ja sisäkkäinen hiljainen hetki eivät jää odottamaan itseään', async t => {
  const y = ymparisto(t); y.ok('ajo', 'raja', '1')
  for (const laji of ['ajo', 'hiljaa']) {
    const r = await Promise.race([y.taustalle(laji, 'a', '--', KOMENTO, laji, 'b', '--', 'sh', '-c', 'echo sisempi; exit 3').loppu, nuku(8e3)])
    assert.ok(r, `${laji} jäi jumiin`); assert.equal(r.koodi, 3); assert.match(r.ulos, /sisempi/)
  }
  assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/1, jonossa 0\.\n$/)
})

test('taustalle jäänyt sisempi ajo vie paikan ja pysähtyy hiljaisen hetken ajaksi, vaikka ulompi on päättynyt', async t => {
  const y = ymparisto(t), laskuri = join(y.juuri, 'laskuri'), koko = () => existsSync(laskuri) ? readFileSync(laskuri, 'utf8').length : 0; y.ok('ajo', 'raja', '1')
  const sisempi = `'${KOMENTO}' ajo sisempi -- sh -c "for i in $(seq 60 | tr '\\n' ' '); do printf + >> '${laskuri}'; '${SLEEP}' 0.1; done"`
  assert.equal((await y.taustalle('ajo', 'u', '--', 'sh', '-c', `${sisempi} >/dev/null 2>&1 & '${SLEEP}' 1`).loppu).koodi, 0)
  assert.ok(koko() > 0); assert.match(y.ok('ajo', 'tila'), /käynnissä 1\/1[^]*käynnissä: sisempi/)
  const toinen = y.taustalle('ajo', 'toinen', '--', 'sh', '-c', `printf x >> '${laskuri}'`)
  assert.match(y.ok('hiljaa', 'h', '--', 'sh', '-c', `'${SLEEP}' 0.3; wc -c < '${laskuri}'; '${SLEEP}' 0.8; wc -c < '${laskuri}'`), /^(\d+)\n\1$/m)
  assert.equal((await toinen.loppu).koodi, 0); assert.equal(readFileSync(laskuri, 'utf8'), '+'.repeat(60) + 'x') // odotti sisempää
  assert.match(y.ok('ajo', 'tila'), /käynnissä 0\/1/)
})

test('kolmannen tason ajo vie paikan, vuorottelee ja pysähtyy hiljaisen hetken ajaksi', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''; y.ok('ajo', 'raja', '1')
  const skripti = (nimi, sisalto) => { const p = join(y.juuri, nimi); writeFileSync(p, `#!/bin/bash\n${sisalto}\n`); chmodSync(p, 0o755); return p }, tyo = skripti('tyo', `printf + >> '${loki}'; '${SLEEP}' 0.4; printf - >> '${loki}'`)
  const keski = skripti('keski', `for i in 1 2 3; do '${KOMENTO}' ajo "k$i" -- '${tyo}' >/dev/null 2>&1 & done; '${SLEEP}' 0.5`)
  // Keskimmäinen ja ulompi päättyvät ennen sisimpiä: ne vuorottelevat silti, ja uusi ajo odottaa niitä.
  assert.equal((await y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', keski).loppu).koodi, 0)
  // Vuorojen välissä paikka on hetken tyhjä.
  await odota(() => /käynnissä 1\/1[^]*käynnissä: k/.test(y.ok('ajo', 'tila')), 'sisin ajo vie paikan')
  assert.match(y.ok('hiljaa', 'h', '--', 'sh', '-c', `'${SLEEP}' 0.2; wc -c < '${loki}'; '${SLEEP}' 0.8; wc -c < '${loki}'`), /^(\d+)\n\1$/m)
  await odota(() => lue().length === 6 && /käynnissä 0\/1, jonossa 0/.test(y.ok('ajo', 'tila')), 'sisimmät valmiit'); assert.equal(lue(), '+-+-+-')
})

test('irrotettu sisempi ajo ei jää odottamaan ajoa, joka odottaa sitä', async t => {
  const y = ymparisto(t), merkki = join(y.juuri, 'valmis'), skripti = join(y.juuri, 'keski'); y.ok('ajo', 'raja', '1')
  writeFileSync(skripti, `#!/bin/bash\n('${KOMENTO}' ajo k -- sh -c "touch '${merkki}'; '${SLEEP}' 0.3" >/dev/null 2>&1 &)\nuntil [ -e '${merkki}' ]; do '${SLEEP}' 0.05; done; echo näkyi\n`); chmodSync(skripti, 0o755)
  const r = await Promise.race([y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', skripti).loppu, nuku(10e3)]); assert.ok(r, 'jäi jumiin'); assert.equal(r.koodi, 0, r.ulos); assert.match(r.ulos, /näkyi/)
  assert.match(y.aja('hiljaa', 'h', '--', 'sh', '-c', `('${KOMENTO}' ajo x -- true &) 2>&1 | cat`).kaikki, /ajo ei ala hiljaisen hetken sisällä/)
})

test('sisempi ajo ei ala hiljaisen hetken aikana eikä edellisen sisemmän rinnalla, vaikka sen komento on tapettu', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''
  const u = y.taustalle('ajo', 'u', '--', 'sh', '-c', `'${KOMENTO}' hiljaa m -- sh -c "printf '(' >> '${loki}'; '${SLEEP}' 1; printf ')' >> '${loki}'" & '${SLEEP}' 0.5; '${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'"; wait`)
  assert.equal((await u.loppu).koodi, 0); assert.equal(lue(), '()+'); writeFileSync(loki, '')
  const v = y.taustalle('ajo', 'v', '--', 'sh', '-c', `'${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'; '${SLEEP}' 1.2; printf - >> '${loki}'" & echo $! > '${y.juuri}/pid'; '${SLEEP}' 0.6; '${KOMENTO}' ajo s2 -- sh -c "printf 2 >> '${loki}'"; wait`)
  await odota(() => lue() === '+', 's alkaa'); await nuku(300); process.kill(Number(readFileSync(join(y.juuri, 'pid'), 'utf8')), 'SIGKILL')
  assert.equal((await v.loppu).koodi, 0); assert.equal(lue(), '+-2')
  const w = await y.taustalle('ajo', 'w', '--', 'sh', '-c', `'${KOMENTO}' ajo palvelin -- '${SLEEP}' 4 & '${SLEEP}' 0.3; '${KOMENTO}' ajo testit -- true`).loppu; assert.match(w.ulos, /odottaa, että ajo "palvelin" päättyy/)
})

test('sisemmät ajot kulkevat ulomman paikalla yksi kerrallaan ja odottavat muistia', async t => {
  const y = ymparisto(t), loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : ''
  const sisempi = `'${KOMENTO}' ajo s -- sh -c "printf + >> '${loki}'; '${SLEEP}' 0.3; printf - >> '${loki}'"`
  // Taustalle jäävä ohjelma ei pidä paikkaa.
  const r = await Promise.race([y.taustalle('ajo', 'u', '--', 'sh', '-c', `'${KOMENTO}' ajo t -- sh -c "'${SLEEP}' 20 >/dev/null 2>&1 &"; ${sisempi} & ${sisempi} & ${sisempi} & wait`).loppu, nuku(12e3)])
  assert.ok(r, 'jäi jumiin'); assert.equal(r.koodi, 0, r.ulos); assert.equal(lue(), '+-+-+-')
  const kolme = y.taustalle('ajo', 'a', '--', KOMENTO, 'ajo', 'b', '--', KOMENTO, 'ajo', 'c', '--', 'sh', '-c', 'exit 4'); assert.equal((await Promise.race([kolme.loppu, nuku(8e3)]))?.koodi, 4)
  y.muisti(1000); const m = y.taustalle('ajo', 'u', '--muisti', '1', '--', 'sh', '-c', sisempi)
  await odota(() => /käynnissä 1\//.test(y.ok('ajo', 'tila')), 'ulompi alkaa'); await nuku(800); assert.equal(lue(), '+-+-+-')
  y.muisti(8000); assert.equal((await m.loppu).koodi, 0); assert.equal(lue(), '+-+-+-+-')
})

test('ajon lapset eivät jää tauolle, jos ajon oma prosessi kuolee tauon aikana', async t => {
  const y = ymparisto(t), pidit = join(y.juuri, 'pidit')
  const a = y.taustalle('ajo', 'a', '--', 'bash', '-c', `'${SLEEP}' 30 >/dev/null 2>&1 & echo $$ $! > '${pidit}.uusi'; mv '${pidit}.uusi' '${pidit}'; wait`)
  await odota(() => existsSync(pidit), 'ajo käynnistyy'); const [paa, lapsi] = readFileSync(pidit, 'utf8').trim().split(' ').map(Number)
  t.after(() => { try { process.kill(lapsi, 'SIGKILL') } catch {} })
  const tila = () => readFileSync(`/proc/${lapsi}/stat`, 'utf8').split(') ')[1][0]
  y.ok('hiljaa', 'm', '--', 'bash', '-c', `cut -d' ' -f3 /proc/${lapsi}/stat; kill -9 ${paa}`); await a.loppu
  await odota(() => tila() === 'S', 'lapsi jatkuu')
})

test('ajojono: mahdoton muistivaatimus hylätään, ja odotuksen syy näkyy', async t => {
  const y = ymparisto(t); y.muisti(1000)
  const r = y.aja('ajo', 'iso', '--muisti', '999999999', '--', 'true'); assert.equal(r.koodi, 1); assert.match(r.virhe, /koneessa on yhteensä/)
  const a = y.taustalle('ajo', 'a', '--muisti', '2000', '--', 'true')
  await odota(() => /jonossa: a, tärkeys 5, odottaa muistia \(2000 Mt\), true/.test(y.ok('ajo', 'tila')), 'odotuksen syy')
  y.muisti(3000); assert.equal((await a.loppu).koodi, 0)
})

test('koneen uudelleenkäynnistys tyhjentää ajojen kirjanpidon', t => {
  const y = ymparisto(t); y.ok('ajo', 'tila')
  const merkinta = join(y.tila, 'ajot/kaynnissa', String(process.pid)) // sama numero on nyt toisella elävällä ohjelmalla
  writeFileSync(merkinta, 'vanha\t1000\tx\n'); assert.match(y.ok('ajo', 'tila'), /käynnissä 1/)
  writeFileSync(join(y.tila, 'ajot/kone'), 'edellinen\n'); assert.match(y.ok('ajo', 'tila'), /käynnissä 0/); assert.equal(existsSync(merkinta), false)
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
  assert.match(lista, /Koe-a {2}feat\/a .*\n {2}Poistuu samalla, ei ole gitissä:\n {4}"?node_modules\/\n {4}"?oma ä\.env"?\nSiivottava: .*Koe-puhdas .*\nPoista nämä 2:/)
  assert.ok(existsSync(join(polku('a'), 'oma ä.env')))
  for (let i = 0; i < 30; i++) writeFileSync(join(polku('a'), `${i}.o`), '')
  const pitka = y.ok('siivoa', '--ika', '0'); assert.equal(rivit(pitka).filter(r => r.startsWith('    ')).length, 21); assert.match(pitka, /\n {4}ja 12 muuta/)
  assert.match(y.ok('siivoa', '--poista', '--ika', '0'), /^Poistettu: .*Koe-a \(feat\/a\)\nPoistettu: .*Koe-puhdas \(feat\/puhdas\)\n$/)
  assert.ok(!existsSync(polku('a')))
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

// --- Käynnistys ---------------------------------------------------------------------------------

// Toinen repo samaan ympäristöön. Palauttaa sen kansion.
function toinenRepo(y, ...polku) {
  const kansio = join(y.juuri, ...polku); mkdirSync(kansio, { recursive: true })
  for (const a of [['init', '-q', '-b', 'main'], ['commit', '-q', '--allow-empty', '-m', 'alku']]) execFileSync('git', a, { cwd: kansio, env: y.env })
  return kansio
}
const YKSI = ['--ei-liity', '--ei-katselmusta', '--ei-jahtia', '1']

test('samannimisillä repoilla on omat tiimit', t => {
  const y = ymparisto(t), cwd = toinenRepo(y, 'toinen', 'Koe repo-v1') // piste ja viiva ovat tmuxissa sama merkki
  y.ok(...YKSI); assert.deepEqual(y.ikkunat(), ['lisays-1'])
  assert.match(y.ok('tila', { cwd }), /Tiimi ei ole käynnissä/)
  y.ok(...YKSI, '--rooli', 'x', { cwd: (mkdirSync(join(y.koti, '.claude/skills/x'), { recursive: true }), writeFileSync(join(y.koti, '.claude/skills/x/SKILL.md'), ''), cwd) })
  assert.deepEqual(y.ikkunat(), ['lisays-1']); assert.match(y.ok('tila', { cwd }), /^0: lisays-1.*\n1: x/)
  assert.equal(rivit(y.tmux('list-sessions')).length, 2)
  // Ensimmäinen suljetaan: toinen löytyy yhä omalla nimellään, eikä ensimmäisen uusi käynnistys osu siihen.
  y.ok('lopeta', '--kylla'); assert.match(y.ok('tila', { cwd }), /1: x/)
  y.ok('jatka', '--ei-liity'); y.ok('lopeta', '--kylla', { cwd })
  assert.deepEqual(y.ikkunat(), ['lisays-1']); assert.match(y.ok('tila', { cwd }), /Tiimi ei ole käynnissä/)
})

test('samannimiset repot voi käynnistää samalla hetkellä', async t => {
  const y = ymparisto(t), kansiot = [y.repo, ...['b', 'c'].map(k => toinenRepo(y, k, 'Koe repo.v1'))]
  for (let kierros = 0; kierros < 3; kierros++) {
    const ajot = await Promise.all(kansiot.map(cwd => y.taustalle(...YKSI, { cwd }).loppu))
    for (const a of ajot) assert.equal(a.koodi, 0, a.ulos)
    assert.deepEqual(rivit(y.tmux('list-sessions', '-F', '#{session_path} #{session_windows}')).sort(), kansiot.map(k => `${k} 1`).sort())
    for (const cwd of kansiot) y.ok('lopeta', '--kylla', { cwd })
  }
})

test('auki oleva näkymä löytää tiimin, vaikka istunnon nimi vaihtuu käynnistyksessä', t => {
  const y = ymparisto(t), cwd = toinenRepo(y, 'b', 'Koe repo.v1'), tilakansio = join(cwd, '.git/tiimi')
  y.ok('tila', { cwd }); y.ok(...YKSI); y.ok(...YKSI, { cwd }) // ensimmäinen repo ehtii saada nimen
  const kaynnissa = () => JSON.parse(execFileSync(process.execPath, [join(OSAT, 'agentit.mjs'), 'tila', tilakansio, 'Koe repo.v1', y.istunto, '--json'], { env: y.env, encoding: 'utf8' })).kaynnissa // näkymä on avattu, kun nimi oli vielä vapaa
  assert.equal(kaynnissa(), true); y.ok('lopeta', '--kylla'); assert.equal(kaynnissa(), true)
  const PATH = `${join(y.juuri, 'estetty')}:${y.env.PATH}`; mkdirSync(join(y.juuri, 'estetty')); writeFileSync(join(y.juuri, 'estetty/tmux'), '#!/bin/sh\nexit 1\n'); chmodSync(join(y.juuri, 'estetty/tmux'), 0o755)
  y.ok('polku', { cwd, env: { PATH } }); assert.equal(kaynnissa(), true) // komento, joka ei pääse tmuxiin, ei vaihda nimeä
  // Suljetun tiimin nimen saa myöhemmin toinen repo: sen ikkunat eivät ole omia.
  y.ok('lopeta', '--kylla', { cwd }); writeFileSync(join(tilakansio, 'istunto'), `${y.istunto}\n`); y.ok(...YKSI); assert.equal(kaynnissa(), false)
})

test('lukukomento toimii, vaikka tilakansioon ei voi kirjoittaa', { skip: process.getuid() === 0 }, t => {
  const y = ymparisto(t); mkdirSync(y.tila, { recursive: true }); chmodSync(y.tila, 0o555)
  try { assert.equal(y.ok('polku'), `${y.tila}\n`); assert.match(y.ok('muisti'), /Käytettävissä/) } finally { chmodSync(y.tila, 0o755) }
})

test('erillinen git-hakemisto: tiimi käynnistyy työkansioon myös työpuusta', t => {
  const y = ymparisto(t), kansio = join(y.juuri, 'Erillinen'); mkdirSync(kansio)
  const git = (...a) => execFileSync('git', a, { cwd: kansio, env: y.env, stdio: 'ignore' })
  git('init', '-q', '-b', 'main', '--separate-git-dir', join(y.juuri, 'erillinen.git')); git('commit', '-q', '--allow-empty', '-m', 'a'); git('worktree', 'add', join(y.juuri, 'tp'), '-b', 'x')
  const r = y.aja('--kuiva', { cwd: join(y.juuri, 'tp') }); assert.equal(r.koodi, 1); assert.match(r.virhe, /Aja tiimi ensin pääkopiossa/)
  for (const cwd of [kansio, join(y.juuri, 'tp')]) assert.ok(y.ok('--kuiva', { cwd }).includes(`(cd ${kansio} `), cwd)
})

test('toimeksianto ja sulkeminen eivät riipu komentotulkista eikä kieliasetuksesta', async t => {
  const y = ymparisto(t), env = { LANG: 'C', LC_ALL: 'C', SHELL: '/bin/sh' }, cwd = toinenRepo(y, 'kää')
  y.ok('--ei-liity', '--ei-jahtia', '--katselmus', 'Käynnistys: "älä"', '0', { env, cwd }); await odota(() => y.kutsut().length === 1, 'käynnistys')
  assert.equal(y.kutsut()[0].at(-1), '/katselmus Käynnistys: "älä"')
  y.tmux('-u', 'new-session', '-d', '-s', 'tiimi-kää-katselu-1', '-t', '=tiimi-kää')
  y.ok('lopeta', '--kylla', { env, cwd }); assert.equal(y.tmux('-u', 'list-sessions'), '')
})

test('sama rooli on tiimissä vain kerran', t => {
  const y = ymparisto(t), rooli = n => { mkdirSync(join(y.koti, '.claude/skills', n), { recursive: true }); writeFileSync(join(y.koti, '.claude/skills', n, 'SKILL.md'), '') }
  rooli('bugijahti'); rooli('x')
  const ulos = y.ok('--kuiva', '--rooli', 'bugijahti=vain asennin')
  assert.equal(ulos.match(/^\[bugijahti\]/gm).length, 1); assert.match(ulos, /\/bugijahti\\ vain\\ asennin/)
  const r = y.aja('--kuiva', '--rooli', 'x=a', '--rooli', 'x=b'); assert.equal(r.koodi, 1); assert.match(r.virhe, /kahdesti: x/)
})

test('pitkä toimeksianto menee perille myös jatkettaessa', async t => {
  const y = ymparisto(t), pitka = "Lisää näkymä, jossa on 'ostokset'. ".repeat(700).trim()
  await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '--lisays', pitka)
  assert.equal(y.kutsut()[0].at(-1), `/lisays ${pitka}`)
  rmSync(join(y.koti, '.claude/projects'), { recursive: true }); await y.sulje('lisays-1') // keskustelua ei ole tallessa: koko tehtävä uudestaan
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.equal(y.kutsut()[1].at(-1), `/lisays Jatko. ${pitka}`)
})

test('virheellinen käynnistys kerrotaan heti', t => {
  const y = ymparisto(t)
  for (const [a, viesti] of [
    [['--tila', 'eiole'], /tuntematon lupatila/], [['johtaja', '--claude'], /tuntematon valinta/], [['vuoro', 'ota', 'a', '--odotta', '9'], /tuntematon valinta/],
    [['vuoro', 'ota', '--odota', '9'], /istunnon nimen/], [['paatos', 'lisaa', 'a', ' '], /tyhjiä/], [['--ei-liity', { env: { TIIMI_CLAUDE: 'ei-ole-claudea' } }], /puuttuu/],
  ]) { const r = y.aja(...a); assert.equal(r.koodi, 1, r.kaikki); assert.match(r.virhe, viesti) }
  assert.deepEqual([y.lue('kokoonpano.tsv'), y.lue('paatokset.tsv'), existsSync(join(y.tila, 'vuoro'))], ['', '', false])
})

test('paljas repo: tiimi käynnistyy työpuusta, vaikka työpuilla on omia asetuksia', t => {
  const y = ymparisto(t), paljas = join(y.juuri, 'paljas.git'), tp = join(y.juuri, 'tp'); y.git('clone', '-q', '--bare', y.repo, paljas)
  y.git('-C', paljas, 'worktree', 'add', '-q', tp, '-b', 'x'); y.git('-C', tp, 'sparse-checkout', 'set', 'src')
  assert.ok(y.ok('--kuiva', { cwd: tp }).includes(`(cd ${paljas} `))
})

test('--kuiva numeroi lisäykset niin kuin käynnistys, ja päähaaran nimi on vapaa', t => {
  const y = ymparisto(t); y.git('branch', '-m', 'runko'); y.ok(...YKSI)
  assert.deepEqual(y.ok('--kuiva', '--lisays', 'a', '--lisays', 'b').match(/^\[.*?\]/gm), ['[lisays-2]', '[lisays-3]'])
  assert.equal(rivit(y.lue('alku'))[0], y.git('rev-parse', 'runko')); y.ok('siivoa')
  assert.equal(y.ok('polku', { env: { CDPATH: y.repo } }), `${y.tila}\n`)
})

test('kirjoitussuojatussa repossa tilan voi lukea, ja muutoksesta tulee selvä virhe', t => {
  const y = ymparisto(t); y.ok('paatos', 'lisaa', 'a', 'Kumpi?'); y.ok('vuoro', 'ota', 'a'); chmodSync(y.tila, 0o555); t.after(() => { if (existsSync(y.tila)) chmodSync(y.tila, 0o755) })
  try {
    assert.match(y.ok('paatos', 'lista'), /Kumpi/); assert.match(y.ok('vuoro', 'tila'), /Vuoro: a/); assert.match(y.ok('selain', 'tila'), /vapaa/)
    assert.match(y.ok('ajo', 'tila'), /Ajoja käynnissä 0/)
    for (const k of [['paatos', 'lisaa', 'a', 'b'], ['ajo', 'a', '--', 'true'], ['hiljaa', 'a', '--', 'true']]) { const r = y.aja(...k); assert.equal(r.koodi, 1, k[0]); assert.match(r.virhe, /^tiimi: tiimin tietoihin ei voi kirjoittaa/) }
  } finally { chmodSync(y.tila, 0o755) }
})

test('työpuusta käynnistetty tiimi ei jää pitämään työpuuta varattuna', t => {
  const y = ymparisto(t), polku = join(y.juuri, 'Koe-a'); y.git('worktree', 'add', '-q', polku, '-b', 'feat/a')
  y.ok(...YKSI, { cwd: polku }); assert.equal(y.tmux('display-message', '-p', '#{pid}') !== '', true)
  assert.equal(realpathSync(`/proc/${y.tmux('display-message', '-p', '#{pid}')}/cwd`), y.repo)
})

test('repon nimessä ja polussa voi olla #', t => {
  const y = ymparisto(t), cwd = toinenRepo(y, 'a#{pid}', 'C#Demo')
  y.ok(...YKSI, { cwd })
  assert.equal(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{pane_current_path}'), `tiimi-C-Demo|${cwd}`)
  assert.match(y.ok('tila', { cwd }), /^0: lisays-1/)
})

test('alimoduulin tiimi käynnistyy alimoduulin kansioon', t => {
  const y = ymparisto(t), lahde = toinenRepo(y, 'lahde')
  y.git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lahde, 'osa')
  assert.match(y.ok('--kuiva', { cwd: join(y.repo, 'osa') }), new RegExp(`\\(cd ${join(y.repo, 'osa')} `))
  // Tilarivi toimittaa viestit git-hakemistosta käsin.
  assert.match(y.ok('--kuiva', { cwd: join(y.repo, '.git/modules/osa') }), new RegExp(`\\(cd ${join(y.repo, 'osa')} `))
  assert.match(y.ok('siivoa', '--ika', '0', { cwd: join(y.repo, 'osa') }), /Ei siivottavaa/) // pääkopiota ei tarjota poistettavaksi
})

test('--kuiva näyttää käynnistyksen eikä muuta mitään', t => {
  const y = ymparisto(t)
  const ulos = y.ok('--kuiva', '--ei-jahtia', '--katselmus', 'Lähtökohta: viite', '--lisays', "Tee 'x' ja $HOME", '--lisays', 'Toinen')
  assert.match(ulos, /ei ole osiota "Tiimityö"/)
  assert.deepEqual([...ulos.matchAll(/^\[(.*?)\]/gm)].map(m => m[1]), ['katselmus', 'lisays-1', 'lisays-2'])
  assert.deepEqual([y.ikkunat(), y.kutsut(), y.lue('kokoonpano.tsv'), existsSync(join(y.tila, 'alku'))], [[], [], '', false])
  assert.equal([...y.ok('--kuiva').matchAll(/^\[/gm)].length, 4) // oletus: katselmus, bugijahti ja kaksi lisäystä
  for (const [vika, viesti] of [[['--outo'], /tuntematon valinta/], [['--rooli', 'olematon'], /roolia ei ole/], [['0', '--ei-jahtia', '--ei-katselmusta'], /ei yhtään istuntoa/]]) {
    const r = y.aja('--kuiva', ...vika); assert.equal(r.koodi, 1); assert.match(r.virhe, viesti)
  }
})

test('käynnistys avaa jokaisen roolin omaan ikkunaan toimeksiantoineen', async t => {
  const y = ymparisto(t); mkdirSync(join(y.koti, '.claude/skills/testaaja'), { recursive: true }); writeFileSync(join(y.koti, '.claude/skills/testaaja/SKILL.md'), '')
  const tehtava = "Käynnistys: /tiimi. Tee 'x', $HOME; \"y\" & `z`"
  await y.kaynnista('--ei-jahtia', '--lisays', tehtava, '--rooli', 'testaaja=Katso kaikki', '--tila', 'plan')
  assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-1', 'testaaja'])
  const kutsut = Object.fromEntries(y.kutsut().map(k => [valinta(k, '-n'), k]))
  assert.equal(kutsut['Koe repo.v1: lisays-1'].at(-1), `/lisays ${tehtava}`); assert.equal(kutsut['Koe repo.v1: testaaja'].at(-1), '/testaaja Katso kaikki')
  for (const [nimi, sid, lupatila, kehote] of y.kokoonpano()) {
    const k = kutsut[`Koe repo.v1: ${nimi}`]
    assert.deepEqual([valinta(k, '--session-id'), valinta(k, '--permission-mode'), k.at(-1)], [sid, lupatila, kehote]); assert.equal(lupatila, 'plan')
  }
  assert.equal(rivit(y.lue('alku'))[0], y.git('rev-parse', 'main')); assert.equal(y.lue('ohjelma'), 'claude\n')
  assert.match(y.ok('tila'), /1: lisays-1/)

  // Käynnissä olevaan tiimiin lisätään vain pyydetyt.
  const ulos = await y.kaynnista('--lisays', 'Uusi työ', '--katselmus', 'x')
  assert.match(ulos, /katselmus on jo käynnissä, ohitetaan/); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-1', 'testaaja', 'lisays-2'])
  assert.deepEqual(y.kokoonpano().map(k => k[0]), ['katselmus', 'lisays-1', 'testaaja', 'lisays-2'])
})

// --- Jatko ja lopetus ---------------------------------------------------------------------------

test('jatka palauttaa suljetun tiimin ja jatkaa keskusteluja', async t => {
  const y = ymparisto(t)
  assert.equal(y.aja('jatka', '--ei-liity').koodi, 1) // ei kokoonpanoa
  await y.kaynnista('--ei-jahtia', '--lisays', 'Tee yksi')
  const [, [, lisaysSid]] = y.kokoonpano(), alussa = y.kokoonpano()
  assert.match(y.ok('lopeta', '--kylla'), /katselmus\n {2}lisays-1\nSuljettu/); assert.deepEqual(y.ikkunat(), [])
  assert.match(y.ok('tila'), /Tallennettu kokoonpano: katselmus lisays-1/); assert.deepEqual(y.agentit(), { katselmus: 'suljettu', 'lisays-1': 'suljettu' })
  rmSync(join(y.koti, `.claude/projects/p/${lisaysSid}.jsonl`)) // tämän istunnon keskustelu ei ole tallessa
  const kuiva = y.ok('jatka', '--kuiva'); assert.match(kuiva, /\[katselmus\] jatkaa keskustelua/); assert.deepEqual(y.ikkunat(), [])
  const ennen = y.kutsut().length
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 2 istuntoa/); await y.kaikkiElossa()
  const [k, l] = y.kutsut().slice(ennen).sort((a, b) => valinta(a, '-n') < valinta(b, '-n') ? -1 : 1)
  assert.equal(valinta(k, '--resume'), alussa[0][1]); assert.match(k.at(-1), /^Istunto katkesi/)
  assert.equal(valinta(l, '--session-id'), lisaysSid); assert.equal(l.at(-1), '/lisays Jatko. Tee yksi')
  assert.deepEqual(y.kokoonpano(), alussa); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-1'])
})

test('kokoonpano säilyy, jos sen kirjoittaminen epäonnistuu', t => {
  const y = ymparisto(t), estetty = join(y.juuri, 'estetty'), alussa = 'a\tsid-a\tauto\t/a\nb\tsid-b\tauto\t/b\n'; mkdirSync(estetty); y.ok('polku'); writeFileSync(join(y.tila, 'kokoonpano.tsv'), alussa)
  writeFileSync(join(estetty, 'grep'), `#!/bin/sh\n[ "$1" = -v ] && { echo 'grep: write error: No space left on device' >&2; exit 2; }\nexec '${mista('grep')}' "$@"\n`); chmodSync(join(estetty, 'grep'), 0o755)
  const r = y.aja('lopeta', 'b', '--kylla', { env: { PATH: `${estetty}:${y.env.PATH}` } }); assert.notEqual(r.koodi, 0); assert.match(r.virhe, /No space left/)
  assert.equal(readFileSync(join(y.tila, 'kokoonpano.tsv'), 'utf8'), alussa)
  y.ok('lopeta', 'b', '--kylla'); y.ok('lopeta', 'a', '--kylla'); assert.equal(readFileSync(join(y.tila, 'kokoonpano.tsv'), 'utf8'), '') // viimeisenkin voi poistaa
})

test('jatka palauttaa keskustelun, joka alkoi /clear-komennosta', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '2')
  const alussa = y.kokoonpano(), sid = nimi => JSON.parse(y.ok('agentit', '--json')).agentit.find(a => a.nimi === nimi).sid
  const clear = async (nimi, uusi) => { y.tmux('send-keys', '-t', `=${y.istunto}:=${nimi}`, `/clear ${uusi}`, 'Enter'); await odota(() => readdirSync(join(y.koti, '.claude/sessions')).some(f => readFileSync(join(y.koti, '.claude/sessions', f), 'utf8').includes(uusi)), 'tunniste vaihtuu') }
  const keskustelu = uusi => appendFileSync(join(y.koti, `.claude/projects/p/${uusi}.jsonl`), '{"type":"assistant"}\n')
  const jatkettu = async () => { const n = y.kutsut().length; y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); return Object.fromEntries(y.kutsut().slice(n).map(k => [valinta(k, '-n').split(': ')[1], valinta(k, '--resume')])) }
  // Koko tiimi suljetaan, eikä kukaan ole kysynyt tilaa vaihdon jälkeen. Tyhjästä keskustelusta palataan viimeisimpään, jossa on viestejä.
  await clear('katselmus', 'uusi-k'); keskustelu('uusi-k'); keskustelu(alussa[1][1]); await clear('lisays-1', 'uusi-tyhja')
  await clear('lisays-2', 'uusi-l'); keskustelu('uusi-l'); await clear('lisays-2', 'tyhja-1'); await clear('lisays-2', 'tyhja-2')
  y.ok('lopeta', '--kylla'); assert.match(y.ok('jatka', '--kuiva'), /--resume uusi-k /); assert.deepEqual(y.kokoonpano(), alussa)
  assert.deepEqual(await jatkettu(), { katselmus: 'uusi-k', 'lisays-1': alussa[1][1], 'lisays-2': 'uusi-l' })
  assert.deepEqual(y.kokoonpano(), alussa.map((r, i) => [r[0], ['uusi-k', r[1], 'uusi-l'][i], ...r.slice(2)]))
  // Yksi kaatuu toisen vaihdon jälkeen.
  await clear('katselmus', 'uusi-k2'); keskustelu('uusi-k2'); assert.equal(sid('katselmus'), 'uusi-k2'); await y.sulje('katselmus')
  assert.deepEqual(await jatkettu(), { katselmus: 'uusi-k2' })
})

test('jatka ei kadota uudelleen nimettyä istuntoa, jonka uusin keskustelu on tyhjä', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); const kansio = join(y.koti, '.claude/sessions'), [tiedosto] = readdirSync(kansio), s = JSON.parse(readFileSync(join(kansio, tiedosto), 'utf8'))
  const clear = (sid, edellinen, vastaus) => {
    writeFileSync(join(y.koti, `.claude/projects/p/${sid}.jsonl`), `${JSON.stringify({ type: 'derived-from', sessions: [{ id: edellinen, via: 'clear' }] })}\n${vastaus}`); vaihda(join(kansio, tiedosto), JSON.stringify({ ...s, name: 'oma nimi', sessionId: sid }))
  }
  const nyt = () => { const [a] = JSON.parse(y.ok('agentit', '--json')).agentit; return [a.tila, a.sid] }
  assert.deepEqual(nyt(), ['odottaa', s.sessionId]); clear('eka', s.sessionId, '{"type":"assistant"}\n'); assert.deepEqual(nyt(), ['odottaa', 'eka']); clear('tyhja', 'eka', ''); assert.deepEqual(nyt(), ['odottaa', 'tyhja'])
  y.ok('jatka', '--ei-liity'); assert.equal(y.kokoonpano()[0][1], 'eka'); assert.deepEqual([nyt(), nyt()], [['odottaa', 'tyhja'], ['odottaa', 'tyhja']])
})

test('jatka palauttaa vain päättyneet ja kadonneet istunnot', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '2')
  await y.sulje('katselmus'); y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-2`)
  assert.match(y.ok('jatka', '--ei-liity'), /katselmus jatkaa keskustelua\.\n {2}lisays-1 on käynnissä\.\n {2}lisays-2 jatkaa keskustelua\.\nKäynnistetty uudelleen 2 istuntoa/)
  await y.kaikkiElossa(); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-1', 'lisays-2']); assert.equal(y.kutsut().length, 5)
})

test('jatka: istunto kaatuu heti /clear-komennon jälkeen, eikä kukaan ehdi lukea tilaa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1')
  const kansio = join(y.koti, '.claude/sessions'), [tiedosto] = readdirSync(kansio), s = JSON.parse(readFileSync(join(kansio, tiedosto), 'utf8'))
  process.kill(s.pid, 'SIGKILL'); writeFileSync(join(kansio, tiedosto), JSON.stringify({ ...s, sessionId: 'uusi' })); writeFileSync(join(y.koti, '.claude/projects/p/uusi.jsonl'), '{"type":"assistant"}\n')
  await odota(() => /jatkaa/.test(y.ok('jatka', '--kuiva')), 'istunto päättyy'); y.ok('jatka', '--ei-liity'); await y.kaikkiElossa()
  assert.equal(valinta(y.kutsut().at(-1), '--resume'), 'uusi')
})

test('jatka ei avaa johtajan keskustelua, vaikka agentti ei ole vielä vastannut mitään', async t => {
  const y = ymparisto(t); writeFileSync(join(y.koti, 'ei-vastaa'), ''); await y.kaynnista('--ei-jahtia', '--lisays', 'Tee yksi'); const alussa = y.kokoonpano()
  writeFileSync(join(y.koti, '.claude/projects/p/johtajan-sid.jsonl'), '{"type":"assistant"}\n'); await y.sulje('lisays-1')
  assert.match(y.ok('jatka', '--ei-liity'), /katselmus on käynnissä\.\n {2}lisays-1 aloittaa roolin alusta/); await y.kaikkiElossa()
  // Rooli alkaa alusta uudella tunnisteella, ja muut rivit pysyvät ennallaan.
  const kutsu = y.kutsut().at(-1), uusi = valinta(kutsu, '--session-id')
  assert.match(uusi, /^[0-9a-f-]{36}$/); assert.notEqual(uusi, alussa[1][1]); assert.ok(!kutsu.includes('--resume')); assert.equal(kutsu.at(-1), '/lisays Jatko. Tee yksi')
  assert.deepEqual(y.kokoonpano(), [alussa[0], [alussa[1][0], uusi, ...alussa[1].slice(2)]])
})

test('siirretty ruutu: agentti löytyy merkinnällä, saa omat viestinsä eikä käynnisty toiseen kertaan', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1')
  const ikkuna = nimi => `=${y.istunto}:=${nimi}`, ruutu = nimi => rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}`, '-F', '#{@tiimi} #{pane_id} #{pane_pid}')).find(r => r.startsWith(`${nimi} `))
  const alussa = ['katselmus', 'lisays-1'].map(ruutu), kutsuja = y.kutsut().length, id = alussa[0].split(' ')[1]
  const ennallaan = () => {
    const r = y.ok('jatka', '--ei-liity'); for (const n of ['katselmus', 'lisays-1']) assert.match(r, new RegExp(`${n} on käynnissä`))
    assert.deepEqual(['katselmus', 'lisays-1'].map(ruutu), alussa); assert.equal(y.kutsut().length, kutsuja)
  }
  y.tmux('join-pane', '-d', '-s', id, '-t', ikkuna('lisays-1')); ennallaan() // katselmus on vanhempi ruutu
  writeFileSync(join(y.tila, 'ohjelma'), 'gemini\n') // viestit ovat Gemini-tiimissä
  assert.match(y.ok('viesti', 'lisays-1', 'vain lisäykselle'), /Viesti toimitettu/)
  await odota(() => /vain lisäykselle/.test(readFileSync(join(y.koti, 'saadut'), 'utf8')), 'viesti perillä')
  assert.match(readFileSync(join(y.koti, 'saadut'), 'utf8'), /^Koe repo\.v1: lisays-1: vain lisäykselle$/m)
  writeFileSync(join(y.tila, 'ohjelma'), 'claude\n')
  y.tmux('break-pane', '-d', '-s', id, '-n', 'oma'); ennallaan()
  // Sulkeminen vie vain agentin oman ruudun, ei ikkunaa, johon se on siirretty.
  y.tmux('join-pane', '-d', '-s', id, '-t', ikkuna('lisays-1')); y.ok('lopeta', 'katselmus', '--kylla')
  assert.equal(ruutu('katselmus'), undefined); assert.equal(ruutu('lisays-1'), alussa[1]); assert.deepEqual(y.agentit(), { 'lisays-1': 'odottaa' })
})

test('agentit tunnistetaan, vaikka repon nimessä olisi | tai ääkkösiä C-kielellä tai polku kulkisi linkin kautta', async t => {
  const y = ymparisto(t), env = { LC_ALL: 'C', LANG: 'C' }, prosesseja = () => rivit(y.tmux('list-panes', '-a', '-F', '#{pane_id}')).length
  for (const nimi of ['a|b', 'työ']) {
    const cwd = join(y.juuri, nimi); mkdirSync(cwd); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd, env: y.env }); execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'alku'], { cwd, env: y.env })
    const linkki = join(y.juuri, `linkki-${nimi}`); symlinkSync(cwd, linkki)
    y.ok('--ei-liity', '--ei-jahtia', '1', { cwd: linkki, env }); assert.equal(prosesseja(), 2)
    y.tmux('new-session', '-d', '-s', 'muu', `'${SLEEP}' 60`); const id = rivit(y.tmux('list-panes', '-a', '-F', '#{@tiimi} #{pane_id}')).find(r => r.startsWith('lisays-1 ')).split(' ')[1]; y.tmux('join-pane', '-d', '-s', id, '-t', '=muu:')
    for (const v of [env, {}]) assert.match(y.ok('jatka', '--ei-liity', { cwd, env: v }), /katselmus on käynnissä\.\n {2}lisays-1 on käynnissä/)
    y.ok('lopeta', '--kylla', { cwd, env }); assert.equal(prosesseja(), 1); y.tmux('kill-session', '-t', '=muu')
  }
})

test('lopeta sulkee agentin, jonka ikkunan käyttäjä on liittänyt omaan tmux-istuntoonsa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-session', '-d', '-s', 'oma', `'${SLEEP}' 60`); y.tmux('link-window', '-d', '-s', `=${y.istunto}:=lisays-1`, '-t', '=oma:')
  y.ok('lopeta', '--kylla'); assert.deepEqual(rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{@tiimi}')), ['oma|'])
})

test('lopeta sulkee siirretynkin agentin, kun se ajetaan tiimin omasta tmux-ikkunasta', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-session', '-d', '-s', 'muu', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', `=${y.istunto}:=lisays-1`, '-t', '=muu:')
  y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'oma', '-c', y.repo, `'${KOMENTO}' lopeta --kylla`)
  await odota(() => rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{@tiimi}')).join() === 'muu|', 'siirretty agentti sulkeutuu')
})

test('uusi tiimi käynnistyy, vaikka tmux-istunnossa on enää käyttäjän oma ruutu, eikä se kuulu ajoon', async t => {
  const y = ymparisto(t); y.ok('ajo', 'u', '--', 'sh', '-c', `'${join(y.juuri, 'bin/tmux')}' new-session -d -s oma "'${SLEEP}' 60"`) // palvelin syntyy ajon sisällä
  await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'); const ymparistossa = () => readFileSync(`/proc/${y.tmux('list-panes', '-t', `=${y.istunto}:=lisays-1`, '-F', '#{pane_pid}').split('\n')[0]}/environ`, 'utf8')
  assert.doesNotMatch(ymparistossa(), /TIIMI_AJOT/)
  y.tmux('split-window', '-d', '-t', `=${y.istunto}:=lisays-1`, `'${SLEEP}' 60`); y.ok('lopeta', 'lisays-1', '--kylla'); assert.deepEqual(y.ikkunat(), ['lisays-1'])
  assert.match(await y.kaynnista('--ei-jahtia', '1'), /Käynnistetty 2 istuntoa/); assert.deepEqual(y.kokoonpano().map(r => r[0]), ['katselmus', 'lisays-1'])
})

test('uusi tiimi ei käynnisty käyttäjän omaan ikkunaan, jolla on agentin nimi', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'); y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'oma', `'${SLEEP}' 60`)
  y.ok('lopeta', 'lisays-1', '--kylla'); y.tmux('rename-window', '-t', `=${y.istunto}:=oma`, 'lisays-1')
  const ruudut = () => rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}:`, '-F', '#{@tiimi}|#{window_name}|#{pane_pid}')), oma = ruudut(); assert.match(oma.join(), /^\|lisays-1\|\d+$/)
  await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'); assert.ok(ruudut().includes(oma[0])); assert.ok(ruudut().some(r => r.startsWith('lisays-1|'))); assert.equal(y.agentit()['lisays-1'], 'odottaa')
})

test('agentti, jonka käynnistys katkesi ennen ruudun merkitsemistä, ei käynnisty toiseen kertaan', async t => {
  const y = ymparisto(t), elossa = () => y.kutsut().length
  writeFileSync(join(y.juuri, 'katkaise'), 'new-window'); assert.notEqual(y.aja('--ei-liity', '--ei-jahtia', '1').koodi, 0); await odota(() => elossa() === 2, 'molemmat käynnistyvät')
  await y.kaikkiElossa(); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(elossa(), 2)
  // Sama käyttäjän oman ruudun rinnalla.
  y.tmux('split-window', '-d', '-t', `=${y.istunto}:=lisays-1`, `'${SLEEP}' 60`); y.tmux('kill-pane', '-t', y.tmux('list-panes', '-t', `=${y.istunto}:=lisays-1`, '-f', '#{@tiimi}', '-F', '#{pane_id}'))
  writeFileSync(join(y.juuri, 'katkaise'), 'split-window'); assert.notEqual(y.aja('jatka', '--ei-liity').koodi, 0); await odota(() => elossa() === 3, 'lisays-1 palautuu')
  await y.kaikkiElossa(); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(elossa(), 3)
})

test('komento ja agenttilista tunnistavat samat ruudut', async t => {
  const y = ymparisto(t), cwd = toinenRepo(y, 'toinen', 'Muu'); y.ok('--ei-liity', '--ei-katselmusta', '--ei-jahtia', '1', { cwd }); await y.kaynnista('--ei-jahtia', '1')
  const ruudut = () => rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{@tiimi}|#{pane_id}|#{pane_pid}')).map(x => x.split('|'))
  const etsi = (istunto, nimi) => { const [, , id, pid] = ruudut().find(x => x[0] === istunto && x[1] === nimi); return { id, pid } }
  const kats = etsi(y.istunto, 'katselmus'), lis = etsi(y.istunto, 'lisays-1'), vieras = etsi('tiimi-Muu', 'lisays-1')
  const bash = `istunto='${y.istunto}'; tilakansio='${y.tila}'; juuri='${y.repo}'; repo="$(basename "$juuri")"; eval "$(sed -n '/^agentin_ruutu() {/,/^}/p; /^istunnon_nimi() {/,/^}/p; /^on_kaynnissa() {/p; /^tilan_tunnus() {/p; /^AVATTU_AGENTILLE=/p' '${KOMENTO}')"; for n in katselmus lisays-1; do agentin_ruutu $n | awk -v n=$n '{ print n, $2 }'; done; true`
  const node = `import { tiiminIkkunat } from '${OSAT}/agentit.mjs'; for (const [n, p] of [...tiiminIkkunat('${y.istunto}', '${y.tila}')].sort()) if (['katselmus', 'lisays-1'].includes(n)) console.log(n, p)`
  const sama = (kuvaus, ...odotettu) => {
    const o = odotettu.join('\n'), aja = (...a) => execFileSync(...a, { cwd: y.repo, env: y.env, encoding: 'utf8' }).trim()
    assert.equal(aja('bash', ['-c', bash]), o, `tiimi: ${kuvaus}`); assert.equal(aja(process.execPath, ['--input-type=module', '-e', node]), o, `agentit.mjs: ${kuvaus}`)
  }
  const K = `katselmus ${kats.pid}`, L = `lisays-1 ${lis.pid}`, poista = (...m) => { for (const { id } of [kats, lis]) for (const x of m) y.tmux('set-option', '-pu', '-t', id, x) }
  sama('merkitty', K, L)
  y.tmux('split-window', '-d', '-b', '-t', lis.id, `'${SLEEP}' 60`); sama('jaettu ikkuna', K, L)
  y.tmux('join-pane', '-d', '-b', '-s', vieras.id, '-t', lis.id); sama('toisen repon samanniminen agentti samassa ikkunassa', K, L)
  y.tmux('join-pane', '-d', '-s', lis.id, '-t', kats.id); sama('siirretty toiseen ikkunaan', K, L)
  y.tmux('new-session', '-d', '-s', 'oma', '-n', 'lisays-1', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', lis.id, '-t', '=oma:'); sama('siirretty toiseen tmux-istuntoon', K, L)
  poista('@tiimi_tila'); sama('vanha merkintä toisessa tmux-istunnossa', K)
  y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`); y.tmux('break-pane', '-d', '-s', lis.id, '-t', `=${y.istunto}:`, '-n', 'lisays-1'); sama('vanha merkintä', K, L)
  poista('@tiimi'); for (const { id } of [kats, lis]) y.tmux('set-option', '-wu', '-t', id, '@tiimi_ikkuna'); y.tmux('split-window', '-d', '-b', '-t', lis.id, `'${SLEEP}' 60`); sama('vanhan version merkitsemätön ja jaettu', K, L)
  y.tmux('set-option', '-p', '-t', kats.id, '@tiimi', 'katselmus'); sama('väliversion osittain merkitsemä', K, L)
  y.tmux('kill-pane', '-t', lis.id); y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'lisays-1', 'bash', '-c', `'${SLEEP}' 60; exec bash`)
  y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'lisays-1', join(y.juuri, 'bin/claude'), '--session-id', 'oma', '-n', 'koe:oma', '--permission-mode', 'auto', 'x'); sama('käyttäjän ikkunat, joissa ei ole agenttia', K)
})

test('käyttäjän tmux-istunto, jolla on tiimin nimi, ei ole tiimi eikä sulkeudu', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.ok('lopeta', '--kylla')
  y.tmux('new-session', '-d', '-c', y.repo, '-s', y.istunto, '-n', 'lisays-1', `'${SLEEP}' 60`); const ruudut = () => rivit(y.tmux('list-panes', '-a', '-F', '#{@tiimi}|#{pane_pid}')), oma = ruudut(); assert.equal(oma.length, 1)
  assert.match(y.ok('lopeta', '--kylla'), /ei ole käynnissä/); assert.deepEqual(ruudut(), oma)
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 2 istuntoa/); await y.kaikkiElossa(); assert.ok(ruudut().includes(oma[0])); assert.equal(ruudut().length, 3)
  y.ok('lopeta', '--kylla'); y.tmux('new-session', '-d', '-c', y.repo, '-s', y.istunto, '-n', 'oma', `'${SLEEP}' 60`)
  assert.match(await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'), /Käynnistetty 1 istunto/); assert.equal(ruudut().length, 2)
})

test('tiimi, jonka ruudut on suljettu yksitellen, käynnistyy alusta lopeta-komennon jälkeen', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'oma', `'${SLEEP}' 60`)
  for (const n of ['katselmus', 'lisays-1']) y.tmux('kill-window', '-t', `=${y.istunto}:=${n}`)
  assert.match(y.ok('lopeta', '--kylla'), /ei ole käynnissä/); assert.deepEqual(y.ikkunat(), ['oma'])
  assert.match(await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'), /Käynnistetty 1 istunto/); assert.deepEqual(y.ikkunat().sort(), ['lisays-1', 'oma'])
})

test('osittain merkityn vanhan tiimin agentit eivät käynnisty toiseen kertaan', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const ruutu = y.tmux('list-panes', '-t', `=${y.istunto}:=lisays-1`, '-F', '#{pane_id}')
  for (const m of ['@tiimi', '@tiimi_tila']) y.tmux('set-option', '-pu', '-t', ruutu, m)
  y.tmux('set-option', '-wu', '-t', ruutu, '@tiimi_ikkuna'); rmSync(join(y.tila, 'agentit.json'))
  assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(y.kutsut().length, 2)
  assert.equal(y.tmux('show-options', '-pqv', '-t', ruutu, '@tiimi'), 'lisays-1')
})

test('vanhimpien versioiden agentti, joka avattiin ilman bash -c -alkua, ei käynnisty toiseen kertaan', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`)
  y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'lisays-1', '-c', y.repo, `'${join(y.juuri, 'bin/claude')}' --resume ${y.kokoonpano()[1][1]} -n Koe\\ repo.v1:\\ lisays-1 --permission-mode auto jatka ; exec bash`)
  await odota(() => y.kutsut().length === 3, 'vanha agentti'); await y.kaikkiElossa(); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(y.kutsut().length, 3)
  y.ok('lopeta', '--kylla'); assert.equal(y.tmux('list-panes', '-a'), '')
})

test('ilman tmuxia luettu /clear säilyy, kun agentti kaatuu', async t => {
  const y = ymparisto(t); y.ok('--ei-liity', '--ei-jahtia', '1'); await odota(() => y.kutsut().length === 2, 'käynnistyminen'); rmSync(join(y.tila, 'agentit.json'), { force: true })
  const ilman = f => { renameSync(join(y.juuri, 'tmux.sock'), join(y.juuri, 'tallessa')); try { return f() } finally { renameSync(join(y.juuri, 'tallessa'), join(y.juuri, 'tmux.sock')) } }
  const sid = () => ilman(() => JSON.parse(y.ok('agentit', '--json'))).agentit.find(a => a.nimi === 'lisays-1').sid
  await odota(() => sid() === y.kokoonpano()[1][1], 'ensimmäinen luku'); y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/clear uusi-sid', 'Enter'); await odota(() => sid() === 'uusi-sid', 'uusi keskustelu')
  appendFileSync(join(y.koti, '.claude/projects/p/uusi-sid.jsonl'), '{"type":"assistant"}\n')
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, 'sulje', 'Enter'); await nuku(300); y.ok('jatka', '--ei-liity'); await odota(() => y.kutsut().length === 3, 'palautus')
  assert.equal(valinta(y.kutsut().at(-1), '--resume'), 'uusi-sid')
})

test('käyttäjän komennolla avaama Claude ei vie agentin keskustelua, vaikka tmuxiin ei pääse', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano(); for (const n of ['katselmus', 'lisays-1']) await y.sulje(n)
  y.tmux('kill-server'); rmSync(join(y.juuri, 'tmux.sock'), { force: true }); rmSync(join(y.tila, 'agentit.json'))
  const oma = spawn('bash', ['-c', `'${join(y.juuri, 'bin/claude')}' --resume ${alussa[1][1]} -n muu; exec bash`], { cwd: y.repo, env: y.env, stdio: ['pipe', 'ignore', 'ignore'] }); t.after(() => oma.kill())
  const sid = () => JSON.parse(y.ok('agentit', '--json')).agentit.find(a => a.nimi === 'lisays-1')
  await odota(() => sid().arvattu, 'oma Claude näkyy'); oma.stdin.write('/clear oma-sid\n'); await odota(() => existsSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl')), 'oma keskustelu'); appendFileSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl'), '{"type":"assistant"}\n'); y.agentit(); y.agentit()
  oma.stdin.end('sulje\n'); await new Promise(r => oma.on('close', r)); y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.deepEqual(y.kokoonpano(), alussa)
})

test('käyttäjän suoraan tmuxiin avaama Claude ei vie agentin keskustelua, kun tila luetaan ilman tmuxia', async t => {
  const y = ymparisto(t); y.ok('--ei-liity', '--ei-jahtia', '1'); await odota(() => y.kutsut().length === 2, 'käynnistyminen'); const alussa = y.kokoonpano()
  y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`); await nuku(300); rmSync(join(y.tila, 'agentit.json'), { force: true })
  // Tmux-palvelimen komentorivi on tiimin ensimmäinen käynnistyskomento: sen lapsi ei silti ole agentti.
  y.tmux('new-window', '-d', '-n', 'oma', '-c', y.repo, join(y.juuri, 'bin/claude'), '--resume', alussa[1][1], '-n', 'muu')
  const ilman = f => { renameSync(join(y.juuri, 'tmux.sock'), join(y.juuri, 'tallessa')); try { return f() } finally { renameSync(join(y.juuri, 'tallessa'), join(y.juuri, 'tmux.sock')) } }
  const lue = () => ilman(() => JSON.parse(y.ok('agentit', '--json'))).agentit.find(a => a.nimi === 'lisays-1')
  await odota(() => lue().tila === 'odottaa', 'oma Claude näkyy'); y.tmux('send-keys', '-t', `=${y.istunto}:=oma`, '/clear oma-sid', 'Enter')
  await odota(() => existsSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl')), 'oma keskustelu'); appendFileSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl'), '{"type":"assistant"}\n'); lue(); lue()
  y.tmux('send-keys', '-t', `=${y.istunto}:=oma`, 'sulje', 'Enter'); await nuku(300); y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.deepEqual(y.kokoonpano(), alussa)
})

for (const [kuvaus, ...komento] of [['komentorivi', 'bash --norc'], ['oma Claude', 'sh', '-c', 'exec claude --session-id oma -n koe:oma --permission-mode auto x'], ['ohjelma, jonka jälkeen jää komentorivi', 'bash', '-c', `'${SLEEP}' 60; exec bash`]]) test(`käyttäjän samanniminen ikkuna (${kuvaus}) säilyy, vaikka agenttien ruudut on suljettu`, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'oma', ...komento)
  for (const n of ['katselmus', 'lisays-1']) y.tmux('kill-window', '-t', `=${y.istunto}:=${n}`)
  y.tmux('rename-window', '-t', `=${y.istunto}:=oma`, 'lisays-1'); const ruudut = () => rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}:`, '-F', '#{@tiimi}|#{pane_pid}')), oma = ruudut(); assert.equal(oma.length, 1)
  y.ok('lopeta', '--kylla'); assert.deepEqual(ruudut(), oma)
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 2 istuntoa/); await y.kaikkiElossa(); assert.ok(ruudut().includes(oma[0])); assert.equal(ruudut().length, 3)
  y.ok('lopeta', 'lisays-1', '--kylla'); assert.ok(ruudut().includes(oma[0]))
  const r = y.aja('lopeta', 'lisays-1', '--kylla'); assert.equal(r.koodi, 1); assert.match(r.virhe, /lisays-1 on oma ikkunasi/); assert.ok(ruudut().includes(oma[0]))
})

test('jatka ja lopeta eivät koske käyttäjän ikkunaan, jolla on agentin nimi', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`); y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'lisays-1', `'${SLEEP}' 60`)
  const ruudut = () => rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}:`, '-F', '#{@tiimi}|#{window_name}|#{pane_pid}')), oma = ruudut().find(r => r.startsWith('|lisays-1|')); assert.ok(oma)
  assert.equal(y.agentit()['lisays-1'], 'kaatunut'); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 jatkaa keskustelua/); await y.kaikkiElossa(); assert.ok(ruudut().includes(oma))
  y.ok('lopeta', 'lisays-1', '--kylla'); assert.ok(ruudut().includes(oma)); assert.equal(ruudut().length, 2)
})

test('uusi tehtävä ei käynnistä roolia toiseen kertaan, jos sen ruutua ei löydy', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano(), ruutu = y.tmux('list-panes', '-t', `=${y.istunto}:=katselmus`, '-F', '#{pane_id}')
  // Vanhan version merkintä, ja ruutu siirretty toiseen tmux-istuntoon.
  y.tmux('set-option', '-pu', '-t', ruutu, '@tiimi_tila'); y.tmux('new-session', '-d', '-s', 'oma', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', ruutu, '-t', '=oma:')
  assert.match(y.ok('--ei-liity', '--katselmus', 'uusi'), /katselmus on elossa \(prosessi \d+\)/); assert.deepEqual(y.kokoonpano(), alussa); assert.equal(y.kutsut().length, 2)
})

test('palautettu agentti näkyy elossa, vaikka tmuxiin ei heti pääse', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.agentit(); await y.sulje('lisays-1'); y.ok('jatka', '--ei-liity')
  // Tilaa ei ole luettu tmuxin kanssa palautuksen jälkeen.
  renameSync(join(y.juuri, 'tmux.sock'), join(y.juuri, 'tallessa'))
  try { await y.kaikkiElossa() } finally { renameSync(join(y.juuri, 'tallessa'), join(y.juuri, 'tmux.sock')) }
})

test('jatka odottaa agenttia, joka on vasta sulkeutumassa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); y.agentit(); y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`)
  const p = spawn(SLEEP, ['0.6']), hetki = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' ')[19], muistio = join(y.tila, 'agentit.json')
  vaihda(muistio, JSON.stringify({ ...JSON.parse(readFileSync(muistio, 'utf8')), prosessit: { 'lisays-1': { [y.kokoonpano()[0][1]]: { pid: p.pid, hetki } } } }))
  const l = y.taustalle('jatka', '--ei-liity'); assert.match((await l.loppu).ulos, /lisays-1 jatkaa keskustelua/); await y.kaikkiElossa()
})

test('toisen repon agentti ei korvaa omaa, vaikka se olisi siirretty tämän tiimin ikkunaan', async t => {
  const y = ymparisto(t), cwd = toinenRepo(y, 'toinen', 'Muu'); y.ok('--ei-liity', '--ei-katselmusta', '--ei-jahtia', '1', { cwd }); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano()
  const ruudut = () => rivit(y.tmux('list-panes', '-a', '-F', '#{@tiimi} #{session_name} #{pane_id}')), vieras = ruudut().find(r => r.startsWith('lisays-1 tiimi-Muu ')).split(' ').at(-1)
  y.tmux('new-session', '-d', '-s', 'pito', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', vieras, '-t', `=${y.istunto}:=katselmus`)
  y.agentit(); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.deepEqual(y.kokoonpano(), alussa)
  y.ok('lopeta', 'lisays-1', '--kylla'); assert.deepEqual(ruudut().filter(r => r.startsWith('lisays-1 ')).map(r => r.split(' ').at(-1)), [vieras])
})

test('jatka ei käynnistä toista kappaletta agentista, joka on elossa mutta jonka ruutua ei löydy', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const kutsuja = y.kutsut().length
  // Palvelimen liitäntä katoaa, ja agentit jäävät eloon. Tilaa ei ole ehditty lukea.
  rmSync(join(y.tila, 'agentit.json'))
  renameSync(join(y.juuri, 'tmux.sock'), join(y.juuri, 'tallessa')); const r = y.ok('jatka', '--ei-liity'); renameSync(join(y.juuri, 'tallessa'), join(y.juuri, 'tmux.sock'))
  assert.match(r, /katselmus on elossa \(prosessi \d+\)[^]*lisays-1 on elossa/); assert.equal(y.kutsut().length, kutsuja); assert.deepEqual(Object.values(y.agentit()), ['odottaa', 'odottaa'])
})

test('avaa näyttää agentin siitä ikkunasta, johon sen ruutu on siirretty', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1')
  const id = rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}`, '-F', '#{@tiimi} #{pane_id}')).find(r => r.startsWith('katselmus ')).split(' ')[1]
  y.tmux('join-pane', '-d', '-s', id, '-t', `=${y.istunto}:=lisays-1`)
  const l = spawn('script', ['-qec', `stty cols 80 rows 14; '${KOMENTO}' avaa katselmus`, '/dev/null'], { cwd: y.repo, env: y.env }); l.stdin.on('error', () => {}); t.after(() => { l.kill() })
  // Kirjoitettu teksti menee avatulle agentille eikä samassa ikkunassa olevalle toiselle. Sama koskee ikkunan omaa agenttia.
  await odota(() => rivit(y.tmux('list-sessions', '-F', '#{session_name} #{session_attached} #{window_name} #{pane_id}')).some(r => r.includes('-katselu-') && r.endsWith(` 1 lisays-1 ${id}`)), 'katselu aukeaa')
  const omaId = rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}`, '-F', '#{@tiimi} #{pane_id}')).find(r => r.startsWith('lisays-1 ')).split(' ')[1]
  const l2 = spawn('script', ['-qec', `stty cols 80 rows 14; '${KOMENTO}' avaa lisays-1`, '/dev/null'], { cwd: y.repo, env: y.env }); l2.stdin.on('error', () => {}); t.after(() => { l2.kill() })
  await odota(() => rivit(y.tmux('list-sessions', '-F', '#{session_name} #{session_attached} #{window_name} #{pane_id}')).some(r => r.includes('-katselu-') && r.endsWith(` 1 lisays-1 ${omaId}`)), 'ikkunan oma agentti valitaan')
})

test('käyttäjän oma ruutu ei näy agenttina, kun agentin ruutu on suljettu', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1')
  const ikkuna = `=${y.istunto}:=lisays-1`, ruudut = () => rivit(y.tmux('list-panes', '-t', ikkuna, '-F', '#{pane_id} #{pane_pid}')), [agentti] = ruudut()
  y.tmux('split-window', '-d', '-t', ikkuna, `'${SLEEP}' 60; true`); y.tmux('kill-pane', '-t', agentti.split(' ')[0]); const [oma] = ruudut()
  await odota(() => y.agentit()['lisays-1'] === 'kaatunut', 'agentti näkyy kaatuneena')
  assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 jatkaa keskustelua/); await y.kaikkiElossa()
  assert.equal(ruudut().length, 2); assert.ok(ruudut().includes(oma)); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/)
})

test('toiseen tmux-istuntoon siirretty agentti ei käynnisty toiseen kertaan ja sulkeutuu tiimin mukana', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano(), kutsuja = y.kutsut().length
  const ruudut = () => rivit(y.tmux('list-panes', '-a', '-F', '#{@tiimi} #{session_name} #{pane_pid}'))
  y.tmux('new-session', '-d', '-s', 'muu', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', `=${y.istunto}:=lisays-1`, '-t', '=muu:')
  assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(y.kutsut().length, kutsuja)
  assert.match(y.aja('avaa', 'lisays-1').virhe, /lisays-1 on siirretty toiseen tmux-istuntoon: muu/)
  assert.match(y.ok('tila'), /^lisays-1 \(toisessa tmux-istunnossa\)$/m)
  // tiimi katso näyttää avaamisen syyn: komennon oma tuloste jää näkymän alle.
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' katso`); const kuva = () => y.tmux('capture-pane', '-p', '-t', '=oma:')
  await odota(() => kuva().includes('q lopeta'), 'näkymä'); y.tmux('send-keys', '-t', '=oma:', 'Down', 'Down', 'Down', 'a')
  await odota(() => /^lisays-1 on siirretty toiseen tmux-istuntoon: muu$/m.test(kuva()), 'syy'); y.tmux('kill-session', '-t', '=oma')
  // Tiimin oma istunto on poissa: uusi tiimi ei aloita elossa olevan agentin rinnalla.
  y.tmux('kill-session', '-t', `=${y.istunto}`); const r = y.aja('--ei-liity'); assert.equal(r.koodi, 1); assert.match(r.virhe, /toisessa tmux-istunnossa: lisays-1/); assert.deepEqual(y.kokoonpano(), alussa)
  assert.match(y.ok('jatka', '--ei-liity'), /katselmus jatkaa[^]*lisays-1 on käynnissä/); await y.kaikkiElossa()
  assert.match(y.ok('lopeta', '--kylla'), /lisays-1 \(toisessa tmux-istunnossa\)/); assert.deepEqual(ruudut().map(x => x.split(' ').slice(0, 2)), [['', 'muu']])
})

test('siirretyn agentin katselu sulkeutuu agentin mukana', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1')
  const id = rivit(y.tmux('list-panes', '-t', `=${y.istunto}:=katselmus`, '-F', '#{pane_id}'))[0]; y.tmux('join-pane', '-d', '-s', id, '-t', `=${y.istunto}:=lisays-1`)
  y.tmux('new-session', '-d', '-s', 'koe', '-x', '80', '-y', '24', '-c', y.repo, `'${KOMENTO}' avaa katselmus; '${SLEEP}' 60`)
  const katselu = () => rivit(y.tmux('list-sessions', '-F', '#{session_name}')).find(n => n.includes('-katselu-'))
  await odota(() => katselu() && y.tmux('display-message', '-p', '-t', `=${katselu()}:`, '#{pane_id} #{session_attached}') === `${id} 1`, 'siirretty agentti näkyy')
  // Katselu sulkeutuu agentin mukana: muuten katsojan teksti menisi toiselle agentille.
  y.ok('lopeta', 'katselmus', '--kylla'); assert.equal(katselu(), undefined); assert.deepEqual(y.agentit(), { 'lisays-1': 'odottaa' })
  // Toisen agentin ikkunassa oleva agentti jää katsojalle, kun ikkunan oma agentti suljetaan.
  y.ok('--katselmus', 'uusi', '--ei-liity'); const uusi = rivit(y.tmux('list-panes', '-t', `=${y.istunto}:=katselmus`, '-F', '#{pane_id}'))[0]; y.tmux('join-pane', '-d', '-s', uusi, '-t', `=${y.istunto}:=lisays-1`)
  y.tmux('kill-session', '-t', '=koe'); y.tmux('new-session', '-d', '-s', 'koe', '-x', '80', '-y', '24', '-c', y.repo, `'${KOMENTO}' avaa katselmus; '${SLEEP}' 60`)
  await odota(() => katselu() && y.tmux('display-message', '-p', '-t', `=${katselu()}:`, '#{pane_id} #{session_attached}') === `${uusi} 1`, 'uusi katselu'); y.ok('lopeta', 'lisays-1', '--kylla'); assert.ok(katselu())
})

test('liian matala käyttäjän ruutu ei estä agenttien palauttamista', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const ikkuna = `=${y.istunto}:=katselmus`
  const [agentti] = rivit(y.tmux('list-panes', '-t', ikkuna, '-F', '#{pane_id}')); y.tmux('split-window', '-d', '-t', ikkuna, `'${SLEEP}' 60`); y.tmux('split-window', '-t', ikkuna, `'${SLEEP}' 60`)
  y.tmux('resize-pane', '-t', ikkuna, '-y', '1'); y.tmux('kill-pane', '-t', agentti); y.tmux('resize-pane', '-t', ikkuna, '-y', '1'); await y.sulje('lisays-1')
  assert.match(y.ok('jatka', '--ei-liity'), /Käynnistetty uudelleen 2 istuntoa/); await y.kaikkiElossa()
})

test('lopeta <nimi> jättää käyttäjän oman ruudun, ja vanhan version ruudut merkitään ennen siirtoja', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const ruudut = () => rivit(y.tmux('list-panes', '-s', '-t', `=${y.istunto}`, '-F', '#{@tiimi} #{pane_id}'))
  for (const r of ruudut()) { const id = r.split(' ')[1]; for (const m of ['@tiimi', '@tiimi_tila']) y.tmux('set-option', '-pu', '-t', id, m); y.tmux('set-option', '-wu', '-t', id, '@tiimi_ikkuna') }
  y.ok('jatka', '--ei-liity'); assert.deepEqual(ruudut().map(r => r.split(' ')[0]), ['katselmus', 'lisays-1'])
  y.tmux('split-window', '-d', '-t', `=${y.istunto}:=lisays-1`, `'${SLEEP}' 60`); const oma = ruudut().find(r => r.startsWith(' ')); assert.ok(oma)
  y.ok('lopeta', 'lisays-1', '--kylla'); assert.deepEqual(ruudut().map(r => r.split(' ')[0]), ['katselmus', '']); assert.ok(ruudut().includes(oma))
})

test('jatka palauttaa agentin oman keskustelun, vaikka käyttäjä kävi sen ruudussa omalla Claudellaan', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); const alussa = y.kokoonpano(), ruutu = `=${y.istunto}:=lisays-1`; await y.sulje('lisays-1')
  y.tmux('send-keys', '-t', ruutu, 'exec bash -l', 'Enter'); await nuku(300) // ei ole agentin käynnistyskomento, vaikka komentorivillä on valinta
  y.tmux('send-keys', '-t', ruutu, `'${join(y.juuri, 'bin/claude')}' --session-id oma-sid -n muu`, 'Enter'); await odota(() => existsSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl')), 'oma Claude')
  assert.match(y.ok('agentit'), /lisays-1 +odottaa sinua: sulje ruudun toinen Claude/); y.tmux('send-keys', '-t', ruutu, 'sulje', 'Enter'); await nuku(300); y.agentit()
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.equal(valinta(y.kutsut().at(-1), '--resume'), alussa[0][1]); assert.deepEqual(y.kokoonpano(), alussa)
})

test('sulkeutunut agentti saa uuden tehtävän, vaikka sen ikkuna on auki', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '--katselmus', 'vanha'); await y.sulje('katselmus')
  assert.match(y.ok('--katselmus', 'uusi tehtävä', '--ei-liity'), /katselmus käynnistyy/); await y.kaikkiElossa()
  assert.equal(y.kutsut().at(-1).at(-1), '/katselmus uusi tehtävä'); assert.equal(y.ikkunat().filter(n => n === 'katselmus').length, 1)
  assert.match(y.ok('--katselmus', 'kolmas', '--ei-liity'), /katselmus on jo käynnissä/)
})

test('epäonnistunut käynnistys ei hävitä edellisen tiimin kokoonpanoa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano(); y.ok('lopeta', '--kylla')
  const ohjelma = () => readFileSync(join(y.tila, 'ohjelma'), 'utf8'), ennen = ohjelma()
  for (const kt of [0, 32]) { // myös silloin, kun pienet tiedostot vielä mahtuvat
    const r = levyTaynna(y, kt, '--ei-liity'); assert.notEqual(r.status, 0); assert.match(r.stderr, /levy on täynnä/); assert.deepEqual(y.kokoonpano(), alussa); assert.equal(ohjelma(), ennen) // ilman ohjelmaa Gemini-tiimi jatkuisi Claudella
  }
})

test('jaettu ikkuna: jatka ei sulje työssä olevaa agenttia eikä käyttäjän omaa ruutua', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1')
  const ikkuna = `=${y.istunto}:=lisays-1`, ruudut = () => rivit(y.tmux('list-panes', '-t', ikkuna, '-F', '#{pane_id} #{pane_pid}')), [agentti] = ruudut()
  y.tmux('split-window', '-t', ikkuna, '/bin/bash --norc'); assert.equal(ruudut().length, 2)
  assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(ruudut()[0], agentti)
  // Agentti päättyy, kun käyttäjän ruudussa on ohjelma käynnissä.
  y.tmux('send-keys', '-t', ikkuna, `'${SLEEP}' 60`, 'Enter'); y.tmux('send-keys', '-t', agentti.split(' ')[0], 'sulje', 'Enter')
  await odota(() => y.agentit()['lisays-1'] === 'kaatunut', 'agentti päättyy')
  const oma = ruudut()[1]; assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 jatkaa keskustelua/); await y.kaikkiElossa(); assert.equal(ruudut()[1], oma)
})

test('viesti sulkeutuneelle agentille jää jonoon eikä mene komentotulkille', async t => {
  const y = ymparisto(t); writeFileSync(join(y.koti, '.bashrc'), "PS1='> '\n"); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); await y.sulje('lisays-1')
  writeFileSync(join(y.tila, 'ohjelma'), 'gemini\n') // viestit ovat Gemini-tiimissä
  await odota(() => /^> *$/m.test(y.tmux('capture-pane', '-p', '-t', `=${y.istunto}:=lisays-1`)), 'komentorivi')
  assert.match(y.ok('viesti', 'lisays-1', 'rivi\ntouch ajettu\n'), /Viesti jonossa: istunto lisays-1 ei ole käynnissä/)
  await nuku(300); assert.equal(existsSync(join(y.repo, 'ajettu')), false)
})

test('lopeta <ikkuna> sulkee yhden agentin, eikä jatka palauta sitä', async t => {
  const y = ymparisto(t); await y.kaynnista('2')
  y.tmux('new-session', '-d', '-s', `${y.istunto}-katselu-1`, '-t', `=${y.istunto}`) // katselu ei saa pitää ikkunaa hengissä
  const ennen = y.kokoonpano()
  assert.match(y.ok('lopeta', 'lisays-1', { syote: 'e\n' }), /Ei suljettu/); assert.match(y.ok('lopeta', 'lisays-1'), /Ei suljettu/) // ei vastausta
  for (const vika of [['lisays'], ['lisays-.'], ['--outo'], ['bugijahti', 'katselmus']]) assert.equal(y.aja('lopeta', ...vika, '--kylla').koodi, 1, vika.join(' '))
  assert.match(y.aja('lopeta', 'lisays', '--kylla').virhe, /istuntoa ei ole: lisays\. Istunnot: katselmus bugijahti lisays-1 lisays-2/)
  assert.equal(y.ikkunat().length, 4); assert.deepEqual(y.kokoonpano(), ennen)

  assert.match(y.ok('lopeta', 'lisays-1', { syote: 'k\n' }), /Suljettu ja poistettu kokoonpanosta: lisays-1/)
  assert.match(y.ok('lopeta', '--kylla', 'Koe repo.v1: bugijahti'), /kokoonpanosta: bugijahti/) // myös istunnon koko nimi kelpaa
  assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-2']); assert.deepEqual(y.kokoonpano(), [ennen[0], ennen[3]])
  assert.deepEqual(y.agentit(), { katselmus: 'odottaa', 'lisays-2': 'odottaa' })
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 0 istuntoa/); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-2'])

  await y.kaynnista('--jahti', 'Uusi') // saman roolin saa takaisin uutena istuntona
  assert.deepEqual(y.ikkunat().sort(), ['bugijahti', 'katselmus', 'lisays-2']); assert.notEqual(y.kokoonpano()[2][1], ennen[1][1])
})

test('lopeta <ikkuna>: kaatunut agentti, suljettu tiimi ja viimeinen ikkuna', async t => {
  const y = ymparisto(t); assert.match(y.aja('lopeta', 'katselmus', '--kylla').virhe, /istuntoa ei ole: katselmus/) // tiimiä ei ole ollut
  await y.kaynnista('1')
  await y.sulje('bugijahti'); y.ok('lopeta', 'bugijahti', '--kylla'); assert.deepEqual(y.agentit(), { katselmus: 'odottaa', 'lisays-1': 'odottaa' })
  y.ok('lopeta', '--kylla'); y.ok('lopeta', 'lisays-1', '--kylla') // suljetusta tiimistä poistuu vain kokoonpanon rivi
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 1 istunto /); await y.kaikkiElossa(); assert.deepEqual(y.ikkunat(), ['katselmus'])
  y.ok('lopeta', 'katselmus', '--kylla'); assert.equal(y.tmux('list-sessions'), ''); assert.deepEqual(y.agentit(), {})
  assert.equal(y.aja('jatka', '--ei-liity').koodi, 1); assert.match(y.ok('lopeta', '--kylla'), /ei ole käynnissä/)
})

test('yhtaikaiset lisäykset saavat kukin oman nimen, ja yhtaikaiset samat roolit vain yhden istunnon', async t => {
  const y = ymparisto(t); await y.kaynnista('0', '--ei-jahtia')
  const ajot = [...['A', 'B', 'C', 'D'].map(x => ['--lisays', x]), ['--jahti', 'X'], ['--jahti', 'Y']].map(a => y.taustalle('--ei-liity', ...a))
  for (const r of await Promise.all(ajot.map(l => l.loppu))) assert.equal(r.koodi, 0, r.ulos)
  const nimet = ['bugijahti', 'katselmus', 'lisays-1', 'lisays-2', 'lisays-3', 'lisays-4']
  assert.deepEqual(y.ikkunat().sort(), nimet); assert.deepEqual(y.kokoonpano().map(r => r[0]).sort(), nimet)
  assert.deepEqual(y.kokoonpano().map(r => r[3]).filter(k => k.startsWith('/lisays')).sort(), ['/lisays A', '/lisays B', '/lisays C', '/lisays D'])
})

test('lopeta <ikkuna> odottaa kesken olevaa jatkamista, eikä istunto jää auki', async t => {
  const y = ymparisto(t); await y.kaynnista('6'); y.ok('lopeta', '--kylla')
  const jatko = y.taustalle('jatka', '--ei-liity'); await odota(() => y.ikkunat().length >= 2, 'jatkaminen alkaa')
  y.ok('lopeta', 'lisays-6', '--kylla'); assert.equal((await jatko.loppu).koodi, 0)
  assert.ok(!y.ikkunat().includes('lisays-6')); assert.deepEqual(y.ikkunat(), y.kokoonpano().map(r => r[0]))
  for (const r of await Promise.all([1, 2, 3].map(() => y.taustalle('lopeta', '--kylla').loppu))) assert.equal(r.koodi, 0, r.ulos)
})

test('lopeta <ikkuna> kertoo istunnolle jääneistä lukoista mutta ei vapauta niitä', async t => {
  const y = ymparisto(t), nimi = 'Koe repo.v1: lisays-1'; await y.kaynnista('1')
  y.ok('vuoro', 'ota', nimi); y.ok('selain', 'ota', nimi)
  assert.doesNotMatch(y.ok('lopeta', 'bugijahti', '--kylla'), /Huom/)
  assert.match(y.ok('lopeta', 'lisays-1', '--kylla'), /merge-vuoro jäi[^\n]*tiimi vuoro vapauta "Koe repo\.v1: lisays-1"\nHuom: selaimen lukko jäi/)
  assert.match(y.ok('vuoro', 'tila'), /lisays-1/); y.ok('vuoro', 'vapauta', nimi); y.ok('selain', 'vapauta', nimi)
})

test('lopeta <ikkuna> päättää sen katselun eikä vaihda katselijaa toiseen agenttiin', async t => {
  const y = ymparisto(t); await y.kaynnista('1'); y.tmux('set-option', '-g', 'detach-on-destroy', 'off') // käyttäjän oma asetus
  const katselut = () => rivit(y.tmux('list-sessions', '-F', '#{session_attached} #{window_name} #{session_name}')).filter(r => r.includes('-katselu-')).map(r => r.split(' ').slice(0, 2).join(' ')).sort()
  // script antaa katselijalle oikean päätteen
  const katso = nimi => {
    const l = spawn('script', ['-qec', `stty cols 80 rows 14; '${KOMENTO}' avaa ${nimi}`, '/dev/null'], { cwd: y.repo, env: y.env })
    let ulos = ''; l.stdout.on('data', d => { ulos += d }); l.stdin.on('error', () => {})
    l.loppu = new Promise(r => l.on('close', koodi => r({ koodi, ulos }))); t.after(() => { l.kill() }); return l
  }
  const suljettava = katso(`'Koe repo.v1: lisays-1'`); katso('katselmus')
  await odota(() => katselut().join() === '1 katselmus,1 lisays-1', 'katselut aukeavat')
  y.ok('lopeta', 'lisays-1', '--kylla')
  const r = await Promise.race([suljettava.loppu, nuku(5000)]); assert.ok(r, 'katselu ei päättynyt')
  assert.equal(r.koodi, 0); assert.match(r.ulos, /lisays-1 suljettiin\./); assert.deepEqual(katselut(), ['1 katselmus']) // muut katselut jatkuvat
})

test('tiimi katso: suljetun agentin raportti jää auki, ja tilana on suljettu', async t => {
  const y = ymparisto(t); await y.kaynnista('1')
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' katso`)
  const ruutu = teksti => odota(() => y.tmux('capture-pane', '-p', '-t', '=oma:').split('\n').some(r => teksti.test(r)), String(teksti))
  await ruutu(/lisays-1/); y.tmux('send-keys', '-t', '=oma:', 'Down', 'Down', 'Enter'); await ruutu(/^lisays-1 {2}○ odottaa/)
  y.ok('lopeta', 'lisays-1', '--kylla'); await ruutu(/^lisays-1 {2}- suljettu/)
})

test('tiimi katso: avoin raportti seuraa istuntoa, kun /clear vaihtaa sen tunnisteen', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1')
  const loki = (sid, teksti) => vaihda(join(y.koti, `.claude/projects/p/${sid}.jsonl`), [{ type: 'assistant', uuid: sid, timestamp: '2026-01-01T10:00:00Z', message: { id: sid, content: [{ type: 'text', text: teksti }] } }, { type: 'system', subtype: 'turn_duration', timestamp: '2026-01-01T10:00:00Z' }].map(o => `${JSON.stringify(o)}\n`).join(''))
  loki(y.kokoonpano()[0][1], 'Vanha raportti')
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' katso`)
  const ruutu = teksti => odota(() => y.tmux('capture-pane', '-p', '-t', '=oma:').includes(teksti), teksti)
  await ruutu('lisays-1'); y.tmux('send-keys', '-t', '=oma:', 'Enter'); await ruutu('Vanha raportti')
  loki('uusi-sid', 'Uusi raportti')
  const kansio = join(y.koti, '.claude/sessions'), [tiedosto] = readdirSync(kansio).filter(f => f.endsWith('.json')), s = JSON.parse(readFileSync(join(kansio, tiedosto), 'utf8'))
  vaihda(join(kansio, tiedosto), JSON.stringify({ ...s, sessionId: 'uusi-sid' })); await ruutu('Uusi raportti')
  // Lukuvirhe näkyy vain niin kauan kuin se kestää, ja syy on yhdellä rivillä.
  const polku = join(y.koti, '.claude/projects/p/uusi-sid.jsonl'); rmSync(polku); mkdirSync(polku); await ruutu('Lokia ei voitu lukea: EISDIR')
  const r = y.aja('lue', 'uusi-sid'); assert.equal(r.koodi, 1); assert.match(r.virhe, /^EISDIR[^\n]*\n$/)
  rmSync(polku, { recursive: true }); loki('uusi-sid', 'Uusi raportti'); await odota(() => !y.tmux('capture-pane', '-p', '-t', '=oma:').includes('Lokia ei voitu lukea'), 'virhe poistuu')
  y.ok('lopeta', '--kylla'); await ruutu('suljettu'); await ruutu('Uusi raportti') // sulkeminen ei palauta vanhaa keskustelua
})

test('tiimi katso: hoitunut asia poistuu ilmoitusriviltä, muut jäävät', async t => {
  const y = ymparisto(t); y.ok('paatos', 'lista'); mkdirSync(y.tila, { recursive: true }); writeFileSync(join(y.tila, 'kokoonpano.tsv'), 'lisays-1\t-\tauto\t/lisays\n')
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' katso`)
  const rivi = () => rivit(y.tmux('capture-pane', '-p', '-t', '=oma:')).at(-2) ?? '', kysy = (...k) => vaihda(join(y.tila, 'paatokset.tsv'), k.map((x, i) => `${i + 1}\ta\t${x}\n`).join(''))
  await odota(() => y.tmux('capture-pane', '-p', '-t', '=oma:').includes('q lopeta'), 'näkymä'); kysy('Yksi?', 'Kaksi?')
  await odota(() => /^\(2\) .*Kaksi\?$/.test(rivi()), 'kaksi kysymystä'); kysy('Yksi?'); await odota(() => /^uusi kysymys.*Yksi\?$/.test(rivi()), 'toinen jää')
  kysy(); await odota(() => !/kysymys/.test(rivi()), 'rivi tyhjenee')
})

test('tiimi katso: avoin raportti säilyy, kun Gemini-istunto aloitetaan alusta eikä sillä ole vielä tunnistetta', async t => {
  const y = ymparisto(t), agy = join(y.juuri, 'agy'), lokit = join(agy, 'brain/sid-1/.system_generated/logs'), kirjaa = s => vaihda(join(y.tila, 'gemini/lisays-1.json'), JSON.stringify({ kaynnistetty: Date.now(), ...s }))
  mkdirSync(lokit, { recursive: true }); mkdirSync(join(y.tila, 'gemini'), { recursive: true }); writeFileSync(join(y.tila, 'ohjelma'), 'gemini\n'); writeFileSync(join(y.tila, 'kokoonpano.tsv'), 'lisays-1\t-\tauto\t/lisays\n')
  writeFileSync(join(lokit, 'transcript.jsonl'), `${JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-01-01T10:00:00Z', step_index: 1, content: 'Vanha raportti' })}\n`); kirjaa({ sid: 'sid-1', pid: process.pid, tila: 'idle' })
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `TIIMI_GEMINI_KOTI='${agy}' '${KOMENTO}' katso`)
  const kuva = () => y.tmux('capture-pane', '-p', '-t', '=oma:'), ruutu = teksti => odota(() => kuva().includes(teksti), teksti)
  await ruutu('lisays-1'); y.tmux('send-keys', '-t', '=oma:', 'Enter'); await ruutu('Vanha raportti'); await ruutu('odottaa')
  kirjaa({}); await odota(() => !kuva().includes('odottaa'), 'tila vaihtuu'); assert.match(kuva(), /Vanha raportti/); assert.doesNotMatch(kuva(), /Lokia ei voitu lukea/)
})

test('uusi samanniminen istunto ei peri edellisen lukkoja, mutta jatkettu pitää omansa', async t => {
  const y = ymparisto(t), nimi = 'Koe repo.v1: lisays-1'; await y.kaynnista('1')
  y.ok('vuoro', 'ota', nimi); y.ok('selain', 'ota', nimi)
  await y.sulje('lisays-1'); y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); y.ok('vuoro', 'ota', nimi) // sama istunto jatkuu
  y.ok('lopeta', 'lisays-1', '--kylla')
  const ulos = await y.kaynnista('--lisays', 'Uusi'); assert.deepEqual(y.kokoonpano().map(k => k[0]), ['katselmus', 'bugijahti', 'lisays-1'])
  for (const lukko of ['vuoro', 'selain']) {
    assert.match(ulos, new RegExp(`Huom: ${lukko}-lukko jäi aiemmalle istunnolle`))
    for (const teko of ['ota', 'vapauta']) assert.equal(y.aja(lukko, teko, nimi).koodi, 1, `${lukko} ${teko}`)
    y.ok(lukko, 'vapauta', `${nimi} (aiempi istunto)`); y.ok(lukko, 'ota', nimi)
  }
})

test('lopeta kysyy ensin ja sulkee myös katselut', async t => {
  const y = ymparisto(t); assert.match(y.ok('lopeta'), /ei ole käynnissä/)
  await y.kaynnista('--ei-jahtia', '0'); y.tmux('new-session', '-d', '-s', `${y.istunto}-katselu-1`, '-t', `=${y.istunto}`)
  assert.match(y.ok('lopeta', { syote: 'e\n' }), /Ei suljettu/); assert.deepEqual(y.ikkunat(), ['katselmus'])
  assert.match(y.ok('lopeta', { syote: 'k\n' }), /Suljettu/); assert.equal(y.tmux('list-sessions'), '')
})

test('ohje mahtuu 80 merkin terminaaliin', () => {
  const ohje = execFileSync(new URL('../bin/tiimi', import.meta.url).pathname, ['--apua'], { encoding: 'utf8' })
  assert.deepEqual(ohje.split('\n').filter(r => [...r].length > 80), [])
})
