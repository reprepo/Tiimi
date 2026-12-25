// Gemini-tiimin tilan lukeminen, tilarivi ja johtajan seuranta. Aja: node --test testit/
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const aika = '2026-01-01T10:00:00Z'
let askel = 0
const rivi = o => `${JSON.stringify({ step_index: askel++, created_at: aika, status: 'DONE', ...o })}\n`
const vastaus = (content, ...kutsut) => rivi({ source: 'MODEL', type: 'PLANNER_RESPONSE', ...(content ? { content } : {}), ...(kutsut.length ? { tool_calls: kutsut.map(([name, a]) => ({ name, args: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, JSON.stringify(v)])) })) } : {}) })
const ohje = t => rivi({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${t}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>` })

function ymparisto(t, ikkunat = ['a']) {
  const juuri = mkdtempSync(join(tmpdir(), 'tiimi-gemini-'))
  t.after(() => rmSync(juuri, { recursive: true, force: true }))
  for (const d of ['tila/gemini', 'bin', 'agy', 'osat', 'claude']) mkdirSync(join(juuri, d), { recursive: true })
  cpSync(join(REPO, 'yhteinen'), join(juuri, 'osat'), { recursive: true })
  writeFileSync(join(juuri, 'bin/tmux'), `#!/bin/sh\nprintf '|||%%1 |100|%s|\\n' ${ikkunat.join(' ')}\n`); chmodSync(join(juuri, 'bin/tmux'), 0o755)
  writeFileSync(join(juuri, 'tila/ohjelma'), 'gemini\n')
  writeFileSync(join(juuri, 'tila/kokoonpano.tsv'), ikkunat.map(n => `${n}\tuuid-${n}\toletus\t/${n}\n`).join(''))
  const env = { ...process.env, HOME: juuri, CLAUDE_CONFIG_DIR: join(juuri, 'claude'), TIIMI_GEMINI_KOTI: join(juuri, 'agy'), TIIMI_SEURANTAVALI_MS: '50', NO_COLOR: '1', PATH: `${join(juuri, 'bin')}:${process.env.PATH}` }
  const aja = (skripti, args, muut = {}) => execFileSync(process.execPath, [join(juuri, 'osat', skripti), ...args], { env: { ...env, ...muut.env }, input: muut.syote, encoding: 'utf8', timeout: 10e3 })
  const tiimi = [join(juuri, 'tila'), 'Repo', 'tiimi-Repo']
  return {
    juuri, env, aja, tiimi,
    loki: (sid, sisalto) => { const d = join(juuri, 'agy/brain', sid, '.system_generated/logs'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'transcript.jsonl'), sisalto) },
    kirjaa: (nimi, o) => writeFileSync(join(juuri, 'tila/gemini', `${nimi}.json`), JSON.stringify({ kaynnistetty: Date.now() - 60e3, sid: `sid-${nimi}`, pid: process.pid, tila: 'idle', lupa: false, vaihtui: 7, ...o })),
    tila: () => JSON.parse(aja('agentit.mjs', ['tila', ...tiimi, '--json'])),
    lue: (...a) => JSON.parse(aja('agentit.mjs', ['lue', ...a])),
  }
}

test('tilat: töissä, odottaa, lupapyyntö, avoin kysymys ja kaatunut', t => {
  const y = ymparisto(t), nyt = () => { const [a] = y.tila().agentit; return [a.tila, a.syy] }
  assert.deepEqual(nyt(), ['kaynnistyy', ''])
  y.loki('sid-a', ohje('/lisays') + vastaus('', ['run_command', { CommandLine: 'cd /x && npm test' }]))
  y.kirjaa('a', { tila: 'working' }); assert.deepEqual(nyt(), ['toissa', ''])
  y.kirjaa('a', { tila: 'tool_use', lupa: true }); assert.deepEqual(nyt(), ['tarvitsee', 'lupapyyntö'])
  y.loki('sid-a', vastaus('', ['ask_question', { questions: [{ question: 'A vai B?', options: ['A', 'B'] }] }]))
  y.kirjaa('a', { tila: 'tool_use' }); assert.deepEqual(nyt(), ['tarvitsee', 'kysymys'])
  y.loki('sid-a', vastaus('', ['ask_question', { questions: [{ question: 'A vai B?' }] }]) + rivi({ type: 'GENERIC', content: 'A' }) + vastaus('Valitsit A:n.'))
  y.kirjaa('a', {}); assert.deepEqual(nyt(), ['odottaa', ''])
  y.kirjaa('a', { pid: 2 ** 22 + 1 }); assert.deepEqual(nyt(), ['kaatunut', ''])
  y.kirjaa('a', { pid: -1 }); assert.deepEqual(nyt(), ['kaynnistyy', '']) // tiimi jatka käynnistää uudestaan
})

