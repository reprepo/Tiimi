// Päivitys tiimin ollessa käynnissä: vanha julkaisu käynnistää tiimin, ja nykyinen komento jatkaa sitä. Aja: node --test testit/paivitys.test.mjs
// Oletuksena yksi julkaisu kutakin tapaa kohti, jolla agentin ruutu on avattu ja merkitty. Kaikki julkaisut: TIIMI_KAIKKI_JULKAISUT=1.
// Se kestää minuutteja, joten sen voi ajaa rinnakkaisina osina: TIIMI_KAIKKI_JULKAISUT=1/4, 2/4, 3/4 ja 4/4.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { KOMENTO, odota, rivit, ymparisto } from './ymparisto.mjs'

const REPO = new URL('..', import.meta.url).pathname
const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 })
const JULKAISUT = {
  '278df98': 'ensimmäinen julkaisu', '8a739d1': 'komento merkkijonona, pitkä toimeksianto tiedostossa', '81218e8': 'komento muodossa bash -c',
  '3ddafe2': 'ruudussa merkintä @tiimi', '1e0ffbd': 'ruudussa myös merkintä @tiimi_tila',
}

function julkaisut() {
  if (!process.env.TIIMI_KAIKKI_JULKAISUT) return Object.entries(JULKAISUT)
  const nahdyt = new Set(), [osa, osia = 1] = process.env.TIIMI_KAIKKI_JULKAISUT.split('/').map(Number)
  return git('rev-list', '--first-parent', '--reverse', 'HEAD').trim().split('\n').flatMap(v => {
    let sisalto; try { sisalto = git('rev-parse', `${v}:bin/tiimi`) } catch { return [] }
    return nahdyt.has(sisalto) ? [] : (nahdyt.add(sisalto), [[v.slice(0, 7), 'bin/tiimi muuttui']])
  }).filter((_, i) => i % osia === osa - 1)
}
// GitHubin testiajo hakee vain viimeisimmän commitin.
const puuttuu = v => { try { git('cat-file', '-e', `${v}^{commit}`); return false } catch { return 'julkaisu ei ole tässä kopiossa' } }

for (const [v, kuvaus] of julkaisut()) test(`päivitys julkaisusta ${v} (${kuvaus}): agentit tunnistetaan eikä mikään käynnisty kahdesti`, { skip: puuttuu(v) }, async t => {
  const y = ymparisto(t), vanha = join(y.juuri, 'vanha'); mkdirSync(vanha); execFileSync('tar', ['-x', '-C', vanha], { input: execFileSync('git', ['archive', v], { cwd: REPO, maxBuffer: 1e8 }) })
  const r = spawnSync(join(vanha, 'bin/tiimi'), ['--ei-liity', '--ei-jahtia', '1'], { cwd: y.repo, env: { ...y.env, TIIMI_OSAT: join(vanha, 'yhteinen') }, encoding: 'utf8', timeout: 60e3 })
  assert.equal(r.status, 0, r.stdout + r.stderr); await odota(() => y.kutsut().length === 2, 'vanha tiimi käynnistyy')
  const omalla = readFileSync(join(vanha, 'bin/tiimi'), 'utf8').includes('PALVELIN=(-L tiimi)'), tmux = omalla ? y.tmux : y.kayttajanTmux
  const ruudut = () => rivit(tmux('list-panes', '-a', '-F', '#{pane_pid}')).sort(), alussa = ruudut(); assert.equal(alussa.length, 2)
  await y.kaikkiElossa(); assert.match(y.ok('jatka', '--ei-liity'), /katselmus on käynnissä[^]*lisays-1 on käynnissä/); assert.deepEqual(ruudut(), alussa); assert.equal(y.kutsut().length, 2)
  // Ennen omaa palvelinta julkaistun version tiimi pysyy käyttäjän tmux-palvelimella, kunnes se suljetaan: sinne lisätään ja palautetaan, eikä oma palvelin käynnisty.
  y.ok('--ei-liity', '--lisays', 'uusi'); await y.kaikkiElossa(); assert.equal(ruudut().length, 3); assert.match(y.ok('tila'), /katselmus[^]*lisays-1[^]*lisays-2/)
  const muualta = JSON.parse(y.ok('agentit', '--json', { env: { TMUX: `${y.juuri}/muu.sock,1,0` } })); assert.ok(muualta.agentit.every(a => a.tila === 'odottaa'), 'myös komento muulla tmux-palvelimella löytää tiimin')
  tmux('kill-window', '-t', `=${y.istunto}:=lisays-2`); await odota(() => y.agentit()['lisays-2'] === 'kaatunut', 'agentti sulkeutuu')
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.equal(ruudut().length, 3); assert.equal(y.kutsut().length, 4); if (!omalla) assert.deepEqual(y.ikkunat(), [])
  // Toisen, omalla palvelimella olevan tiimin agentti voi ajaa komennon tässä repossa. Sen TMUX_TMPDIR on eri. Tilaa ei ole ehditty lukea.
  const env = y.agentinTmux; rmSync(join(y.tila, 'agentit.json')); y.ok('jatka', '--ei-liity', { env }); assert.equal(ruudut().length, 3); assert.equal(y.kutsut().length, 4)
  y.ok('lopeta', 'lisays-1', '--kylla', { env }); assert.equal(ruudut().length, 2); y.ok('lopeta', '--kylla', { env }); assert.deepEqual(ruudut(), [])
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-2']); if (!omalla) assert.deepEqual(ruudut(), []) // suljettu tiimi jatkaa omalla palvelimellaan
})

