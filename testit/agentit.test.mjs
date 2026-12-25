// Aja: node --test testit/
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SKRIPTI = process.env.AGENTIT ?? new URL('../yhteinen/agentit.mjs', import.meta.url).pathname
const rivi = o => `${JSON.stringify(o)}\n`
const T0 = Date.parse('2026-01-01T10:00:00Z')
const puhe = (id, teksti) => rivi({ type: 'assistant', uuid: `u-${id}`, timestamp: new Date(T0).toISOString(), message: { id, content: [{ type: 'text', text: teksti }] } })
const teko = (id, name, input) => rivi({ type: 'assistant', uuid: `u-${id}`, timestamp: new Date(T0).toISOString(), message: { id, content: [{ type: 'tool_use', name, input }] } })
const loppu = rivi({ type: 'system', subtype: 'turn_duration', timestamp: new Date(T0).toISOString() })

// Keinotekoinen ~/.claude, tilakansio ja tmux, joka listaa annetut ikkunat.
function ymparisto(t, ikkunat, muuttujat = {}) {
  const juuri = mkdtempSync(join(tmpdir(), 'tiimi-testi-'))
  t.after(() => rmSync(juuri, { recursive: true, force: true }))
  for (const d of ['projects/p', 'sessions', 'tila', 'bin']) mkdirSync(join(juuri, d), { recursive: true })
  writeFileSync(join(juuri, 'bin/tmux'), `#!/bin/sh\nprintf '|||%%1 |1|%s|\\n' ${ikkunat.join(' ')}\n`); chmodSync(join(juuri, 'bin/tmux'), 0o755)
  const env = { ...process.env, CLAUDE_CONFIG_DIR: juuri, PATH: `${join(juuri, 'bin')}:${process.env.PATH}`, ...muuttujat }
  const aja = (...a) => JSON.parse(execFileSync(process.execPath, [SKRIPTI, ...a], { env, encoding: 'utf8' }))
  return {
    juuri,
    kokoonpano: nimet => writeFileSync(join(juuri, 'tila/kokoonpano.tsv'), nimet.map(n => `${n}\tsid-${n}\tauto\t/${n}\n`).join('')),
    istunto: (nimi, muut = {}, sid = `sid-${nimi}`) => writeFileSync(join(juuri, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: sid, name: `Repo: ${nimi}`, startedAt: Date.now() - 60e3, status: 'idle', statusUpdatedAt: 5, ...muut })),
    loki: (nimi, sisalto) => writeFileSync(join(juuri, 'projects/p', `sid-${nimi}.jsonl`), sisalto),
    ali: (nimi, id, meta, sisalto, ikaMs = 0) => {
      const d = join(juuri, 'projects/p', `sid-${nimi}`, 'subagents'); mkdirSync(d, { recursive: true })
      writeFileSync(join(d, `agent-${id}.jsonl`), sisalto); writeFileSync(join(d, `agent-${id}.meta.json`), JSON.stringify(meta))
      const aika = new Date(Date.now() - ikaMs); for (const p of ['jsonl', 'meta.json']) utimesSync(join(d, `agent-${id}.${p}`), aika, aika)
    },
    tila: (tilakansio = join(juuri, 'tila')) => aja('tila', tilakansio, 'Repo', 'tiimi-Repo', '--json'),
    lue: (...a) => aja('lue', ...a),
  }
}

test('lupapyyntöön pysähtynyt istunto tarvitsee käyttäjää', t => {
  const y = ymparisto(t, ['lisays-1']); y.kokoonpano(['lisays-1']); y.istunto('lisays-1', { status: 'waiting', waitingFor: 'permission prompt' })
  const [a] = y.tila().agentit
  assert.deepEqual([a.tila, a.syy], ['tarvitsee', 'lupapyyntö'])
})

test('taustatyö ja joutilas erotetaan toisistaan', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a'])
  y.istunto('a', { status: 'shell' }); assert.equal(y.tila().agentit[0].tila, 'tausta')
  y.istunto('a'); assert.equal(y.tila().agentit[0].tila, 'odottaa')
})

test('käynnistyvä ikkuna ei ole kaatunut, mutta kerran nähty ja kadonnut on', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a'])
  assert.equal(y.tila().agentit[0].tila, 'kaynnistyy')
  y.istunto('a'); assert.equal(y.tila().agentit[0].tila, 'odottaa')
  rmSync(join(y.juuri, 'sessions', `${process.pid}.json`))
  assert.equal(y.tila().agentit[0].tila, 'kaatunut'); assert.equal(y.tila().agentit[0].tila, 'kaatunut')
  writeFileSync(join(y.juuri, 'tila/lopetettu'), '')
  assert.equal(y.tila().agentit[0].tila, 'suljettu')
})

