// tiimi jatka: keskustelut ja kokoonpano. Aja: node --test testit/jatka.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { mista, SLEEP, vaihda, nuku, rivit, odota, ymparisto, valinta, levyTaynna, OSAT, YKSI } from './ymparisto.mjs'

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
  assert.equal(valinta(k, '--resume'), alussa[0][1]); assert.match(k.at(-1), /^Istunto katkesi.*luo vain puuttuvat ja poista kaksoiskappaleet/) // Claude palauttaa ajastukset itse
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

test('käyttäjän tmux-istunto, jolla on tiimin nimi, ei ole tiimi eikä sulkeudu', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.ok('lopeta', '--kylla')
  y.tmux('new-session', '-d', '-c', y.repo, '-s', y.istunto, '-n', 'lisays-1', `'${SLEEP}' 60`); const ruudut = () => rivit(y.tmux('list-panes', '-a', '-F', '#{@tiimi}|#{pane_pid}')), oma = ruudut(); assert.equal(oma.length, 1)
  assert.match(y.ok('lopeta', '--kylla'), /ei ole käynnissä/); assert.deepEqual(ruudut(), oma)
  assert.match(y.ok('jatka', '--ei-liity'), /uudelleen 2 istuntoa/); await y.kaikkiElossa(); assert.ok(ruudut().includes(oma[0])); assert.equal(ruudut().length, 3)
  y.ok('lopeta', '--kylla'); y.tmux('new-session', '-d', '-c', y.repo, '-s', y.istunto, '-n', 'oma', `'${SLEEP}' 60`)
  assert.match(await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1'), /Käynnistetty 1 istunto/); assert.equal(ruudut().length, 2)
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
  const ilman = y.ilmanTmuxia
  const sid = () => ilman(() => JSON.parse(y.ok('agentit', '--json'))).agentit.find(a => a.nimi === 'lisays-1').sid
  await odota(() => sid() === y.kokoonpano()[1][1], 'ensimmäinen luku'); y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/clear uusi-sid', 'Enter'); await odota(() => sid() === 'uusi-sid', 'uusi keskustelu')
  appendFileSync(join(y.koti, '.claude/projects/p/uusi-sid.jsonl'), '{"type":"assistant"}\n')
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, 'sulje', 'Enter'); await nuku(300); y.ok('jatka', '--ei-liity'); await odota(() => y.kutsut().length === 3, 'palautus')
  assert.equal(valinta(y.kutsut().at(-1), '--resume'), 'uusi-sid')
})

test('käyttäjän komennolla avaama Claude ei vie agentin keskustelua, vaikka tmuxiin ei pääse', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const alussa = y.kokoonpano(); for (const n of ['katselmus', 'lisays-1']) await y.sulje(n)
  y.tmux('kill-server'); rmSync(y.pistoke, { force: true }); rmSync(join(y.tila, 'agentit.json'))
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
  const ilman = y.ilmanTmuxia
  const lue = () => ilman(() => JSON.parse(y.ok('agentit', '--json'))).agentit.find(a => a.nimi === 'lisays-1')
  await odota(() => lue().tila === 'odottaa', 'oma Claude näkyy'); y.tmux('send-keys', '-t', `=${y.istunto}:=oma`, '/clear oma-sid', 'Enter')
  await odota(() => existsSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl')), 'oma keskustelu'); appendFileSync(join(y.koti, '.claude/projects/p/oma-sid.jsonl'), '{"type":"assistant"}\n'); lue(); lue()
  y.tmux('send-keys', '-t', `=${y.istunto}:=oma`, 'sulje', 'Enter'); await nuku(300); y.ok('jatka', '--ei-liity'); await y.kaikkiElossa(); assert.deepEqual(y.kokoonpano(), alussa)
})

test('palautettu agentti näkyy elossa, vaikka tmuxiin ei heti pääse', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.agentit(); await y.sulje('lisays-1'); y.ok('jatka', '--ei-liity')
  // Tilaa ei ole luettu tmuxin kanssa palautuksen jälkeen.
  writeFileSync(join(y.juuri, 'ei-yhteytta'), '')
  try { await y.kaikkiElossa() } finally { rmSync(join(y.juuri, 'ei-yhteytta')) }
})

test('jatka odottaa agenttia, joka on vasta sulkeutumassa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); y.agentit(); y.tmux('kill-window', '-t', `=${y.istunto}:=lisays-1`)
  const p = spawn(SLEEP, ['0.6']), hetki = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' ')[19], muistio = join(y.tila, 'agentit.json')
  vaihda(muistio, JSON.stringify({ ...JSON.parse(readFileSync(muistio, 'utf8')), prosessit: { 'lisays-1': { [y.kokoonpano()[0][1]]: { pid: p.pid, hetki } } } }))
  const l = y.taustalle('jatka', '--ei-liity'); assert.match((await l.loppu).ulos, /lisays-1 jatkaa keskustelua/); await y.kaikkiElossa()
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

