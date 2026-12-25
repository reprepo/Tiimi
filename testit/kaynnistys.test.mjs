// Tiimin käynnistys ja --kuiva. Aja: node --test testit/kaynnistys.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, OSAT, vaihda, rivit, odota, ymparisto, valinta, toinenRepo, YKSI } from './ymparisto.mjs'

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

for (const [mika, riisu] of [['jonka ruutu on merkitty', ''], ['jonka ruutua ei ole vielä merkitty', "set-option -pu -t lisays-1 @tiimi ; set-option -pu -t lisays-1 @tiimi_tila ; set-option -wu -t lisays-1 @tiimi_ikkuna"]]) {
  test(`samannimisen repon tiimi, ${mika}, saa tmux-istunnon nimen kesken käynnistyksen: kumpikin agentti saa oman ikkunan`, t => {
    const y = ymparisto(t), cwd = toinenRepo(y, 'b', 'Koe repo.v1'), estetty = join(y.juuri, 'estetty'), tmux = join(y.juuri, 'bin/tmux'), alussa = join(y.juuri, 'alussa'); mkdirSync(estetty)
    // Toinen tiimi käynnistyy juuri ennen kuin ensimmäinen etsii agenttinsa ruutua.
    writeFileSync(join(estetty, 'tmux'), `#!/bin/bash\nif [[ " $* " = *" set-environment "* ]] && mkdir '${y.juuri}/kerran' 2>/dev/null; then
  (cd '${cwd}' && PATH='${y.env.PATH}' '${KOMENTO}' ${YKSI.join(' ')}) >/dev/null 2>&1
  ${riisu && `'${tmux}' -L tiimi ${riisu.replaceAll('lisays-1', `'=${y.istunto}:=lisays-1'`).replaceAll(' ; ', " ';' ")}`}
  '${tmux}' -L tiimi list-panes -a -F '#{session_path} #{pane_pid}' > '${alussa}'\nfi\nexec '${tmux}' "$@"\n`); chmodSync(join(estetty, 'tmux'), 0o755)
    y.ok(...YKSI, { env: { PATH: `${estetty}:${y.env.PATH}` } })
    const ruudut = rivit(y.tmux('list-panes', '-a', '-F', '#{session_path} #{pane_pid}')), toisen = rivit(readFileSync(alussa, 'utf8'))
    assert.equal(toisen.length, 1); assert.ok(ruudut.includes(toisen[0]), 'toisen repon agentti sulkeutui'); assert.deepEqual(ruudut.map(r => r.replace(/ \d+$/, '')).sort(), [y.repo, cwd].sort())
  })
}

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

// Paljas repo: muoto 'paljas.git' työpuineen vieressä tai kansio, jossa paljas repo on nimellä .git.
function paljas(y, polku = 'paljas.git') {
  const git = join(y.juuri, polku), lisaa = (nimi, ...a) => { const tp = join(y.juuri, nimi); y.git('-C', git, 'worktree', 'add', '-q', tp, ...a); return tp }
  y.git('clone', '-q', '--bare', y.repo, git); return { git, lisaa, tila: join(git, 'tiimi') }
}
for (const [polku, runko] of [['paljas.git', 'paljas.git'], ['projekti/.git', 'projekti'], ['Peli/.bare', 'Peli']]) {
  test(`paljas repo (${polku}): agentit käynnistyvät päähaaran työpuuhun, ajettiinpa komento missä tahansa`, async t => {
    const y = ymparisto(t), p = paljas(y, polku), x = p.lisaa('x', '-b', 'x'), paa = p.lisaa('pää haara', 'main'); y.git('-C', x, 'sparse-checkout', 'set', 'src')
    for (const cwd of [x, paa, p.git]) assert.ok(y.ok('--kuiva', { cwd }).includes(`(cd ${paa} `), cwd)
    y.ok(...YKSI, { cwd: x }); assert.deepEqual(rivit(y.tmux('list-panes', '-a', '-F', '#{session_name}|#{pane_current_path}')), [`tiimi-${runko.replace('.', '-')}|${paa}`])
    await y.kaikkiElossa(); assert.equal(valinta(y.kutsut()[0], '-n'), `${runko}: lisays-1`)
    // Päähaara siirtyy toiseen työpuuhun: tiimi löytyy yhä samalla nimellä, ja uudet istunnot avautuvat uuteen paikkaan.
    y.git('-C', paa, 'checkout', '-q', '-b', 'muu'); assert.match(y.ok('tila', { cwd: x }), /^0: lisays-1/)
    for (const komento of [['--ei-liity', '--lisays', 'b'], ['jatka', '--ei-liity']]) { const r = y.aja(...komento, { cwd: x }); assert.equal(r.koodi, 1); assert.match(r.virhe, /paljas repo,[^]*päähaaraa main\.[^]*\n  git worktree add <kansio> main\n/) }
    const uusi = p.lisaa('uusi', 'main'); y.ok('--ei-liity', '--lisays', 'b', { cwd: x }); assert.deepEqual(rivit(y.tmux('list-panes', '-a', '-F', '#{window_name}|#{pane_current_path}')), [`lisays-1|${paa}`, `lisays-2|${uusi}`])
    y.ok('lopeta', '--kylla', { cwd: p.git }); assert.equal(y.tmux('list-panes', '-a'), '')
  })
}