test('kuolleen prosessin jättämä tilatiedosto ei näytä istuntoa elävältä', t => {
  const y = ymparisto(t, []); y.kokoonpano(['a']); y.istunto('a', { procStart: '1' })
  assert.equal(y.tila().agentit[0].tila, existsSync('/proc/self/stat') ? 'kaatunut' : 'odottaa')
})

test('istunto löytyy nimellä, kun /clear on vaihtanut tunnisteen', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a', {}, 'uusi-sid')
  assert.deepEqual([y.tila().agentit[0].tila, y.tila().agentit[0].sid], ['odottaa', 'uusi-sid'])
})

test('sulkeutunut istunto näyttää viimeisimmän keskustelunsa, vaikka /clear on vaihtanut tunnisteen', t => {
  const y = ymparisto(t, ['a']), sid = () => y.tila().agentit[0].sid, sulje = () => rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); y.kokoonpano(['a'])
  y.istunto('a', {}, 'uusi-sid'); assert.equal(sid(), 'uusi-sid'); sulje(); assert.deepEqual([sid(), sid()], ['uusi-sid', 'uusi-sid'])
  y.istunto('a'); assert.equal(sid(), 'sid-a'); sulje(); assert.equal(sid(), 'sid-a') // tiimi jatka avaa alkuperäisen keskustelun
  y.istunto('a', {}, 'uusi-sid'); sid(); sulje(); writeFileSync(join(y.juuri, 'tila/kokoonpano.tsv'), 'a\ttoinen\tauto\t/a\n'); assert.equal(sid(), 'toinen') // uusi samanniminen
})

test('aliagentit: käynnissä, valmis raportteineen, vanhentunut pois', t => {
  const y = ymparisto(t, ['bugijahti']); y.kokoonpano(['bugijahti']); y.istunto('bugijahti'); y.loki('bugijahti', puhe('m1', 'Aloitin.') + loppu)
  y.ali('bugijahti', 'k', { description: 'Etsii', spawnDepth: 1 }, teko('m1', 'Bash', { command: 'cd /x && npm test' }))
  y.ali('bugijahti', 'v', { description: 'Valmis', finished: true }, teko('m1', 'SubagentHandback', { message: 'Löytyi kaksi vikaa.' }))
  y.ali('bugijahti', 'w', { description: 'Vanha', finished: true }, puhe('m1', 'x'), 5 * 3600e3)
  const [a] = y.tila().agentit
  assert.equal(a.tila, 'toissa') // istunto itse odottaa, mutta sen aliagentti työskentelee
  assert.deepEqual(a.alit.map(x => [x.kuvaus, x.tila]), [['Etsii', 'toissa'], ['Valmis', 'valmis']])
  assert.equal(a.alit[0].toiminta, 'npm test'); assert.equal(a.alit[1].raportti.otsikko, 'Löytyi kaksi vikaa.')
  assert.deepEqual(y.lue('sid-bugijahti', 'v').raportit.map(r => r.teksti), ['Löytyi kaksi vikaa.'])
})

test('raportti on kierroksen viimeinen viesti, ei välivaihe', t => {
  const y = ymparisto(t, ['a'])
  y.loki('a', puhe('m1', 'Katson ensin.') + teko('m2', 'Read', { file_path: '/x/y.ts' }) + puhe('m3', 'Valmista tuli.') + loppu + puhe('m4', 'Uusi työ alkaa.') + teko('m5', 'SendMessage', { to: 'johtaja', message: 'Haara valmis\u001b[1m' }))
  const l = y.lue('sid-a')
  assert.deepEqual(l.raportit.map(r => [r.laji, r.teksti]), [['viesti', 'Haara valmis'], ['raportti', 'Valmista tuli.']])
  assert.ok(l.vaiheet.some(v => v.teksti === 'luki tiedoston y.ts'))
})

test('Claude Coden täyteteksti ei ole raportti', t => {
  const y = ymparisto(t, ['a'])
  y.loki('a', puhe('m1', 'Valmista tuli.') + loppu + puhe('m2', 'No response requested.') + loppu)
  assert.deepEqual(y.lue('sid-a').raportit.map(r => r.teksti), ['Valmista tuli.'])
})

test('megatavujen rivi lopussa ei peitä raporttia', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a')
  y.loki('a', puhe('m1', 'R'.repeat(400)) + loppu + rivi({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(3e6) }] } }))
  assert.equal(y.tila().agentit[0].raportti.pitka, true)
})

