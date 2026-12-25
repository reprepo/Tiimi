// tiimi katso ja katselut. Aja: node --test testit/katso.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, vaihda, enintaan, rivit, odota, ymparisto } from './ymparisto.mjs'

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
  const r = await enintaan(60e3, suljettava.loppu); assert.ok(r, 'katselu ei päättynyt')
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

test('tiimi katso: äänimerkki kuuluu päätettävästä mutta ei raportista', async t => {
  const y = ymparisto(t), agy = join(y.juuri, 'agy'), lokit = join(agy, 'brain/sid-1/.system_generated/logs'), loki = join(lokit, 'transcript.jsonl'), tuloste = join(y.juuri, 'tuloste')
  mkdirSync(lokit, { recursive: true }); mkdirSync(join(y.tila, 'gemini'), { recursive: true }); writeFileSync(join(y.tila, 'ohjelma'), 'gemini\n'); writeFileSync(join(y.tila, 'kokoonpano.tsv'), 'lisays-1\t-\tauto\t/lisays\n')
  const raportti = (n, teksti) => `${JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: `2026-01-01T10:00:0${n}Z`, step_index: n, content: teksti })}\n`
  writeFileSync(loki, raportti(1, 'Vanha')); writeFileSync(join(y.tila, 'gemini/lisays-1.json'), JSON.stringify({ kaynnistetty: Date.now(), sid: 'sid-1', pid: process.pid, tila: 'idle' }))
  y.tmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `TIIMI_GEMINI_KOTI='${agy}' '${KOMENTO}' katso`)
  const kuva = () => y.tmux('capture-pane', '-p', '-t', '=oma:'), aania = () => readFileSync(tuloste, 'latin1').split('\x07').length - 1
  await odota(() => kuva().includes('q lopeta'), 'näkymä'); y.tmux('pipe-pane', '-t', '=oma:', `cat > '${tuloste}'`)
  vaihda(loki, raportti(1, 'Vanha') + raportti(2, `Uusi raportti\n\n${'pitkä teksti '.repeat(100)}`)); await odota(() => rivit(kuva()).at(-2)?.startsWith('lisays-1: Uusi raportti'), 'raportin ilmoitus'); assert.equal(aania(), 0)
  vaihda(join(y.tila, 'paatokset.tsv'), '1\ta\tYksi?\n'); await odota(() => aania() === 1, 'äänimerkki'); assert.match(kuva(), /uusi kysymys/)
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

test('lopeta kysyy ensin ja sulkee myös katselut', async t => {
  const y = ymparisto(t); assert.match(y.ok('lopeta'), /ei ole käynnissä/)
  await y.kaynnista('--ei-jahtia', '0'); y.tmux('new-session', '-d', '-s', `${y.istunto}-katselu-1`, '-t', `=${y.istunto}`)
  assert.match(y.ok('lopeta', { syote: 'e\n' }), /Ei suljettu/); assert.deepEqual(y.ikkunat(), ['katselmus'])
  assert.match(y.ok('lopeta', { syote: 'k\n' }), /Suljettu/); assert.equal(y.tmux('list-sessions'), '')
})
