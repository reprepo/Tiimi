// Aja: node --test testit/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SKRIPTI = process.env.AGENTIT ?? new URL('../claude/tiimi/agentit.mjs', import.meta.url).pathname
const rivi = o => `${JSON.stringify(o)}\n`
const T0 = Date.parse('2026-01-01T10:00:00Z')
const puhe = (id, teksti) => rivi({ type: 'assistant', uuid: `u-${id}`, timestamp: new Date(T0).toISOString(), message: { id, content: [{ type: 'text', text: teksti }] } })
const teko = (id, name, input) => rivi({ type: 'assistant', uuid: `u-${id}`, timestamp: new Date(T0).toISOString(), message: { id, content: [{ type: 'tool_use', name, input }] } })
const loppu = rivi({ type: 'system', subtype: 'turn_duration', timestamp: new Date(T0).toISOString() })

// Keinotekoinen ~/.claude, tilakansio ja tmux, joka listaa annetut ikkunat.
function ymparisto(t, ikkunat) {
  const juuri = mkdtempSync(join(tmpdir(), 'tiimi-testi-'))
  t.after(() => rmSync(juuri, { recursive: true, force: true }))
  for (const d of ['projects/p', 'sessions', 'tila', 'bin']) mkdirSync(join(juuri, d), { recursive: true })
  writeFileSync(join(juuri, 'bin/tmux'), `#!/bin/sh\nprintf '%s\\n' ${ikkunat.join(' ')}\n`); chmodSync(join(juuri, 'bin/tmux'), 0o755)
  const env = { ...process.env, CLAUDE_CONFIG_DIR: juuri, PATH: `${join(juuri, 'bin')}:${process.env.PATH}` }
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
    tila: () => aja('tila', join(juuri, 'tila'), 'Repo', 'tiimi-Repo', '--json'),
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