test('tunnisteella ei pääse kansion ulkopuolelle', t => {
  const y = ymparisto(t, [])
  assert.throws(() => execFileSync(process.execPath, [SKRIPTI, 'lue', '../../etc'], { stdio: 'ignore', env: { ...process.env, CLAUDE_CONFIG_DIR: y.juuri } }))
})

const ilmoitus = (id, tila, aika) => rivi({ type: 'queue-operation', operation: 'enqueue', timestamp: new Date(aika).toISOString(), sessionId: 's', content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${tila}</status>\n<summary>x</summary>\n</task-notification>` })

test('pysäytetty tai pitkään hiljaa ollut aliagentti ei pidä istuntoa töissä', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a', { startedAt: Date.now() - 9 * 3600e3 })
  const tilat = () => { const [a] = y.tila().agentit; return [a.tila, ...a.alit.map(x => x.tila)] }
  y.ali('a', 'x', { description: 'X' }, teko('m1', 'Bash', { command: 'npm test' }), 60e3)
  y.loki('a', puhe('m1', 'Työ alkoi.') + loppu); assert.deepEqual(tilat(), ['toissa', 'toissa'])
  y.loki('a', puhe('m1', 'Pysäytin.') + ilmoitus('x', 'killed', Date.now() - 59e3) + loppu); assert.deepEqual(tilat(), ['odottaa', 'keskeytynyt'])
  y.loki('a', puhe('m1', 'Jotain muuta.') + loppu); assert.deepEqual(tilat(), ['odottaa', 'keskeytynyt'], 'ilmoitus muistetaan, vaikka se ei enää osu luettuun osaan')
  y.ali('a', 'x', { description: 'X' }, teko('m1', 'Bash', { command: 'npm test' })); assert.deepEqual(tilat(), ['toissa', 'toissa'], 'jatkettu')
  y.ali('a', 'x', { description: 'X' }, teko('m1', 'Bash', { command: 'npm test' }), 50 * 60e3); assert.deepEqual(tilat(), ['odottaa', 'keskeytynyt'])
})

test('sisäkkäinen aliagentti pysyy vanhempansa alla, ja valmis vanhempi näkyy lapsen ajan', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a', { startedAt: Date.now() - 9 * 3600e3 }); y.loki('a', puhe('m1', 'x') + loppu)
  const tyo = teko('m1', 'Bash', { command: 'x' })
  y.ali('a', 'A', { description: 'A', spawnDepth: 1 }, tyo, 10e3); y.ali('a', 'B', { description: 'B', spawnDepth: 1, finished: true }, tyo, 3 * 3600e3)
  y.ali('a', 'A1', { description: 'A1', spawnDepth: 2, parentAgentId: 'A' }, tyo, 30e3); y.ali('a', 'B1', { description: 'B1', spawnDepth: 2, parentAgentId: 'B' }, tyo, 1e3)
  assert.deepEqual(y.tila().agentit[0].alit.map(x => x.kuvaus), ['A', 'A1', 'B', 'B1'])
})

test('omaa aliagenttiaan pitkään odottava aliagentti on töissä, pysäytetty ei', t => {
  const y = ymparisto(t, ['a']), tyo = teko('m1', 'Bash', { command: 'x' }); y.kokoonpano(['a']); y.istunto('a', { startedAt: Date.now() - 9 * 3600e3 }); y.loki('a', puhe('m1', 'x') + loppu)
  y.ali('a', 'A', { description: 'A' }, tyo, 50 * 60e3); y.ali('a', 'A1', { description: 'A1', spawnDepth: 2, parentAgentId: 'A' }, tyo, 1e3)
  const tilat = () => y.tila().agentit[0].alit.map(x => [x.kuvaus, x.tila])
  assert.deepEqual(tilat(), [['A', 'toissa'], ['A1', 'toissa']])
  y.loki('a', puhe('m1', 'Pysäytin.') + ilmoitus('A', 'killed', Date.now() - 49 * 60e3) + loppu); assert.deepEqual(tilat(), [['A', 'keskeytynyt'], ['A1', 'toissa']])
})

test('aliagentin itse pysäyttämä aliagentti ei pidä istuntoa töissä', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a', { startedAt: Date.now() - 3600e3 }); y.loki('a', puhe('m1', 'x') + loppu)
  const timestamp = new Date(Date.now() - 500e3).toISOString(), ilmoitus = (id, status, summary = 'x') => `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`
  const kayttajana = (kind, ...i) => rivi({ type: 'user', isMeta: true, origin: { kind }, timestamp, message: { content: `[SYSTEM NOTIFICATION - NOT USER INPUT]\n\n${i.join('\n\n')}` } })
  const liitteena = (...i) => rivi({ attachment: { type: 'queued_command', prompt: i.join('\n\n'), commandMode: 'task-notification' }, type: 'attachment', timestamp })
  const nyt = ilmoitukset => {
    rmSync(join(y.juuri, 'tila/agentit.json'), { force: true })
    y.ali('a', 'A1', { description: 'Lapsi', spawnDepth: 2, parentAgentId: 'A' }, teko('m1', 'Bash', { command: 'x' }), 600e3)
    y.ali('a', 'A', { description: 'Vanhempi', finished: true }, teko('m1', 'Agent', { description: 'Lapsi' }) + ilmoitukset + teko('m2', 'SubagentHandback', { message: 'Valmis.' }), 400e3)
    const [a] = y.tila().agentit; return [a.tila, a.alit.find(x => x.id === 'A1').tila]
  }
  const seis = ilmoitus('A1', 'stopped'), muu = ilmoitus('b1', 'completed')
  // Toisen istunnon viestissä tai toisen työn tuloksessa lainattu ilmoitus ei ole pysäytys.
  for (const r of [kayttajana('peer', seis), liitteena(muu), liitteena(ilmoitus('b1', 'completed', `lainaus: ${seis}`))]) assert.deepEqual(nyt(r), ['toissa', 'toissa'], r)
  for (const r of [kayttajana('task-notification', seis), kayttajana('task-notification', muu, seis), liitteena(seis), liitteena(muu, seis)]) assert.deepEqual(nyt(r), ['odottaa', 'keskeytynyt'], r)
})

test('uudelleen nimetty istunto löytyy myös /clear-komennon jälkeen', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.loki('a', puhe('m1', 'x') + loppu)
  const nyt = o => { y.istunto('a', o); return y.tila().agentit[0] }
  assert.equal(nyt({}).tila, 'odottaa'); const a = nyt({ name: 'oma nimi', sessionId: 'uusi' }); assert.equal(a.tila, 'odottaa'); assert.equal(a.sid, 'uusi')
})

test('valtava rivi lokin lopussa ei tyhjennä viimeisintä toimintaa', t => {
  const y = ymparisto(t, ['a']), alku = puhe('m1', 'Valmis.') + loppu; y.kokoonpano(['a']); y.istunto('a'); y.loki('a', alku)
  const toiminta = () => y.tila().agentit[0].toiminta
  assert.equal(toiminta(), 'Valmis.'); y.loki('a', alku + rivi({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(13e6) }] } })); assert.equal(toiminta(), 'Valmis.')
})

test('jatkettu istunto, jonka käynnistys ei etene, pyytää käyttäjää eikä näy kaatuneena', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t, ['a'], { TIIMI_KAYNNISTYS_KESTAA_MS: '300' }); y.kokoonpano(['a']) // testi ei odota oikeaa 90 sekunnin rajaa
  const kaynnistynyt = Date.now(), ikkuna = spawn('sh', ['-c', 'sleep 30; true'], { detached: true }); t.after(() => process.kill(-ikkuna.pid))
  const ruutu = pid => writeFileSync(join(y.juuri, 'bin/tmux'), `#!/bin/sh\necho '|||%1 ${pid}|1|a|'\n`)
  await new Promise(r => setTimeout(r, 600))
  const katoa = startedAt => { ruutu(process.pid); y.istunto('a', { startedAt }); y.tila(); ruutu(ikkuna.pid); rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); const [a] = y.tila().agentit; return [a.tila, a.syy] }
  assert.deepEqual(katoa(kaynnistynyt - 60e3), ['tarvitsee', 'käynnistys ei etene']) // nähty vain ennen ikkunan nykyistä prosessia
  assert.deepEqual(katoa(Date.now()), ['kaatunut', ''])
})

