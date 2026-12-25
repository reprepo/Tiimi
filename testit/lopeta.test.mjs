// tiimi lopeta, lisäys käynnissä olevaan tiimiin ja viestit. Aja: node --test testit/lopeta.test.mjs
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, nuku, rivit, odota, ymparisto } from './ymparisto.mjs'

test('lopeta sulkee agentin, jonka ikkunan käyttäjä on liittänyt omaan tmux-istuntoonsa', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-session', '-d', '-s', 'oma', `'${SLEEP}' 60`); y.tmux('link-window', '-d', '-s', `=${y.istunto}:=lisays-1`, '-t', '=oma:')
  y.ok('lopeta', '--kylla'); assert.deepEqual(rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{@tiimi}')), ['oma|'])
})

test('lopeta sulkee siirretynkin agentin, kun se ajetaan tiimin omasta tmux-ikkunasta', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); y.tmux('new-session', '-d', '-s', 'muu', `'${SLEEP}' 60`); y.tmux('join-pane', '-d', '-s', `=${y.istunto}:=lisays-1`, '-t', '=muu:')
  y.tmux('new-window', '-d', '-t', `=${y.istunto}:`, '-n', 'oma', '-c', y.repo, `'${KOMENTO}' lopeta --kylla`)
  await odota(() => rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{@tiimi}')).join() === 'muu|', 'siirretty agentti sulkeutuu')
})

test('lopeta pysäyttää myös taustalle siirtyneen agentin, ja jatka avaa sen uuden keskustelun', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '2')
  const taustalle = async (nimi, uusi) => { y.tmux('send-keys', '-t', `=${y.istunto}:=${nimi}`, `/background ${uusi}`, 'Enter'); await odota(() => y.agentit()[nimi] === 'toissa', `${nimi} siirtyy taustalle`) }
  const elossa = sid => { try { process.kill(Number(readFileSync(join(y.koti, `tausta-ty-${sid}`), 'utf8')), 0); return true } catch { return false } }
  await taustalle('katselmus', 'uusi-k'); await taustalle('lisays-1', 'uusi-1'); await taustalle('lisays-2', 'uusi-2')
  assert.match(y.ok('jatka', '--ei-liity'), /katselmus on käynnissä[^]*lisays-1 on käynnissä[^]*lisays-2 on käynnissä/)
  assert.doesNotMatch(y.ok('lopeta', 'lisays-2', '--kylla'), /Huom/); await odota(() => !elossa('uusi-2'), 'lisays-2 pysähtyy'); assert.deepEqual([elossa('uusi-1'), elossa('uusi-k')], [true, true])
  y.tmux('kill-pane', '-t', `=${y.istunto}:=katselmus`); assert.equal(y.agentit().katselmus, 'toissa', 'agentti työskentelee ilman ruutua')
  assert.match(y.aja('avaa', 'katselmus').virhe, /katselmus työskentelee taustalla ilman ruutua: claude attach ty-uusi-k/)
  const kutsuja = y.kutsut().length; assert.match(y.ok('--ei-liity', '--katselmus', 'uusi tehtävä'), /katselmus työskentelee taustalla/); assert.equal(y.kutsut().length, kutsuja)
  const jatko = y.ok('jatka', '--ei-liity'); assert.match(jatko, /katselmus työskentelee taustalla[^]*claude attach ty-uusi-k[^]*claude stop ty-uusi-k/); assert.doesNotMatch(jatko, /katselmus jatkaa/); assert.ok(jatko.split('\n').every(r => r.length <= 80))
  await nuku(300); assert.equal(y.kutsut().length, kutsuja, 'claude --resume ei avaisi käynnissä olevaa taustaistuntoa'); assert.ok(elossa('uusi-k'))
  const ulos = y.ok('lopeta', '--kylla'); assert.match(ulos, /lisays-1 \(taustalla\)/); assert.doesNotMatch(ulos, /Huom/); await odota(() => !elossa('uusi-1') && !elossa('uusi-k'), 'muut pysähtyvät')
  const ennen = y.kutsut().length; y.ok('jatka', '--ei-liity'); await odota(() => y.kutsut().length === ennen + 2, 'palautus')
  assert.deepEqual(y.kutsut().slice(ennen).map(k => k.slice(0, 2)).sort(), [['--resume', 'uusi-1'], ['--resume', 'uusi-k']])
})