test('käynnistys, joka ei etene, pyytää käyttäjää', t => {
  const y = ymparisto(t); writeFileSync(join(y.juuri, 'tila/gemini/a.json'), JSON.stringify({ kaynnistetty: Date.now() - 200e3 }))
  assert.deepEqual([y.tila().agentit[0].tila, y.tila().agentit[0].syy], ['tarvitsee', 'käynnistys ei etene'])
})

test('raportit: vuoron viimeinen viesti ja viestit muille, ei välivaiheita', t => {
  const y = ymparisto(t)
  y.loki('sid-a', ohje('/katselmus') + vastaus('Katson ensin.', ['read_file', { Path: '/x/y.ts' }]) + vastaus('Löytyi yksi vika.')
    + ohje('[Viesti istunnolta "johtaja", ei käyttäjältä]\nTilanne?') + vastaus('', ['run_command', { CommandLine: 'tiimi viesti johtaja "Haara valmis: feat/a"' }]))
  const l = y.lue('sid-a')
  assert.deepEqual(l.raportit.map(r => [r.laji, r.kenelle, r.teksti]), [['viesti', 'johtaja', 'Haara valmis: feat/a'], ['raportti', '', 'Löytyi yksi vika.']])
  assert.deepEqual(l.vaiheet.map(v => v.teksti), ['ohje: /katselmus', 'Katson ensin.', 'luki tiedoston y.ts', 'Löytyi yksi vika.', 'sai viestin: johtaja', 'viesti → johtaja: Haara valmis: feat/a'])
})

test('aliagentti näkyy vanhempansa alla ja valmistuu luovutukseen', t => {
  const y = ymparisto(t); y.kirjaa('a', {})
  y.loki('sid-a', vastaus('', ['invoke_subagent', { Role: 'Verkkopelin metsästys', Prompt: 'Etsi', TypeName: 'metsastaja' }]) + rivi({ type: 'GENERIC', content: 'Created At: x\nCreated the following subagent:\n{\n  "conversationId":  "ali-1"\n}' }) + vastaus('Odotan.'))
  y.loki('ali-1', vastaus('', ['run_command', { CommandLine: 'npm test' }]))
  let [a] = y.tila().agentit
  assert.equal(a.tila, 'toissa'); assert.deepEqual(a.alit.map(x => [x.kuvaus, x.tila, x.toiminta]), [['Verkkopelin metsästys', 'toissa', 'npm test']])
  y.loki('ali-1', vastaus('', ['send_message', { Recipient: 'sid-a', Message: 'Löytyi kaksi vikaa.' }]) + vastaus('Raportti lähetetty.'))
  ;[a] = y.tila().agentit
  assert.deepEqual([a.tila, a.alit[0].tila], ['odottaa', 'valmis'])
})

test('tilarivi kirjaa tilan ilman tilin tietoja ja näyttää johtajalle yhteenvedon', t => {
  const y = ymparisto(t), syote = JSON.stringify({ conversation_id: 'sid-a', agent_state: 'working', tool_confirmation_pending: true, email: 'joku@example.com' })
  mkdirSync(join(y.juuri, 'agy'), { recursive: true }); writeFileSync(join(y.juuri, 'agy/settings.json'), JSON.stringify({ statusLine: { type: 'command', command: 'echo oma rivi' } }))
  assert.equal(y.aja('tilarivi.mjs', [], { syote, env: { TIIMI_NIMI: 'a', TIIMI_TILAKANSIO: join(y.juuri, 'tila') } }), 'oma rivi')
  const kirjattu = readFileSync(join(y.juuri, 'tila/gemini/a.json'), 'utf8')
  assert.ok(!kirjattu.includes('example')); assert.equal(JSON.parse(kirjattu).lupa, true)
  y.loki('sid-a', ohje('x')); y.kirjaa('a', { tila: 'tool_use', lupa: true })
  mkdirSync(join(y.juuri, 'osat/johtajat')); writeFileSync(join(y.juuri, 'osat/johtajat/sid-j.json'), JSON.stringify({ tilakansio: y.tiimi[0], repo: y.tiimi[1], istunto: y.tiimi[2] }))
  const ulos = y.aja('tilarivi.mjs', [], { syote: JSON.stringify({ conversation_id: 'sid-j' }) }).split('\n')
  assert.equal(ulos[0], 'oma rivi'); assert.match(ulos[1], /^Tiimi {2}a odottaa sinua · 0 töissä/); assert.match(ulos[2], /a: lupapyyntö \(tiimi avaa a\)/)
  assert.equal(y.aja('tilarivi.mjs', [], { syote: JSON.stringify({ conversation_id: 'joku-muu' }) }), 'oma rivi')
})