test('käynnistyksessä kaatunut istunto näkyy kaatuneena heti, ja etenemätön pyytää käyttäjää', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t, ['a']), ikkunat = r => writeFileSync(join(y.juuri, 'bin/tmux'), `#!/bin/sh\necho '${r}'\n`), nyt = () => { const [a] = y.tila().agentit; return [a.tila, a.syy] }
  y.kokoonpano(['a'])
  const sulkeutunut = spawn('sleep', ['30']), kaynnissa = spawn('sh', ['-c', 'sleep 30; true'], { detached: true })
  t.after(() => { sulkeutunut.kill(); process.kill(-kaynnissa.pid) })
  await new Promise(r => setTimeout(r, 3300))
  ikkunat(`|||%1 ${sulkeutunut.pid}|1|a|`); assert.deepEqual(nyt(), ['kaatunut', ''])
  ikkunat(`|||%1 ${kaynnissa.pid}|1|a|`); assert.deepEqual(nyt(), ['kaynnistyy', ''])
  y.istunto('a'); nyt(); rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); assert.deepEqual(nyt(), ['kaynnistyy', ''], 'tiimi jatka käynnisti ikkunan juuri uudestaan')
})

test('saman istunnon kaatumiset erottuvat toisistaan', async t => {
  const { tapahtumat } = await import('../yhteinen/esitys.mjs')
  const y = ymparisto(t, ['a']); y.kokoonpano(['a'])
  const kaadu = startedAt => { y.istunto('a', { startedAt }); y.tila(); rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); return [1, 2].map(() => tapahtumat(y.tila())[0].avain) }
  const [e1, e2] = kaadu(1000), [t1] = kaadu(2000)
  assert.equal(e1, e2); assert.notEqual(e1, t1)
})

