// Agentin ruutu: käyttäjän omat ruudut ja ikkunat, siirretyt agentit. Aja: node --test testit/ruudut.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, nuku, rivit, odota, ymparisto, valinta, toinenRepo } from './ymparisto.mjs'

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
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const kutsuja = y.kutsut().length, ruutu = y.tmux('list-panes', '-t', `=${y.istunto}:=lisays-1`, '-F', '#{pane_id}').trim()
  for (const m of ['@tiimi', '@tiimi_tila']) y.tmux('set-option', '-pu', '-t', ruutu, m)
  y.tmux('set-option', '-wu', '-t', ruutu, '@tiimi_ikkuna')
  assert.equal(y.agentit()['lisays-1'], 'odottaa'); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 on käynnissä/); assert.equal(y.kutsut().length, kutsuja)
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
  // Palvelimen liitäntä katoaa, ja agentit jäävät eloon.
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

test('avaa neuvoo paluunäppäimen myös, kun johtaja on itse tmuxissa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const palvelin = y.tmux('display-message', '-p', '-t', `=${y.istunto}:`, '#{socket_path}').trim()
  const neuvo = async env => {
    const l = spawn('script', ['-qec', `stty cols 80 rows 14; '${KOMENTO}' avaa katselmus`, '/dev/null'], { cwd: y.repo, env: { ...y.env, ...env } }); l.stdin.on('error', () => {}); t.after(() => { l.kill() })
    const katselu = () => rivit(y.tmux('list-sessions', '-F', '#{session_name}')).find(r => r.includes('-katselu-'))
    await odota(() => katselu() && y.tmux('show-options', '-t', `=${katselu()}:`, 'status-right').includes('johtajan'), 'katselu aukeaa')
    const teksti = y.tmux('show-options', '-t', `=${katselu()}:`, 'status-right'); y.tmux('kill-session', '-t', `=${katselu()}`); return teksti
  }
  assert.match(await neuvo({}), /" Ctrl-b d: takaisin/); assert.match(await neuvo({ TMUX: `${palvelin},1,0` }), /" Ctrl-b Ctrl-b d: takaisin/)
})

test('avaa --valilehti: polun ja nimen erikoismerkit eivät päädy Windowsin komentoriville eikä niitä suoriteta', async t => {
  const y = ymparisto(t, { nimi: "Kää;pö $(touch ajettu) & 'x' \"y\" `touch ajettu2`" }); await y.kaynnista('--ei-jahtia', '1')
  const loki = join(y.juuri, 'wt.loki'), wt = { WT_SESSION: 'x', WSL_DISTRO_NAME: 'Ubuntu' }
  const katselut = () => rivit(y.tmux('list-sessions', '-F', '#{session_name}|#{session_attached}|#{window_name}')).filter(r => r.includes('-katselu-'))
  assert.match(y.aja('avaa', '--valilehti', 'katselmus').virhe, /vain Windows Terminalissa/) // ei Windows Terminalia
  // wt.exe-jäljitelmä: välilehti saa tyhjän ympäristön kuten oikeakin.
  y.kaare('wt.exe', `#!/bin/bash\nprintf '%s\\n' "$@" > '${loki}'\n[ -e '${y.juuri}/ei-avaudu' ] && exit 0\nsetsid env -i HOME="$HOME" TERM=xterm-256color PATH=/usr/bin:/bin script -qec "stty cols 80 rows 14; /bin/bash \${@: -1}" /dev/null < <('${SLEEP}' 20) > /dev/null 2>&1 &\n`)
  y.ok('avaa', '--valilehti', 'katselmus', { env: wt })
  await odota(() => katselut().some(r => r.endsWith('|1|katselmus')), 'välilehti näyttää agentin')
  assert.match(y.tmux('show-options', '-t', `=${katselut()[0].split('|')[0]}:`, 'status-right'), /sulje välilehti/)
  const arvot = rivit(readFileSync(loki, 'utf8')); assert.deepEqual(arvot.slice(0, -1), ['-w', '0', 'new-tab', 'wsl.exe', '-d', 'Ubuntu', '--exec', '/bin/bash'])
  assert.match(arvot.at(-1), /^\/tmp\/tiimi-valilehti\.\w+$/); assert.ok(!existsSync(arvot.at(-1)))
  for (const d of [y.repo, y.juuri]) for (const f of ['ajettu', 'ajettu2']) assert.ok(!existsSync(join(d, f)))
  y.tmux('kill-session', '-t', `=${katselut()[0].split('|')[0]}`)
  writeFileSync(join(y.juuri, 'ei-avaudu'), '')
  const r = y.aja('avaa', '--valilehti', 'katselmus', { env: wt }); assert.equal(r.koodi, 1); assert.match(r.virhe, /ei avautunut/)
  assert.ok(!existsSync(rivit(readFileSync(loki, 'utf8')).at(-1))) // käynnistystiedosto ei jää jäljelle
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
  assert.notEqual(y.agentit()['lisays-1'], 'odottaa'); y.tmux('send-keys', '-t', ruutu, 'sulje', 'Enter'); await nuku(300); y.agentit()
  y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.equal(valinta(y.kutsut().at(-1), '--resume'), alussa[0][1]); assert.deepEqual(y.kokoonpano(), alussa)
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