test('hidas oma tilarivi katkaistaan, vaikka sen lapsiprosessi pitää putken auki', t => {
  const y = ymparisto(t), alku = Date.now()
  writeFileSync(join(y.juuri, 'agy/settings.json'), JSON.stringify({ statusLine: { command: 'echo alku; sleep 8; echo loppu' } }))
  assert.equal(y.aja('tilarivi.mjs', [], { syote: '{}', env: { TIIMI_OMA_TILARIVI_MS: '300' } }), 'alku')
  assert.ok(Date.now() - alku < 4000)
})

test('tiimi katso: pitkä yhteenveto mahtuu 80 merkin terminaaliin', async t => {
  const nimet = ['katselmus', 'suorituskykyvahti', 'lisays-1', 'lisays-2'], y = ymparisto(t, nimet)
  for (const n of nimet) y.kirjaa(n, { lupa: true })
  y.tila() // kaatunut tunnistetaan, kun istunto on nähty
  for (const n of nimet.slice(2)) y.kirjaa(n, { pid: 2 ** 22 + 1 })
  writeFileSync(join(y.juuri, 'tila/paatokset.tsv'), '1\ta\tYksi?\n2\tb\tKaksi?\n')
  // Oikea tmux omalla palvelimellaan on terminaali; ymparisto() panee polkuun jäljitelmän.
  const tmux = execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim(), aja = (...a) => execFileSync(tmux, ['-S', join(y.juuri, 's'), ...a], { env: { ...y.env, TMUX: '' }, encoding: 'utf8' })
  aja('new-session', '-d', '-s', 'koe', '-x', '80', '-y', '24', `"${process.execPath}" "${join(y.juuri, 'osat/katso.mjs')}" "${y.tiimi[0]}" Repo tiimi-Repo tiimi`)
  let naytto = ''
  try {
    for (let i = 0; i < 50 && !naytto.includes('q lopeta'); i++) { await new Promise(r => setTimeout(r, 100)); naytto = aja('capture-pane', '-p', '-t', 'koe') }
  } finally { aja('kill-server') } // ennen kuin ymparisto() poistaa kansion
  const rivit = naytto.split('\n')
  // Nimet eivät mahdu, joten niiden tilalla on määrä ja kaikki huomiota vaativa näkyy.
  assert.equal(rivit[0], 'Tiimi Repo  2 odottaa sinua · 2 kaatunutta · 2 päätöstä sinulle · 0 töissä'); assert.equal(rivit[1], '')
  assert.ok(rivit.every(r => [...r].length <= 80)); assert.match(naytto, /^! suorituskykyvahti {2}odottaa sinua: lupapyyntö *$/m); assert.match(naytto, /palauta: tiimi jatka/)
  assert.match(naytto, /\? a: Yksi\?/)
})

test('johtajan tilarivi mahtuu ikkunaan ja neuvoo, miten jatketaan', t => {
  const y = ymparisto(t, ['suorituskykyvahti', 'lisays-1']); y.kirjaa('suorituskykyvahti', { lupa: true }); y.kirjaa('lisays-1', {}); y.tila(); y.kirjaa('lisays-1', { pid: 2 ** 22 + 1 })
  writeFileSync(join(y.juuri, 'tila/paatokset.tsv'), '1\ta\tYksi?\n')
  mkdirSync(join(y.juuri, 'osat/johtajat')); writeFileSync(join(y.juuri, 'osat/johtajat/sid-j.json'), JSON.stringify({ tilakansio: y.tiimi[0], repo: y.tiimi[1], istunto: y.tiimi[2] }))
  const ulos = y.aja('tilarivi.mjs', [], { syote: JSON.stringify({ conversation_id: 'sid-j', terminal_width: 80 }) }).split('\n')
  assert.ok(ulos.every(r => [...r].length <= 80), ulos.join('\n'))
  assert.equal(ulos.at(-1), '  avaa lista: tiimi katso · palauta: /tiimi jatka · vastaa: /tiimi päätökset')
})