test('agentin istunto on sen ruudun lapsi, vaikka tunniste tai nimi osuisi toiseen', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t, []); y.kokoonpano(['a', 'b'])
  // Jokainen "ruutu" on kuori, jonka lapsi on istunto; kolmas on käyttäjän oma.
  const ruudut = [1, 2, 3].map(() => spawn('sh', ['-c', 'sleep 30; sleep 30'], { detached: true })); t.after(() => { for (const r of ruudut) process.kill(-r.pid) })
  await new Promise(r => setTimeout(r, 200))
  const lapsi = r => Number(readFileSync(`/proc/${r.pid}/task/${r.pid}/children`, 'utf8')), [a, b, oma] = ruudut.map(lapsi)
  const istunto = (pid, sessionId, name) => writeFileSync(join(y.juuri, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, name, startedAt: 1, status: 'idle', statusUpdatedAt: 5 }))
  const sidit = () => y.tila().agentit.map(x => [x.sid, x.tila])
  writeFileSync(join(y.juuri, 'bin/tmux'), `#!/bin/sh\n[ "$3" = -s ] || printf 'b||%s|%%2 ${ruudut[1].pid}|1|b|\\n' "$(stat -c %d:%i '${y.juuri}/tila')"; printf 'a|||%%1 ${ruudut[0].pid}|1|a|\\n'\n`)
  // Käyttäjä on jatkanut a:n keskustelua itse, ja a on siirtynyt uuteen. Nimet a ja b ovat menneet ristiin.
  istunto(a, 'uusi-a', 'Repo: b'); istunto(b, 'sid-b', 'Repo: a'); istunto(oma, 'sid-a', 'Repo: a')
  assert.deepEqual(sidit(), [['uusi-a', 'odottaa'], ['sid-b', 'odottaa']])
  process.kill(b); rmSync(join(y.juuri, 'sessions', `${b}.json`)); await new Promise(r => setTimeout(r, 200))
  assert.deepEqual(sidit().map(x => x[0]), ['uusi-a', 'sid-b']); assert.notEqual(sidit()[1][1], 'odottaa')
})

