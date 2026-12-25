// Tiimin oma tmux-palvelin: se on erillään käyttäjän tmuxista ja löytyy, vaikka ympäristö muuttuu. Aja: node --test testit/palvelin.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, TMUX, YKSI, odota, rivit, toinenRepo, ymparisto } from './ymparisto.mjs'

const paatteessa = (t, y, args, env = {}) => {
  const l = spawn('script', ['-qec', `stty cols 100 rows 14; '${KOMENTO}' ${args}`, '/dev/null'], { cwd: y.repo, env: { ...y.env, ...env } })
  l.ulos = ''; l.stdout.on('data', d => { l.ulos += d }); l.stdin.on('error', () => {}); t.after(() => { l.kill() }); return l
}

test('käyttäjän tmux-palvelimen sulkeutuminen ei kosketa tiimiä', async t => {
  const y = ymparisto(t); y.kayttajanTmux('new-session', '-d', '-s', 'oma', 'cat'); await y.kaynnista('--ei-jahtia', '1')
  assert.deepEqual(rivit(y.kayttajanTmux('list-sessions', '-F', '#{session_name}')), ['oma']); assert.deepEqual(y.ikkunat(), ['katselmus', 'lisays-1'])
  y.kayttajanTmux('kill-server'); assert.deepEqual(Object.values(y.agentit()), ['odottaa', 'odottaa'])
  y.ok('lopeta', '--kylla'); assert.deepEqual(y.ikkunat(), [])
})

test('agentin oma tmux-komento ei osu tiimin eikä käyttäjän palvelimeen, mutta tiimi-komento löytää tiimin', async t => {
  const y = ymparisto(t); y.kayttajanTmux('new-session', '-d', '-s', 'oma', 'cat')
  y.kaare('claude', `#!/bin/bash\nenv > '${y.juuri}/agentin.env'\n"$REAL_TMUX" -f /dev/null new-session -d -s vahinko cat; "$REAL_TMUX" list-sessions -F '#{session_name} #{socket_path}' > '${y.juuri}/nakyy'
'${KOMENTO}' tila > '${y.juuri}/tila'; "$REAL_TMUX" kill-session -t vahinko; touch '${y.juuri}/valmis'; exec cat\n`)
  y.ok(...YKSI, { env: { REAL_TMUX: TMUX } }); await odota(() => existsSync(join(y.juuri, 'valmis')), 'agentti ehtii ajaa komennot')
  assert.deepEqual(rivit(readFileSync(join(y.juuri, 'nakyy'), 'utf8')).map(r => r.split(' ')[0]), ['vahinko'])
  assert.ok(readFileSync(join(y.juuri, 'nakyy'), 'utf8').includes(join(dirname(y.pistoke), 'agentit/')))
  assert.doesNotMatch(readFileSync(join(y.juuri, 'agentin.env'), 'utf8'), /^TMUX(_PANE)?=/m); assert.match(readFileSync(join(y.juuri, 'tila'), 'utf8'), /^0: lisays-1/)
  assert.deepEqual(y.ikkunat(), ['lisays-1']); assert.equal(y.kayttajanTmux('list-sessions', '-F', '#{session_name}'), 'oma')
  // Agentin sulkeuduttua ikkunassa on tavallinen komentorivi.
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, 'C-d'); y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, `echo "$TMUX" > '${y.juuri}/jalkeen'`, 'Enter')
  await odota(() => existsSync(join(y.juuri, 'jalkeen')) && readFileSync(join(y.juuri, 'jalkeen'), 'utf8').startsWith(`${y.pistoke},`), 'TMUX on komentorivillä ennallaan')
})

test('tiimi löytyy käyttäjän oman tmuxin sisältä, ja liity avautuu sinne sisäkkäin', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.kayttajanTmux('new-session', '-d', '-s', 'oma', 'cat')
  const TMUX = `${y.kayttajanTmux('display-message', '-p', '#{socket_path},#{pid}')},0`
  assert.match(y.ok('tila', { env: { TMUX } }), /^0: katselmus/); assert.match(y.ok('jatka', '--ei-liity', { env: { TMUX } }), /katselmus on käynnissä/)
  const l = paatteessa(t, y, 'liity', { TMUX }); await odota(() => y.tmux('list-clients', '-F', '#{session_name}') === y.istunto, 'liittyminen')
  await odota(() => l.ulos.includes('Irrota: Ctrl-b Ctrl-b d'), 'ohje irrottamisesta')
})

test('liity vaihtaa ikkunaa, kun terminaali on jo tiimin palvelimella', async t => {
  const y = ymparisto(t), muu = toinenRepo(y, 'muu'); y.ok(...YKSI); y.ok(...YKSI, { cwd: muu })
  const l = paatteessa(t, y, 'liity'); await odota(() => y.tmux('list-clients', '-F', '#{session_name}') === y.istunto, 'liittyminen'); void l
  y.tmux('new-window', '-t', `=${y.istunto}:`, '-c', muu, `'${KOMENTO}' liity`)
  await odota(() => y.tmux('list-clients', '-F', '#{session_name}') === 'tiimi-muu', 'vaihto toiseen tiimiin')
})

test('kadonnut pistoke palautuu, eikä tiimi käynnisty toiseen kertaan', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const kutsuja = y.kutsut().length
  rmSync(y.pistoke); assert.match(y.ok('jatka', '--ei-liity'), /katselmus on käynnissä[^]*lisays-1 on käynnissä/)
  assert.ok(existsSync(y.pistoke)); assert.equal(y.kutsut().length, kutsuja)
})