test('seuranta palauttaa viestin ja tapahtuman, kunkin kerran', t => {
  const y = ymparisto(t), d = join(y.juuri, 'tila/viestit/johtaja'); mkdirSync(d, { recursive: true })
  y.kirjaa('a', {}); y.loki('sid-a', vastaus('Valmis.'))
  writeFileSync(join(d, '1.txt'), '[Viesti istunnolta "a", ei käyttäjältä]\nHaara valmis\n')
  assert.match(y.aja('seuraa.mjs', y.tiimi), /Haara valmis\n\nKäsittele nämä ja käynnistä seuranta uudestaan/)
  y.kirjaa('a', { lupa: true }); assert.match(y.aja('seuraa.mjs', y.tiimi), /\[Tiimin tapahtuma\] a odottaa käyttäjää: lupapyyntö/)
  assert.match(y.aja('seuraa.mjs', [...y.tiimi, '--heti']), /Ei uusia/)
  assert.deepEqual(readdirSync(join(d, 'luetut')), ['1.txt'])
})

test('Gemini-roolit on tuotettu Claude-rooleista', () => {
  const r = spawnSync(process.execPath, [join(REPO, 'tyokalut/gemini-roolit.mjs'), '--tarkista'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr); assert.ok(existsSync(join(REPO, 'gemini/config/skills/tiimi/SKILL.md')))
})

test('viestikomennosta luetaan vain vastaanottaja ja teksti', t => {
  const y = ymparisto(t), luetut = komento => { y.loki('sid-a', vastaus('', ['run_command', { CommandLine: komento }])); return y.lue('sid-a').raportit.map(r => [r.kenelle, r.teksti]).reverse() }
  assert.deepEqual(luetut('tiimi viesti johtaja "Valmis" && git status'), [['johtaja', 'Valmis']])
  assert.deepEqual(luetut('cd /x && ~/.local/bin/tiimi viesti "lisays-1" "Sanoi \\"ok\\" ja \\`x\\`" 2>&1'), [['lisays-1', 'Sanoi "ok" ja `x`']])
  assert.deepEqual(luetut("tiimi viesti johtaja 'It'\\''s'"), [['johtaja', "It's"]])
  assert.deepEqual(luetut("tiimi viesti johtaja - <<'EOF'\nRivi \"1\"\nRivi 2\nEOF"), [['johtaja', 'Rivi "1"\nRivi 2']])
  assert.deepEqual(luetut('tiimi viesti johtaja "$(cat <<\'EOF\'\nSanoi "ok"\nEOF\n)"'), [['johtaja', 'Sanoi "ok"']])
  assert.deepEqual(luetut('cat x | tiimi viesti johtaja -'), [['johtaja', '(teksti annettiin syötteenä)']])
  assert.deepEqual(luetut('tiimi viesti a "eka"; tiimi viesti b "toka"'), [['a', 'eka'], ['b', 'toka']])
  assert.deepEqual(luetut('grep -rn "tiimi viesti johtaja" gemini/'), [])
  assert.deepEqual(luetut('git status;\n  tiimi viesti \\\n  "lisays-1" \\\n  "Jatkuu"'), [['lisays-1', 'Jatkuu']])
  const alku = Date.now(); for (const pitka of ['\n'.repeat(1e5), '('.repeat(1e5), `tiimi viesti a - <<EOF\n${'\n'.repeat(1e5)}`, `tiimi viesti a "${'x'.repeat(1e6)}`]) luetut(pitka)
  assert.ok(Date.now() - alku < 5000, 'pitkä komento ei jumita lukijaa')
})

test('epäonnistunut käynnistys ei siirrä aliagenttien nimiä', t => {
  const y = ymparisto(t); y.kirjaa('a', {})
  const tilaa = Role => vastaus('', ['invoke_subagent', { Role, Prompt: 'x' }])
  y.loki('sid-a', 'null\n' + tilaa('Eka') + rivi({ type: 'GENERIC', content: 'Error: failed' }) + tilaa('Toka') + rivi({ type: 'GENERIC', content: 'Created the following subagent:\n{"conversationId": "ali-2"}' }))
  y.loki('ali-2', vastaus('', ['run_command', { CommandLine: 'x' }]))
  assert.deepEqual(y.tila().agentit[0].alit.map(x => x.kuvaus), ['Toka'])
})

test('samassa vastauksessa epäonnistunut tilaus ei siirrä aliagenttien nimiä', t => {
  const y = ymparisto(t); y.kirjaa('a', {})
  const tilaus = Role => ['invoke_subagent', { Role, Prompt: 'x' }], luotu = id => rivi({ type: 'GENERIC', content: `Created the following subagent:\n{"conversationId": "${id}"}` }), muu = content => rivi({ type: 'GENERIC', content })
  y.loki('sid-a', vastaus('', ['list_dir', { Path: '/x' }], tilaus('Eka'), tilaus('Toka'), tilaus('Kolmas')) + muu('a.txt') + muu('failed') + luotu('ali-2') + luotu('ali-3'))
  for (const id of ['ali-2', 'ali-3']) y.loki(id, vastaus('', ['run_command', { CommandLine: 'x' }]))
  assert.deepEqual(y.tila().agentit[0].alit.map(x => x.kuvaus).sort(), ['Kolmas', 'Toka'])
})

test('jatketun istunnon vanha kesken jäänyt aliagentti ei näy töissä', t => {
  const y = ymparisto(t)
  y.loki('sid-a', vastaus('', ['invoke_subagent', { Role: 'Eka', Prompt: 'x' }]) + rivi({ type: 'GENERIC', content: 'Created the following subagent:\n{"conversationId": "ali-1"}' }) + vastaus('Odotan.'))
  y.loki('ali-1', vastaus('', ['run_command', { CommandLine: 'x' }]))
  const nyt = kaynnistetty => { y.kirjaa('a', { kaynnistetty }); const [a] = y.tila().agentit; return [a.tila, a.alit[0].tila] }
  assert.deepEqual(nyt(Date.now() - 60e3), ['toissa', 'toissa']); assert.deepEqual(nyt(Date.now() + 1000), ['odottaa', 'keskeytynyt'])
})

test('saman tilan aikana toistuva kaatuminen erottuu edellisestä', t => {
  const y = ymparisto(t), alkoi = kaynnistetty => { y.kirjaa('a', {}); y.tila(); y.kirjaa('a', { pid: 2 ** 22 + 1, kaynnistetty }); const [a] = y.tila().agentit; assert.equal(a.tila, 'kaatunut'); return a.alkoi }
  assert.notEqual(alkoi(1000), alkoi(2000))
})

test('jatketun istunnon toinen kirjautumispyyntö erottuu ensimmäisestä', t => {
  const y = ymparisto(t), alkoi = kaynnistetty => { y.kirjaa('a', { tila: 'authenticating', kaynnistetty }); const [a] = y.tila().agentit; assert.equal(a.syy, 'kirjautuminen'); return a.alkoi }
  assert.notEqual(alkoi(1000), alkoi(2000)); assert.equal(alkoi(2000), alkoi(2000))
})

test('syöte ilman tilaa säilyttää edellisen tilan', t => {
  const y = ymparisto(t); y.kirjaa('a', {}); y.loki('sid-a', vastaus('Valmis.'))
  y.aja('tilarivi.mjs', [], { syote: '{"conversation_id":"sid-a"}', env: { TIIMI_NIMI: 'a', TIIMI_TILAKANSIO: join(y.juuri, 'tila') } })
  assert.equal(JSON.parse(readFileSync(join(y.juuri, 'tila/gemini/a.json'), 'utf8')).tila, 'idle')
})

test('vajaa syöte ei hävitä istunnon tunnistetta eikä käyttäjän omaa tilariviä', t => {
  const y = ymparisto(t), polku = join(y.juuri, 'tila/gemini/a.json')
  y.kirjaa('a', { tila: 'working' })
  writeFileSync(join(y.juuri, 'agy/settings.json'), JSON.stringify({ statusLine: { type: 'command', command: 'echo oma' } }))
  for (const syote of ['', '{"conversation_id":"sid-a","agent_st', 'null', '{"agent_state":"initializing"}', '{"conversation_id":"","agent_state":"idle"}']) {
    assert.equal(y.aja('tilarivi.mjs', [], { syote, env: { TIIMI_NIMI: 'a', TIIMI_TILAKANSIO: join(y.juuri, 'tila') } }), 'oma', syote)
    assert.equal(JSON.parse(readFileSync(polku, 'utf8')).sid, 'sid-a', syote)
  }
})

test('tilarivi toimittaa odottavan viestin git-hakemistosta, josta myös alimoduulin repo löytyy', async t => {
  const y = ymparisto(t), d = join(y.juuri, 'tila/viestit/a'), ulos = join(y.juuri, 'ulos'), komento = join(y.juuri, 'bin/tiimi-koe'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, '1.txt'), 'x')
  writeFileSync(komento, `#!/bin/sh\necho "$* $(pwd -P)" > '${ulos}.uusi'; mv '${ulos}.uusi' '${ulos}'\n`); chmodSync(komento, 0o755)
  y.aja('tilarivi.mjs', [], { syote: JSON.stringify({ conversation_id: 'sid-a', agent_state: 'idle' }), env: { TIIMI_NIMI: 'a', TIIMI_TILAKANSIO: y.tiimi[0], TIIMI_KOMENTO: komento } })
  for (let i = 0; i < 100 && !existsSync(ulos); i++) await new Promise(r => setTimeout(r, 50))
  assert.equal(readFileSync(ulos, 'utf8').trim(), `toimita a ${realpathSync(y.juuri)}`)
})