test('taustalle siirtynyt agentti näkyy taustaistuntonsa mukaan, ja sen keskustelu löytyy sulkemisen jälkeenkin', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t, ['a']), tausta = spawn('sleep', ['30']); t.after(() => tausta.kill()); y.kokoonpano(['a'])
  const hetki = pid => readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ')[19], loki = (sid, ...rivit) => writeFileSync(join(y.juuri, 'projects/p', `${sid}.jsonl`), rivit.join(''))
  const siirto = (mista, minne) => rivi({ type: 'continued-in', timestamp: new Date(T0).toISOString(), sessionId: mista, continuedInSessionId: minne })
  const taustalla = muut => writeFileSync(join(y.juuri, 'sessions', `${tausta.pid}.json`), JSON.stringify({ pid: tausta.pid, procStart: hetki(tausta.pid), kind: 'bg', jobId: 'ty0', sessionId: 'uusi', name: 'Repo: a', startedAt: 1, status: 'busy', statusUpdatedAt: 9, ...muut }))
  const nyt = () => { const [a] = y.tila().agentit; return [a.tila, a.sid, a.raportti?.otsikko] }
  loki('sid-a', puhe(1, 'Vanha raportti'), loppu, 'x'.repeat(6e6), '\n', siirto('sid-a', 'uusi')); loki('uusi', puhe(2, 'Uusi raportti'), loppu)
  y.istunto('a', { parkedJobId: 'ty0', procStart: hetki(process.pid) }); taustalla(); assert.deepEqual(nyt(), ['toissa', 'uusi', 'Uusi raportti'])
  taustalla({ status: 'waiting', waitingFor: 'permission prompt' }); assert.equal(nyt()[0], 'tarvitsee')
  taustalla({ jobId: 'toinen', sessionId: 'muu' }); assert.deepEqual(nyt(), ['odottaa', 'uusi', 'Uusi raportti'], 'toisen agentin taustaistunto ei ole oma')
  rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); rmSync(join(y.juuri, 'sessions', `${tausta.pid}.json`)); assert.deepEqual(nyt(), ['kaatunut', 'uusi', 'Uusi raportti'])
  const tunnisteet = () => execFileSync(process.execPath, [SKRIPTI, 'tunnisteet', join(y.juuri, 'tila'), 'Repo', 'tiimi-Repo'], { env: { ...process.env, CLAUDE_CONFIG_DIR: y.juuri, PATH: `${join(y.juuri, 'bin')}:${process.env.PATH}` }, encoding: 'utf8' })
  assert.equal(tunnisteet(), 'a\tuusi\n')
  // Agentin ruutu ei ole viitannut siirtoon: käyttäjä on jatkanut suljetun agentin keskustelua itse ja siirtänyt sen taustalle.
  rmSync(join(y.juuri, 'tila/agentit.json')); taustalla(); assert.deepEqual(nyt().slice(0, 2), ['kaynnistyy', 'sid-a']); assert.equal(y.tila().agentit[0].taustatyo, undefined); assert.equal(tunnisteet(), 'a\tsid-a\n')
  y.istunto('a', { parkedJobId: 'ty0', procStart: hetki(process.pid) }); assert.equal(y.tila().agentit[0].taustatyo, 'ty0'); rmSync(join(y.juuri, 'sessions', `${process.pid}.json`))
  assert.deepEqual([y.tila().agentit[0].taustatyo, nyt()[0]], ['ty0', 'toissa'], 'ruudun viittaus muistetaan'); taustalla({ jobId: 'toinen' }); assert.equal(y.tila().agentit[0].taustatyo, undefined)
  y.istunto('a', { parkedJobId: 'ty0', procStart: hetki(process.pid) })
  loki('uusi', puhe(2, 'Uusi raportti'), siirto('uusi', 'sid-a')); assert.ok(nyt()[1], 'kehä ei jumita')
  loki('sid-a', puhe(1, 'Vanha raportti'), siirto('sid-a', 'uusi'), puhe(3, 'Jatkettu vanhaa'), loppu); rmSync(join(y.juuri, 'tila/agentit.json')); assert.equal(tunnisteet(), 'a\tsid-a\n')
})

test('käyttäjän oma Claude sulkeutuneen agentin ruudussa ei ole agentti, mutta sen jatkama keskustelu on', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t, []); y.kokoonpano(['a'])
  const r = spawn('sh', [], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] }); t.after(() => process.kill(-r.pid)); r.stdin.write('sleep 30; sleep 30\n') // pelkkä komentorivi
  await new Promise(x => setTimeout(x, 200)); const pid = Number(readFileSync(`/proc/${r.pid}/task/${r.pid}/children`, 'utf8'))
  writeFileSync(join(y.juuri, 'bin/tmux'), `#!/bin/sh\necho 'a|a||%1 ${r.pid}|1|a|'\n`)
  const nyt = (sessionId, name) => { writeFileSync(join(y.juuri, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, name, startedAt: 1, status: 'idle', statusUpdatedAt: 5 })); const [a] = y.tila().agentit; return [a.sid, a.tila === 'odottaa'] }
  assert.deepEqual(nyt('oma', 'muu'), ['sid-a', false]); assert.deepEqual(nyt('sid-a', 'muu'), ['sid-a', true]); assert.deepEqual(nyt('uusi', 'muu'), ['uusi', true]) // /clear jatketussa keskustelussa
})

test('suljetun tiimin agentin keskustelu ei vaihdu, vaikka käyttäjä jatkaa sitä itse', t => {
  const y = ymparisto(t, []); y.kokoonpano(['a']); writeFileSync(join(y.juuri, 'bin/tmux'), '#!/bin/sh\nexit 1\n'); writeFileSync(join(y.juuri, 'tila/lopetettu'), '')
  y.istunto('a'); const [a] = y.tila().agentit; assert.deepEqual([a.sid, a.tila], ['sid-a', 'suljettu'])
  y.istunto('a', {}, 'oma'); assert.equal(y.tila().agentit[0].sid, 'sid-a')
})