test('uusi tiimi ei käynnisty, kun edellisen agentti työskentelee taustalla: sitä ei enää löytäisi mikään', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t), uusi = () => y.aja('--ei-liity', '--ei-katselmusta', '--ei-jahtia', '1'); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); const alussa = y.kokoonpano()
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/background uusi', 'Enter'); await odota(() => y.agentit()['lisays-1'] === 'toissa', 'siirto'); y.tmux('kill-session', '-t', `=${y.istunto}`)
  const r = uusi(); assert.equal(r.koodi, 1); assert.match(r.virhe, /taustalla: lisays-1\.\n  Katso ne: claude agents\n  Sulje ne: tiimi lopeta\n/); assert.deepEqual(y.kokoonpano(), alussa); assert.equal(y.kutsut().length, 1)
  assert.match(y.ok('lopeta', '--kylla'), /lisays-1 \(taustalla\)/); assert.equal(uusi().koodi, 0)
})

test('lopeta ilman vahvistusta kertoo, ettei mitään suljettu', async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1')
  for (const a of [[], ['lisays-1']]) {
    const r = y.aja('lopeta', ...a); assert.equal(r.koodi, 1); assert.match(r.virhe, /ei suljettu, koska vahvistusta ei saatu/)
    assert.match(y.ok('lopeta', ...a, { syote: 'e\n' }), /Ei suljettu\./) // käyttäjä vastasi itse
  }
  assert.deepEqual(y.agentit(), { 'lisays-1': 'odottaa' })
})

test('kun kaikki agentit ovat taustalla ilman ruutua, näkymä ja jatka neuvovat oikein', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-katselmusta', '--ei-jahtia', '1'); y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/background uusi', 'Enter'); await odota(() => y.agentit()['lisays-1'] === 'toissa', 'siirto')
  const pid = Number(readFileSync(join(y.koti, 'tausta-ty-uusi'), 'utf8')); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } }); y.tmux('kill-session', '-t', `=${y.istunto}`)
  const ruutu = () => y.kayttajanTmux('capture-pane', '-p', '-t', '=oma:'), oma = komento => y.kayttajanTmux('new-session', '-d', '-s', 'oma', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' ${komento}; echo "koodi $?"; exec '${SLEEP}' 60`)
  oma('katso'); await odota(() => /lisays-1/.test(ruutu()), 'tiimi katso avautuu'); y.kayttajanTmux('send-keys', '-t', '=oma:', 'a'); await odota(() => /Istunnolla ei ole ikkunaa/.test(ruutu()), 'näppäin a vastaa')
  assert.match(ruutu(), /ikkunaa · työskentelee taustalla: claude attach ty-uusi/); y.kayttajanTmux('kill-session', '-t', '=oma')
  oma('jatka'); await odota(() => /koodi \d/.test(ruutu()), 'jatka päättyy'); assert.match(ruutu(), /claude attach ty-uusi[^]*Yhtään ruutua ei ole auki[^]*koodi 0/); assert.equal(y.kutsut().length, 1); process.kill(pid, 0)
})