test('päivitys paljaassa repossa: git-hakemistoon käynnistetty vanha tiimi löytyy, ja jatko avaa sen päähaaran työpuuhun', { skip: puuttuu('538e372') }, async t => {
  const y = ymparisto(t), vanha = join(y.juuri, 'vanha'), paljas = join(y.juuri, 'p.git'), paa = join(y.juuri, 'paa'); mkdirSync(vanha); execFileSync('tar', ['-x', '-C', vanha], { input: execFileSync('git', ['archive', '538e372'], { cwd: REPO, maxBuffer: 1e8 }) })
  y.git('clone', '-q', '--bare', y.repo, paljas); y.git('-C', paljas, 'worktree', 'add', '-q', paa, 'main'); const cwd = paa, paikat = () => rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{window_name}|#{pane_current_path}'))
  const r = spawnSync(join(vanha, 'bin/tiimi'), ['--ei-liity', '--ei-jahtia', '1'], { cwd, env: { ...y.env, TIIMI_OSAT: join(vanha, 'yhteinen') }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr)
  await odota(() => y.kutsut().length === 2, 'vanha tiimi'); const alussa = paikat(); assert.equal(alussa[0], `tiimi-p-git|katselmus|${paljas}`)
  await odota(() => JSON.parse(y.ok('agentit', '--json', { cwd })).agentit.every(a => a.tila === 'odottaa'), 'agentit näkyvät'); assert.match(y.ok('jatka', '--ei-liity', { cwd }), /katselmus on käynnissä[^]*lisays-1 on käynnissä/); assert.deepEqual(paikat(), alussa)
  y.ok('lopeta', '--kylla', { cwd }); assert.deepEqual(paikat(), []); y.ok('jatka', '--ei-liity', { cwd }); assert.deepEqual(paikat(), alussa.map(x => x.replace(paljas, paa)))
})

test('päivitys rakenteessa Peli/.bare: vanha tiimi pitää nimensä, ja vasta uusi tiimi saa projektin nimen', { skip: puuttuu('453ad21') }, async t => {
  const y = ymparisto(t), vanha = join(y.juuri, 'vanha'), bare = join(y.juuri, 'Peli/.bare'), cwd = join(y.juuri, 'Peli/main'); mkdirSync(vanha); execFileSync('tar', ['-x', '-C', vanha], { input: execFileSync('git', ['archive', '453ad21'], { cwd: REPO, maxBuffer: 1e8 }) })
  y.git('clone', '-q', '--bare', y.repo, bare); y.git('-C', bare, 'worktree', 'add', '-q', cwd, 'main')
  const paikat = () => rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{window_name}|#{pane_pid}')), tilat = () => JSON.parse(y.ok('agentit', '--json', { cwd })).agentit.map(a => a.tila), nimet = () => y.kutsut().map(k => k[k.indexOf('-n') + 1])
  const r = spawnSync(join(vanha, 'bin/tiimi'), ['--ei-liity', '--ei-jahtia', '1'], { cwd, env: { ...y.env, TIIMI_OSAT: join(vanha, 'yhteinen') }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr)
  await odota(() => y.kutsut().length === 2 && tilat().every(x => x === 'odottaa'), 'vanha tiimi näkyy'); const alussa = paikat(); assert.match(alussa[0], /^tiimi--bare\|katselmus\|/)
  // Käynnissä: tila, jatko ja lisäys osuvat vanhaan tiimiin, eikä rinnalle synny toista.
  assert.match(y.ok('tila', { cwd }), /katselmus[^]*lisays-1/); assert.match(y.ok('jatka', '--ei-liity', { cwd }), /katselmus on käynnissä[^]*lisays-1 on käynnissä/); assert.deepEqual(paikat(), alussa)
  y.ok('--ei-liity', '--lisays', 'b', { cwd }); await odota(() => y.kutsut().length === 3, 'lisäys'); assert.equal(paikat().length, 3); assert.ok(paikat().every(x => x.startsWith('tiimi--bare|')))
  // Näkymä ja agentin avaaminen löytävät vanhan tiimin.
  y.kayttajanTmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '24', '-c', cwd, `'${KOMENTO}' katso`); const kuva = () => y.kayttajanTmux('capture-pane', '-p', '-t', '=oma:')
  await odota(() => /katselmus/.test(kuva()) && /lisays-2/.test(kuva()), 'näkymä'); assert.match(kuva(), /Tiimi \.bare  0 töissä · 3 odottaa/); y.kayttajanTmux('kill-session', '-t', '=oma')
  y.kayttajanTmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '24', '-c', cwd, `'${KOMENTO}' avaa '.bare: katselmus'`); await odota(() => /^tiimi--bare-katselu-\d+\|1\|katselmus$/m.test(y.tmux('list-sessions', '-F', '#{session_name}|#{session_attached}|#{window_name}')), 'katselu'); y.kayttajanTmux('kill-session', '-t', '=oma')
  await odota(() => !/katselu/.test(y.tmux('list-sessions', '-F', '#{session_name}')), 'katselu päättyy')
  // Tallennettu: jatko avaa saman tiimin samalla nimellä.
  y.ok('lopeta', '--kylla', { cwd }); assert.deepEqual(paikat(), []); y.ok('jatka', '--ei-liity', { cwd }); await odota(() => y.kutsut().length === 6 && tilat().every(x => x === 'odottaa'), 'jatko'); assert.ok(paikat().every(x => x.startsWith('tiimi--bare|'))); assert.ok(nimet().every(n => n.startsWith('.bare: ')))
  // Uusi tiimi: projektin nimi, myös --kuiva kertoo sen. Sen jälkeen kaikki komennot käyttävät uutta nimeä.
  y.ok('lopeta', '--kylla', { cwd }); y.ok('--kuiva', { cwd }); assert.equal(existsSync(join(bare, 'tiimi/nimi')), false); y.ok('--ei-liity', '--ei-jahtia', '1', { cwd }); await odota(() => y.kutsut().length === 8 && tilat().every(x => x === 'odottaa'), 'uusi tiimi')
  assert.deepEqual(nimet().slice(6).sort(), ['Peli: katselmus', 'Peli: lisays-1']); assert.deepEqual(paikat().map(x => x.split('|')[0]), ['tiimi-Peli', 'tiimi-Peli']); const uudet = paikat(); y.ok('jatka', '--ei-liity', { cwd }); assert.deepEqual(paikat(), uudet)
  y.ok('lopeta', '--kylla', { cwd }); assert.deepEqual(paikat(), []); y.ok('jatka', '--ei-liity', { cwd }); await odota(() => y.kutsut().length === 10, 'uuden jatko'); assert.ok(nimet().slice(8).every(n => n.startsWith('Peli: '))); assert.ok(paikat().every(x => x.startsWith('tiimi-Peli|')))
})