test('jatka löytää keskustelun, kun Claude Coden kansio on vaihdettu muuttujalla CLAUDE_CONFIG_DIR', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); await y.sulje('lisays-1')
  const muu = join(y.juuri, 'muu-claude'), sid = y.kokoonpano()[0][1]; renameSync(join(y.koti, '.claude'), muu)
  assert.match(y.ok('jatka', '--ei-liity', { env: { CLAUDE_CONFIG_DIR: muu } }), /lisays-1 jatkaa keskustelua/)
  await odota(() => y.kutsut().length === 2, 'palautus'); assert.deepEqual(y.kutsut()[1].slice(0, 2), ['--resume', sid])
})

test('tiimi muistaa Clauden asetuskansionsa, vaikka toisessa terminaalissa sitä ei ole asetettu', async t => {
  const y = ymparisto(t), tyo = join(y.juuri, 'tyo'), env = { CLAUDE_CONFIG_DIR: tyo }, claude = join(y.juuri, 'bin/claude'), tilat = e => JSON.parse(y.ok('agentit', '--json', { env: e })).agentit.map(a => a.tila).join()
  writeFileSync(claude, readFileSync(claude, 'utf8').replaceAll('$HOME/.claude', '${CLAUDE_CONFIG_DIR:-$HOME/.claude}')); mkdirSync(join(y.koti, '.claude/projects'), { recursive: true }) // käyttäjän oma Claude
  y.ok(...YKSI, { env }); await odota(() => tilat({}) === 'odottaa', 'agentti näkyy ilman muuttujaa'); const sid = y.kokoonpano()[0][1]
  appendFileSync(join(tyo, `projects/p/${sid}.jsonl`), `${JSON.stringify({ type: 'assistant', uuid: 'u', timestamp: '2026-01-01T10:00:00Z', message: { id: 'm', content: [{ type: 'text', text: 'Raportti' }] } })}\n`)
  assert.match(y.ok('lue', sid), /Raportti/); assert.doesNotMatch(y.ok('lue', sid, { cwd: y.juuri }), /Raportti/) // agenttilistan lukunäkymä; jälkimmäinen on repon ulkopuolella
  y.ok('--ei-liity', '--lisays', 'b'); await odota(() => tilat({}) === 'odottaa,odottaa', 'lisätty istunto on samassa kansiossa'); assert.equal(existsSync(join(y.koti, '.claude/sessions')), false)
  y.ok('lopeta', '--kylla'); assert.match(y.ok('jatka', '--ei-liity'), /lisays-1 jatkaa keskustelua/); await odota(() => y.kutsut().length === 4 && tilat({}) === 'odottaa,odottaa', 'jatko'); assert.deepEqual(y.kutsut()[2].slice(0, 2), ['--resume', sid])
  // Uusi tiimi ottaa terminaalin kansion, ja sen muistaa komento, jonka terminaalissa muuttuja on.
  y.ok('lopeta', '--kylla'); y.ok(...YKSI); await odota(() => tilat(env) === 'odottaa', 'uusi tiimi oletuskansiossa'); assert.equal(readdirSync(join(y.koti, '.claude/sessions')).filter(n => n.endsWith('.json')).length, 1)
  y.ok('lopeta', '--kylla'); assert.match(y.ok('jatka', '--ei-liity', { env }), /lisays-1 jatkaa keskustelua/); await odota(() => tilat({}) === 'odottaa', 'jatko oletuskansiossa')
})