test('käyttäjän itse jatkama ja taustalle siirtämä keskustelu ei ole agentti', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const sid = y.kokoonpano()[0][1]; assert.equal(y.kokoonpano()[0][0], 'katselmus')
  y.tmux('kill-pane', '-t', `=${y.istunto}:=katselmus`); await odota(() => y.agentit().katselmus === 'kaatunut', 'ruutu sulkeutuu')
  y.tmux('new-session', '-d', '-s', 'oma', '-c', y.repo, `'${join(y.juuri, 'bin/claude')}' --resume ${sid} -n omani`); await odota(() => y.kutsut().length === 3, 'oma Claude'); y.tmux('send-keys', '-t', '=oma:', '/background omabg', 'Enter')
  await odota(() => existsSync(join(y.koti, 'tausta-ty-omabg')), 'siirto'); await nuku(200); const pid = Number(readFileSync(join(y.koti, 'tausta-ty-omabg'), 'utf8')); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } })
  const lista = y.ok('agentit'); assert.match(lista, /^katselmus +kaatunut.*jatkuu taustalla: claude agents/m); assert.doesNotMatch(lista, /tiimi jatka/)
  assert.match(y.aja('avaa', 'katselmus').virhe, /keskustelu jatkuu taustalla: claude agents/)
  y.tmux('new-session', '-d', '-s', 'katso', '-x', '80', '-y', '20', '-c', y.repo, `'${KOMENTO}' katso`); const ruutu = () => y.tmux('capture-pane', '-p', '-t', '=katso:')
  await odota(() => /✗ katselmus/.test(ruutu()), 'tiimi katso avautuu'); y.tmux('send-keys', '-t', '=katso:', 'a'); await odota(() => /Istunnolla ei ole ikkunaa/.test(ruutu()), 'näppäin a vastaa')
  assert.match(ruutu(), /ikkunaa · jatkuu taustalla: claude agents/); assert.doesNotMatch(ruutu(), /tiimi jatka/); y.tmux('kill-session', '-t', '=katso')
  // Siirtäjä ei selviä, joten taustaistunnosta vain kerrotaan: sitä ei pysäytetä, eikä sen rinnalle avata toista.
  const huom = y.ok('jatka', '--ei-liity'); assert.match(huom, /katselmus keskustelu jatkuu taustalla\.\n[^]*toista ei avata sen rinnalle[^]*\n  Pysäytä: claude stop ty-omabg\n/); assert.ok(huom.split('\n').every(r => r.length <= 80), huom); await nuku(300); assert.equal(y.kutsut().length, 3); assert.equal(y.kokoonpano()[0][1], sid)
  const loppu = y.ok('lopeta', '--kylla'); assert.match(loppu, /joten sitä ei pysäytetty\.\n  Katso: claude agents\n  Pysäytä: claude stop ty-\w+\n/); await nuku(200); process.kill(pid, 0)
  assert.ok(!y.kutsut().some(k => k[0] === 'stop'))
})

for (const luettu of [true, false]) test(`/background <tehtävä> päättää ruudun Clauden: taustatyö on yhä agentti${luettu ? '' : ', vaikka tilaa ei ole luettu ennen siirtoa'}`, { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); writeFileSync(join(y.koti, 'siirto-paattaa'), ''); await y.kaynnista('--ei-jahtia', '1'); if (luettu) y.agentit()
  y.tmux('send-keys', '-t', `=${y.istunto}:=katselmus`, '/background agbg', 'Enter'); const tiedosto = join(y.koti, 'tausta-ty-agbg')
  await odota(() => existsSync(tiedosto), 'siirto'); await nuku(300); const pid = Number(readFileSync(tiedosto, 'utf8')); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } })
  await odota(() => existsSync(join(y.repo, '.git/tiimi/paattyi-katselmus')), 'ruudun Claude päättyy'); await odota(() => y.agentit().katselmus === 'toissa', 'taustatyö näkyy')
  if (!luettu) writeFileSync(join(y.koti, '.claude/projects/p/agbg.jsonl'), '{"type":"derived-from"}\n') // taustalla ei ole vielä vastausta
  const jatko = y.ok('jatka', '--ei-liity'); assert.match(jatko, /katselmus työskentelee taustalla[^]*claude attach ty-agbg/); assert.match(jatko, /Käynnistetty uudelleen 0 istuntoa/)
  await nuku(300); assert.equal(y.kutsut().length, 2, 'jatka ei avaa taustaistuntoa eikä vanhaa keskustelua sen rinnalle'); process.kill(pid, 0); assert.equal(y.agentit().katselmus, 'toissa')
  assert.doesNotMatch(y.ok('lopeta', '--kylla'), /Huom/); await odota(() => { try { process.kill(pid, 0); return false } catch { return true } }, 'taustatyö pysähtyy')
})