test('rinnakkaiset seurannat jakavat viestit: mikään ei kaadu eikä katoa', async t => {
  const y = ymparisto(t), d = join(y.juuri, 'tila/viestit/johtaja'); mkdirSync(d, { recursive: true }); y.kirjaa('a', {})
  for (let kierros = 0; kierros < 5; kierros++) {
    for (let i = 0; i < 60; i++) writeFileSync(join(d, `${kierros}-${i}.txt`), `viesti-${kierros}-${i}.`)
    const ulos = await Promise.all([1, 2, 3].map(() => new Promise((ok, ei) => execFile(process.execPath, [join(y.juuri, 'osat/seuraa.mjs'), ...y.tiimi, '--heti'], { env: y.env }, (v, o) => v ? ei(v) : ok(o)))))
    for (let i = 0; i < 60; i++) assert.equal(ulos.join('').split(`viesti-${kierros}-${i}.`).length, 2)
  }
})

test('pois kytketty oma tilarivi ei kytke pois tiimin tilariviä', t => {
  const y = ymparisto(t), polku = join(y.juuri, 'agy/settings.json'); writeFileSync(polku, JSON.stringify({ statusLine: { command: 'echo oma', padding: 1, enabled: false } }))
  const rivi = JSON.parse(y.aja('tilarivi.mjs', ['--asetukset'])).statusLine
  assert.equal(rivi.enabled, undefined); assert.equal(rivi.stack_with_default, true); assert.equal(rivi.padding, 1)
  y.aja('tilarivi.mjs', ['--asenna']); assert.equal(y.aja('tilarivi.mjs', [], { syote: '{}' }), '')
  y.aja('tilarivi.mjs', ['--poista']); assert.equal(JSON.parse(readFileSync(polku, 'utf8')).statusLine.enabled, false)
})