test('uutta tiimiä ei käynnistetä elossa olevan rinnalle, kun tmuxiin ei pääse', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.agentit(); const alussa = y.kokoonpano(), kutsuja = y.kutsut().length
  const r = y.ilmanTmuxia(() => y.aja('--ei-liity', '--ei-jahtia', '1')); assert.equal(r.koodi, 1); assert.match(r.virhe, /elossa, mutta niiden ruutuja ei löydy tmuxista: katselmus \(prosessi \d+\), lisays-1/)
  assert.deepEqual(y.kokoonpano(), alussa); assert.equal(y.kutsut().length, kutsuja); assert.deepEqual(Object.values(y.agentit()), ['odottaa', 'odottaa'])
})

test('koneen uudelleenkäynnistyksen jälkeen jatka avaa uuden palvelimen, vaikka kirjattu pistoke ja sen kansio puuttuvat', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('kill-server'); rmSync(y.pistoke, { force: true })
  writeFileSync(join(y.tila, 'palvelin'), `999999999 ${y.juuri}/poissa/tiimi\n`)
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.equal(y.lue('palvelin').trim(), y.tmux('display-message', '-p', '#{pid} #{socket_path}'))
})

test('käyttäjän asetukset luetaan, mutta tiimille vaaralliset korvataan', async t => {
  const y = ymparisto(t), kaare = join(y.juuri, 'bin/tmux'); writeFileSync(join(y.koti, 'oma.conf'), 'set -g prefix C-a\nset -g destroy-unattached on\nset -s exit-unattached on\nset -g @continuum-save-interval 15\n')
  writeFileSync(kaare, readFileSync(kaare, 'utf8').replaceAll('-f /dev/null', `-f '${y.koti}/oma.conf'`)); await y.kaynnista(...YKSI.slice(1))
  const arvo = (...a) => y.tmux('show-options', ...a)
  assert.deepEqual([arvo('-gv', 'prefix'), arvo('-gv', 'destroy-unattached'), arvo('-gv', '@continuum-save-interval'), arvo('-gsv', 'set-clipboard')], ['C-a', 'off', '0', 'on'])
  const l = paatteessa(t, y, 'avaa lisays-1'); await odota(() => l.ulos.includes('Ctrl-a d: takaisin'), 'ohjeessa on oma etuliite')
  // Käyttäjän ulommalla tmuxilla on eri etuliite: tiimin etuliite menee sen läpi sellaisenaan.
  y.tmux('set-option', '-g', 'prefix', 'C-x'); const TMUX = `${y.kayttajanTmux('new-session', '-dP', '-s', 'ulompi', '-F', '#{socket_path},#{pid}', 'cat')},0`
  const l2 = paatteessa(t, y, 'avaa lisays-1', { TMUX }); await odota(() => l2.ulos.includes(' Ctrl-x d: takaisin'), 'ohjeessa on vain tiimin etuliite')
})

test('testien tmux ei pääse testin kansion ulkopuolelle', t => {
  const y = ymparisto(t), r = spawnSync(join(y.juuri, 'bin/tmux'), ['-S', '/tmp/ei-testin', 'list-sessions'], { env: y.env, encoding: 'utf8' })
  assert.equal(r.status, 97); assert.match(r.stderr, /vieras palvelin/)
})

test('uutta tiimiä ei käynnistetä, kun edellisen tiimin agentti työskentelee enää taustalla, ja lopeta löytää sen käyttäjän omasta tmuxista', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista(...YKSI.slice(1)); y.kayttajanTmux('new-session', '-d', '-s', 'oma', 'cat'); const env = { TMUX: `${y.kayttajanTmux('display-message', '-p', '#{socket_path},#{pid}')},0` }
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/background uusi', 'Enter'); await odota(() => y.agentit()['lisays-1'] === 'toissa', 'siirto')
  const pid = Number(readFileSync(join(y.koti, 'tausta-ty-uusi'), 'utf8')), alussa = y.kokoonpano(); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } }); y.tmux('kill-server')
  const r = y.aja(...YKSI, { env }); assert.equal(r.koodi, 1); assert.match(r.virhe, /työskentelee yhä taustalla: lisays-1\.\n  Katso ne: claude agents\n  Sulje ne: tiimi lopeta\n/); assert.deepEqual(y.kokoonpano(), alussa); process.kill(pid, 0)
  y.kaare('agy', '#!/bin/sh\nexec cat\n'); assert.match(y.aja(...YKSI, '--gemini', { env: { TIIMI_AGY: join(y.juuri, 'bin/agy') } }).virhe, /taustalla: lisays-1\./); assert.deepEqual(y.kokoonpano(), alussa) // myös, kun ohjelma vaihtuu
  assert.doesNotMatch(y.ok('lopeta', '--kylla', { env }), /Huom/); await odota(() => { try { process.kill(pid, 0); return false } catch { return true } }, 'taustaistunto pysähtyy')
})

test('agentin toiseen repoon käynnistämä tiimi avautuu samalle palvelimelle kuin muut tiimit', async t => {
  const y = ymparisto(t); y.ok(...YKSI, { env: y.agentinTmux }); assert.deepEqual(y.ikkunat(), ['lisays-1']); assert.equal(y.lue('palvelin').trim().split(' ')[1], y.pistoke)
  assert.match(y.ok('tila', { env: y.agentinTmux }), /lisays-1/); await y.kaikkiElossa()
})