test('päättymishetki todistaa vain agentin oman siirron: käyttäjän siitä jatkama ja taustalle siirtämä keskustelu ei ole agentti', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); writeFileSync(join(y.koti, 'siirto-paattaa'), ''); await y.kaynnista('--ei-jahtia', '1')
  const siirra = async (ruutu, uusi) => {
    y.tmux('send-keys', '-t', ruutu, `/background ${uusi}`, 'Enter'); const tiedosto = join(y.koti, `tausta-ty-${uusi}`)
    await odota(() => existsSync(tiedosto), 'siirto'); await nuku(300); const pid = Number(readFileSync(tiedosto, 'utf8')); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } }); return pid
  }
  const agentin = await siirra(`=${y.istunto}:=katselmus`, 'agbg'); await odota(() => existsSync(join(y.repo, '.git/tiimi/paattyi-katselmus')), 'ruudun Claude päättyy'); process.kill(agentin); await nuku(1100) // tilaa ei lueta ennen lopetusta: työnumero ei ole muistissa
  y.tmux('new-session', '-d', '-s', 'oma', '-c', y.repo, `'${join(y.juuri, 'bin/claude')}' --resume agbg -n omani; exec '${SLEEP}' 60`); await odota(() => y.kutsut().length === 3, 'oma Claude')
  const oma = await siirra('=oma:', 'omac')
  process.kill(oma, 0) // jäljitelmän taustaistunto on elossa ennen lopetusta
  assert.match(y.ok('lopeta', '--kylla'), /claude stop ty-omac/); await nuku(200); process.kill(oma, 0); assert.ok(!y.kutsut().some(k => k[0] === 'stop'))
})

test('käyttäjän siirto suljetun agentin ruudussa ei ole agentti, vaikka agentin päättymishetki on kirjattu', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '1'); const sid = y.kokoonpano()[0][1], ruutu = `=${y.istunto}:=katselmus`
  y.tmux('send-keys', '-t', ruutu, 'sulje', 'Enter'); await odota(() => y.agentit().katselmus === 'kaatunut', 'agentti sulkeutuu'); await nuku(3500)
  y.tmux('new-session', '-d', '-s', 'oma', '-c', y.repo, `'${join(y.juuri, 'bin/claude')}' --resume ${sid} -n omani`); await odota(() => y.kutsut().length === 3, 'oma Claude'); y.tmux('send-keys', '-t', '=oma:', '/background omabg', 'Enter')
  const tiedosto = join(y.koti, 'tausta-ty-omabg'); await odota(() => existsSync(tiedosto), 'siirto'); await nuku(300); const pid = Number(readFileSync(tiedosto, 'utf8')); t.after(() => { try { process.kill(pid) } catch { /* jo päättynyt */ } })
  assert.match(y.ok('lopeta', '--kylla'), /joten sitä ei pysäytetty\.\n  Katso: claude agents\n  Pysäytä: claude stop ty-\w+\n/); await nuku(200); process.kill(pid, 0); assert.ok(!y.kutsut().some(k => k[0] === 'stop'))
})

test('lopeta sulkee taustaistunnot, vaikka agenttien ruudut on jo suljettu, ja kertoo, jos pysäytys ei onnistu', { skip: !existsSync('/proc/self/stat') }, async t => {
  const y = ymparisto(t); await y.kaynnista('--ei-jahtia', '--ei-katselmusta', '1')
  y.tmux('send-keys', '-t', `=${y.istunto}:=lisays-1`, '/background uusi', 'Enter'); await odota(() => y.agentit()['lisays-1'] === 'toissa', 'siirto')
  y.tmux('kill-session', '-t', `=${y.istunto}`); const pid = Number(readFileSync(join(y.koti, 'tausta-ty-uusi'), 'utf8'))
  writeFileSync(join(y.koti, 'pysaytys-ei-onnistu'), ''); assert.match(y.ok('lopeta', '--kylla'), /lisays-1 jatkaa taustalla[^]*claude stop ty-uusi/); process.kill(pid, 0)
  rmSync(join(y.koti, 'pysaytys-ei-onnistu')); y.ok('jatka', '--ei-liity'); assert.doesNotMatch(y.ok('lopeta', '--kylla'), /Huom/)
  await odota(() => { try { process.kill(pid, 0); return false } catch { return true } }, 'taustaistunto pysähtyy')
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
  assert.match(y.ok('lopeta', 'lisays-1', { syote: 'e\n' }), /Ei suljettu/); assert.equal(y.aja('lopeta', 'lisays-1').koodi, 1) // ei vastausta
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