test('päättyneen agentin keskustelun avannut käyttäjä ei ole agentti, vaikka tmuxiin ei pääse', t => {
  const y = ymparisto(t, []); y.kokoonpano(['a']); writeFileSync(join(y.juuri, 'bin/tmux'), '#!/bin/sh\nexit 1\n'); y.istunto('a')
  assert.equal(y.tila().agentit[0].tila, 'odottaa') // prosessia ei ole nähty: tunniste ratkaisee
  writeFileSync(join(y.juuri, 'tila/agentit.json'), JSON.stringify({ prosessit: { a: { 'sid-a': { pid: 999999999, hetki: '1' } } } }))
  y.istunto('a', {}, 'kayttajan'); const [a] = y.tila().agentit; assert.equal(a.tila, 'kaatunut'); assert.equal(a.sid, 'sid-a')
})

test('ilman tmuxia nimestä löytynyt keskustelu ei jää agentin keskusteluksi', t => {
  const y = ymparisto(t, []); y.kokoonpano(['a']); writeFileSync(join(y.juuri, 'bin/tmux'), '#!/bin/sh\nexit 1\n'); y.istunto('a', {}, 'kayttajan')
  writeFileSync(join(y.juuri, 'projects/p/kayttajan.jsonl'), '{"type":"assistant"}\n')
  assert.equal(y.tila().agentit[0].sid, 'kayttajan')
  assert.equal(execFileSync(process.execPath, [SKRIPTI, 'tunnisteet', join(y.juuri, 'tila'), 'Repo', 'tiimi-Repo'], { env: { ...process.env, CLAUDE_CONFIG_DIR: y.juuri, PATH: `${join(y.juuri, 'bin')}:${process.env.PATH}` }, encoding: 'utf8' }), '')
  rmSync(join(y.juuri, 'sessions', `${process.pid}.json`)); assert.equal(y.tila().agentit[0].sid, 'sid-a')
})

test('lopeta ei pysäytä käyttäjän samannimisen istunnon taustatyötä, kun tmuxiin ei pääse', { skip: !existsSync('/proc/self/stat') }, t => {
  const y = ymparisto(t, ['a']), tausta = spawn('sleep', ['30']); t.after(() => tausta.kill()); y.kokoonpano(['a'])
  const hetki = pid => readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ')[19]
  y.istunto('a', { parkedJobId: 'ty0', procStart: hetki(process.pid) }, 'oma')
  writeFileSync(join(y.juuri, 'sessions', `${tausta.pid}.json`), JSON.stringify({ pid: tausta.pid, procStart: hetki(tausta.pid), kind: 'bg', jobId: 'ty0', sessionId: 'oma-2', name: 'Repo: a', startedAt: 1, status: 'busy' }))
  const taustalla = () => execFileSync(process.execPath, [SKRIPTI, 'taustalla', join(y.juuri, 'tila'), 'Repo', 'tiimi-Repo'], { env: { ...process.env, CLAUDE_CONFIG_DIR: y.juuri, PATH: `${join(y.juuri, 'bin')}:${process.env.PATH}` }, encoding: 'utf8' })
  writeFileSync(join(y.juuri, 'bin/tmux'), '#!/bin/sh\necho "error connecting to /tmp/x (No such file or directory)" >&2; exit 1\n'); assert.equal(taustalla(), '')
})

test('siivoamatta jäänyt prosessi ei ole elossa', { skip: !existsSync('/proc/self/stat') }, async t => {
  const { elossa, kaynnistyshetki } = await import('../yhteinen/perus.mjs')
  // Lapsi päättyy vasta, kun sh on vaihtunut ohjelmaan, joka ei siivoa lapsiaan. Aikaisemmin päättyneen sh siivoaisi itse.
  const p = spawn('sh', ['-c', 'sleep 0.3 & echo $!; exec sleep 30']); t.after(() => p.kill()); const pid = Number(await new Promise(r => p.stdout.once('data', d => r(String(d)))))
  const tila = () => readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0], takaraja = Date.now() + 10e3
  while (tila() !== 'Z' && Date.now() < takaraja) await new Promise(r => setTimeout(r, 20))
  assert.equal(tila(), 'Z'); assert.equal(elossa(pid, kaynnistyshetki(pid)), false); assert.equal(elossa(p.pid, kaynnistyshetki(p.pid)), true)
})