test('paljas repo ilman päähaaran työpuuta: käynnistys pysähtyy, muut komennot toimivat, eikä päähaaran työpuuta siivota', t => {
  const y = ymparisto(t), p = paljas(y), x = p.lisaa('x', '-b', 'x')
  for (const a of [YKSI, ['--kuiva']]) { const r = y.aja(...a, { cwd: x }); assert.equal(r.koodi, 1); assert.match(r.virhe, /eikä missään työpuussa ole päähaaraa main[^]*\n  git worktree add <kansio> main\n/) }
  y.ok('tila', { cwd: x }); assert.equal(y.ok('polku', { cwd: x }), `${p.tila}\n`); y.ok('siivoa', { cwd: x }); assert.equal(y.tmux('list-panes', '-a'), '')
  const pois = p.lisaa('pois', 'main'); rmSync(pois, { recursive: true }); const r = y.aja('--kuiva', { cwd: x }); assert.equal(r.koodi, 1); assert.match(r.virhe, /työpuu on poistettu: [^]*\n  git worktree prune && git worktree add <kansio> main\n/); y.git('-C', p.git, 'worktree', 'prune')
  const paa = p.lisaa('paa', 'main'); assert.doesNotMatch(y.ok('siivoa', '--ika', '0', { cwd: p.git }), new RegExp(`Siivottava: ${paa} `)); assert.match(y.ok('siivoa', '--ika', '0', { cwd: p.git }), new RegExp(`Siivottava: ${x} `))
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

test('monta työpuuta: gitin pitkä lista ei katkaise komentoa', t => {
  const y = ymparisto(t); for (let i = 0; i < 30; i++) y.git('worktree', 'add', '-q', '--detach', join(y.juuri, `${i}-${'pitkä'.repeat(35)}`))
  assert.ok(y.git('worktree', 'list', '--porcelain').length > 6000); for (let i = 0; i < 12; i++) assert.equal(y.aja('polku').koodi, 0, `kerta ${i}`)
})

// Agentin prosessin ympäristö: tmux-palvelimella on ensimmäisen käynnistäjän ympäristö, joten muuttuja ei välity sieltä oikein.
test('Clauden asetuskansio välittyy agentille, vaikka tmux-palvelin on käynnistetty eri asetuksella', async t => {
  const y = ymparisto(t), tyo = join(y.juuri, 'työ claude'), b = toinenRepo(y, 'b'), c = toinenRepo(y, 'c')
  y.kaare('claude', `#!/bin/bash\necho "$(basename "$PWD")|\${CLAUDE_CONFIG_DIR-ei ole}" >> '${y.juuri}/kansiot'; exec sleep 60\n`)
  const kansiot = () => existsSync(join(y.juuri, 'kansiot')) ? rivit(readFileSync(join(y.juuri, 'kansiot'), 'utf8')) : []
  y.ok(...YKSI, { cwd: b }); await odota(() => kansiot().length === 1, 'ilman muuttujaa'); y.ok(...YKSI, { cwd: c, env: { CLAUDE_CONFIG_DIR: tyo } }); await odota(() => kansiot().length === 2, 'muuttujalla')
  // Muuttuja voi olla myös Clauden asetuksissa.
  mkdirSync(join(y.koti, '.claude'), { recursive: true }); writeFileSync(join(y.koti, '.claude/settings.json'), JSON.stringify({ env: { CLAUDE_CONFIG_DIR: `${tyo}2` } })); y.ok(...YKSI); await odota(() => kansiot().length === 3, 'asetuksista')
  assert.deepEqual(kansiot(), ['b|ei ole', `c|${tyo}`, `Koe repo.v1|${tyo}2`])
  // Toisin päin: palvelimen käynnisti tiimi, jolla on oma asetuskansio.
  y.tmux('kill-server'); rmSync(join(y.koti, '.claude/settings.json')); rmSync(join(y.juuri, 'kansiot')); const d = toinenRepo(y, 'd'), e = toinenRepo(y, 'e')
  y.ok(...YKSI, { cwd: d, env: { CLAUDE_CONFIG_DIR: tyo } }); await odota(() => kansiot().length === 1, 'palvelin muuttujalla'); y.ok(...YKSI, { cwd: e }); await odota(() => kansiot().length === 2, 'toinen ilman'); assert.deepEqual(kansiot(), [`d|${tyo}`, 'e|ei ole'])
})

test('roolit etsitään Clauden asetuskansiosta, ja jos ne on asennettu muualle, komento neuvoo', async t => {
  const y = ymparisto(t), osat = join(y.juuri, 'osat'), tyo = join(y.juuri, 'tyo'), rooli = (k, n) => { mkdirSync(join(k, 'skills', n), { recursive: true }); writeFileSync(join(k, 'skills', n, 'SKILL.md'), '') }
  execFileSync('cp', ['-r', OSAT, osat]); rooli(join(y.koti, '.claude'), 'tiimi'); writeFileSync(join(osat, 'asennetut.sha256'), ['.claude', '.gemini/config'].map(k => `${'0'.repeat(64)}  ${join(y.koti, k)}/skills/tiimi/SKILL.md\n`).join(''))
  const env = { TIIMI_OSAT: osat, CLAUDE_CONFIG_DIR: tyo }, oletus = { env: { TIIMI_OSAT: osat } }
  const neuvoo = (...a) => {
    const r = y.aja(...a, { env }); assert.equal(r.koodi, 1); assert.ok(r.virhe.includes(`asetuskansiossa ${tyo}\n  Ne on asennettu tänne: ${y.koti}/.claude\n`), r.virhe); assert.ok(r.virhe.includes(`\n  CLAUDE_CONFIG_DIR=${tyo} tiimi paivita\n`), r.virhe)
  }
  y.ok('--kuiva', oletus); neuvoo('--kuiva'); y.ok(...YKSI, oletus); await y.kaikkiElossa()
  rmSync(join(y.repo, '.git/tiimi/asetuskansio')); y.ok('jatka', '--kuiva', { env }) // vanhemman version tiimi: kansio löytyy keskusteluista
  y.ok('lopeta', '--kylla', oletus); neuvoo('--kuiva')
  // Roolit on poistettu käsin ainoasta kansiostaan: neuvo ei väitä niiden olevan siellä.
  rmSync(join(y.koti, '.claude/skills'), { recursive: true }); assert.doesNotMatch(y.aja('--kuiva', oletus).virhe, /asennettu tänne/); rooli(join(y.koti, '.claude'), 'tiimi')
  y.ok('tila', { env }); rooli(tyo, 'tiimi'); rooli(tyo, 'oma'); y.ok('--kuiva', '--rooli', 'oma', { env }); assert.equal(y.aja('--kuiva', '--rooli', 'oma', { env: { TIIMI_OSAT: osat } }).koodi, 1)
})