test('tiimi katso palauttaa terminaalin, kun se keskeytetään, eikä sulkeudu lukuvirheeseen', async t => {
  const y = ymparisto(t); y.kirjaa('a', {}); y.loki('sid-a', vastaus('Valmis raportti.'))
  const tmux = execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim(), aja = (...a) => execFileSync(tmux, ['-S', join(y.juuri, 's'), ...a], { env: { ...y.env, TMUX: '' }, encoding: 'utf8' })
  const odota = async ehto => { for (let i = 0; i < 80; i++) { if (ehto()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail(aja('capture-pane', '-p', '-t', 'koe')) }
  const naytto = () => aja('capture-pane', '-p', '-t', 'koe'), loki = join(y.juuri, 'agy/brain/sid-a/.system_generated/logs/transcript.jsonl')
  aja('new-session', '-d', '-s', 'koe', '-x', '80', '-y', '24', `sh -c 'echo $$ > "${y.juuri}/pid"; exec "${process.execPath}" "${join(y.juuri, 'osat/katso.mjs')}" "${y.tiimi[0]}" Repo tiimi-Repo tiimi'; exec sleep 60`)
  try {
    await odota(() => naytto().includes('q lopeta'))
    // Raportin otsikko näkyy jo listassa: vasta alarivi kertoo, että raportti on auki.
    aja('send-keys', '-t', 'koe', 'Enter'); await odota(() => /Valmis raportti\.[^]*Esc takaisin/.test(naytto()))
    rmSync(loki); mkdirSync(loki) // kansion lukeminen epäonnistuu
    await odota(() => naytto().includes('Lokia ei voitu lukea')); assert.match(naytto(), /Valmis raportti\./)
    process.kill(Number(readFileSync(join(y.juuri, 'pid'), 'utf8')), 'SIGINT')
    await odota(() => aja('display-message', '-p', '-t', 'koe', '#{alternate_on} #{cursor_flag}').trim() === '0 1')
  } finally { aja('kill-server') }
})