test('peräkkäiset jumiin jääneet käynnistykset ovat eri tapahtumia', { skip: !existsSync('/proc/self/stat') }, async t => {
  const { tapahtumat } = await import('../yhteinen/esitys.mjs')
  const y = ymparisto(t, ['a'], { TIIMI_KAYNNISTYS_KESTAA_MS: '100' }); y.kokoonpano(['a'])
  const jumi = async () => {
    const r = spawn('sh', ['-c', 'sleep 30; true'], { detached: true }); t.after(() => process.kill(-r.pid))
    writeFileSync(join(y.juuri, 'bin/tmux'), `#!/bin/sh\necho 'a|a||%1 ${r.pid}|1|a|'\n`); await new Promise(x => setTimeout(x, 300))
    return [1, 2].map(() => tapahtumat(y.tila()).find(x => x.laji === 'tarvitsee').avain)
  }
  const [e1, e2] = await jumi(), [t1] = await jumi(); assert.equal(e1, e2); assert.notEqual(e1, t1)
})

test('toisen kansion samannimisen repon istunto ei näy omana', t => {
  const y = ymparisto(t, []); y.kokoonpano(['a']); writeFileSync(join(y.juuri, 'bin/tmux'), '#!/bin/sh\nexit 1\n') // tmuxiin ei pääse: nimi ratkaisee
  for (const d of ['toinen/Repo/.git', 'oma/.git/tiimi', 'oma-tyopuu']) mkdirSync(join(y.juuri, d), { recursive: true })
  writeFileSync(join(y.juuri, 'oma-tyopuu/.git'), `gitdir: ${join(y.juuri, 'oma/.git/worktrees/oma-tyopuu')}\n`)
  writeFileSync(join(y.juuri, 'oma/.git/tiimi/kokoonpano.tsv'), 'a\tsid-a\tauto\t/a\n')
  const nyt = cwd => { y.istunto('a', { cwd: join(y.juuri, cwd) }, 'uusi-sid'); return y.tila(join(y.juuri, 'oma/.git/tiimi')).agentit[0].tila }
  assert.equal(nyt('toinen/Repo'), 'kaatunut'); assert.equal(nyt('oma-tyopuu'), 'odottaa'); assert.equal(nyt('oma'), 'odottaa')
  // git worktree.useRelativePaths: polku on suhteessa .git-tiedoston kansioon
  mkdirSync(join(y.juuri, 'toinen/tyopuu')); writeFileSync(join(y.juuri, 'toinen/tyopuu/.git'), 'gitdir: ../Repo/.git/worktrees/tyopuu\n'); assert.equal(nyt('toinen/tyopuu'), 'kaatunut')
})

test('ohjausmerkit, muotoilukoodit ja katkaistu emoji eivät päädy näkymiin', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a')
  y.loki('a', puhe('m1', '\u001b]0;otsikko\u0007\u001b[1mVa\u0085lmis\u009b\u001b[0m') + loppu)
  const [a] = y.tila().agentit, l = y.lue('sid-a'); assert.equal(a.toiminta, 'Va lmis'); assert.equal(l.raportit[0].teksti, 'Valmis')
  y.loki('a', puhe('m1', '😀'.repeat(100)) + loppu); assert.equal(y.tila().agentit[0].toiminta, '😀'.repeat(100))
  y.loki('a', puhe('m1', `${'a'.repeat(39999)}😀b`) + loppu); assert.ok(y.lue('sid-a').raportit[0].teksti.isWellFormed?.() ?? true)
})

test('tiivistys ei ole ohje, jatketun aliagentin välivaihe ei ole raportti eikä null-rivi kaada', t => {
  const y = ymparisto(t, ['a']); y.kokoonpano(['a']); y.istunto('a')
  y.loki('a', puhe('m1', 'Valmis') + loppu + 'null\n' + rivi({ type: 'assistant', message: { content: [null] } }) + rivi({ type: 'user', isCompactSummary: true, message: { content: 'This session is being continued' } }))
  assert.equal(y.tila().agentit[0].toiminta, 'tiivisti keskustelunsa'); assert.deepEqual(y.lue('sid-a').raportit.map(r => r.teksti), ['Valmis'])
  y.ali('a', 'v', { description: 'V', finished: true }, teko('m1', 'SubagentHandback', { message: 'Raportti' }) + puhe('m2', 'Katson ensin.'))
  const meta = join(y.juuri, 'projects/p/sid-a/subagents/agent-v.meta.json'), vanha = new Date(Date.now() - 300e3); utimesSync(meta, vanha, vanha)
  assert.deepEqual(y.lue('sid-a', 'v').raportit.map(r => r.teksti), ['Raportti'])
})