// Vanhemman version tiimiltä kirjaus puuttuu, ja kirjatun kansion on voinut siirtää.
for (const [suunta, luotu] of [['vaihdetussa kansiossa', 'tyo'], ['oletuskansiossa', '']]) test(`tiimi, jonka asetuskansiota ei ole kirjattu, jatkuu sieltä, missä sen keskustelut ovat: luotu ${suunta}`, async t => {
  const y = ymparisto(t), tyo = join(y.juuri, 'tyo'), oletus = join(y.koti, '.claude'), claude = join(y.juuri, 'bin/claude'), osat = join(y.juuri, 'osat'), kirjaus = join(y.tila, 'asetuskansio')
  writeFileSync(claude, readFileSync(claude, 'utf8').replaceAll('$HOME/.claude', '${CLAUDE_CONFIG_DIR:-$HOME/.claude}')); for (const k of [tyo, oletus]) mkdirSync(join(k, 'projects'), { recursive: true })
  // Roolit on asennettu kumpaankin kansioon, kuten päivitys tekee.
  execFileSync('cp', ['-r', OSAT, osat]); writeFileSync(join(osat, 'asennetut.sha256'), [oletus, tyo].map(k => `${'0'.repeat(64)}  ${k}/skills/tiimi/SKILL.md\n`).join('')); for (const k of [tyo, oletus]) { mkdirSync(join(k, 'skills/tiimi'), { recursive: true }); writeFileSync(join(k, 'skills/tiimi/SKILL.md'), '') }
  const v = kansio => ({ env: { TIIMI_OSAT: osat, ...(kansio && { CLAUDE_CONFIG_DIR: kansio }) } }), oma = v(luotu && tyo), vaara = v(luotu ? '' : tyo), odottaa = k => odota(() => JSON.parse(y.ok('agentit', '--json', k)).agentit[0].tila === 'odottaa', 'agentti on elossa')
  y.ok(...YKSI, oma); await odottaa(oma); const sid = y.kokoonpano()[0][1]; y.ok('lopeta', '--kylla', oma); rmSync(kirjaus)
  const kuiva = y.ok('jatka', '--kuiva', vaara); assert.match(kuiva, /^Tiimin keskustelut ovat Clauden asetuskansiossa .*\n\[lisays-1\] jatkaa keskustelua/); assert.equal(existsSync(kirjaus), false)
  assert.match(y.ok('jatka', '--ei-liity', vaara), /lisays-1 jatkaa keskustelua/); assert.equal(readFileSync(kirjaus, 'utf8'), `${luotu && tyo}\n`); await odottaa(vaara); assert.deepEqual(y.kutsut().at(-1).slice(0, 2), ['--resume', sid])
  // Kirjattu kansio ei muutu, vaikka jatko ajetaan toisesta terminaalista. Oikeassa kansiossa huomautusta ei tule.
  y.ok('lopeta', '--kylla', vaara); assert.doesNotMatch(y.ok('jatka', '--kuiva', vaara), /Tiimin keskustelut ovat/)
  // Keskustelut ovat kansiossa, jota komento ei tunne: mitään ei aloiteta eikä kirjata.
  rmSync(kirjaus); const kansio = luotu ? tyo : oletus; renameSync(join(kansio, 'projects'), join(y.juuri, 'projects')); mkdirSync(join(kansio, 'projects')); const kutsuja = y.kutsut().length
  for (const a of [['--kuiva'], ['--ei-liity']]) { const r = y.aja('jatka', ...a, vaara); assert.equal(r.koodi, 1); assert.match(r.virhe, /^tiimi: tiimin keskusteluja ei löydy, joten roolit alkaisivat alusta\.\n[^]*\n {2}tiimi jatka --alusta\n$/) }
  assert.equal(existsSync(kirjaus), false); assert.equal(y.kutsut().length, kutsuja)
  mkdirSync(join(y.juuri, 'muu')); renameSync(join(y.juuri, 'projects'), join(y.juuri, 'muu/projects')); mkdirSync(join(y.juuri, 'muu/skills/tiimi'), { recursive: true }); writeFileSync(join(y.juuri, 'muu/skills/tiimi/SKILL.md'), '')
  assert.match(y.ok('jatka', '--kuiva', v(join(y.juuri, 'muu'))), /^\[lisays-1\] jatkaa keskustelua/) // neuvottu komento
  assert.match(y.ok('jatka', '--ei-liity', '--alusta', vaara), /lisays-1 aloittaa roolin alusta/); await odottaa(oma); assert.equal(readFileSync(kirjaus, 'utf8'), `${luotu ? '' : tyo}\n`)
})

test('jatko, kun agentti ei ehtinyt aloittaa keskustelua tai Clauden asetukset ohjaavat muualle', async t => {
  const y = ymparisto(t), tyo = join(y.juuri, 'tyo'), env = { CLAUDE_CONFIG_DIR: tyo }, projektit = join(y.koti, '.claude/projects'), asetukset = join(y.koti, '.claude/settings.json')
  await y.kaynnista('--ei-jahtia', '1'); y.ok('lopeta', '--kylla'); rmSync(projektit, { recursive: true }); assert.match(y.ok('jatka', '--ei-liity', { env }), /lisays-1 aloittaa roolin alusta/); assert.equal(y.lue('asetuskansio'), '\n')
  await y.kaikkiElossa(); y.ok('lopeta', '--kylla'); writeFileSync(asetukset, JSON.stringify({ env })); const r = y.aja('jatka', '--ei-liity'); assert.equal(r.koodi, 1); assert.ok(r.virhe.includes(`ohjaa Clauden kansioon ${tyo}\n`), r.virhe)
  assert.match(y.ok('jatka', '--kuiva', '--alusta'), /\[lisays-1\] aloittaa roolin alusta/)
})
