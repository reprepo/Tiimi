#!/usr/bin/env node
// Tuottaa kansion gemini/ (vastaa kansiota ~/.gemini) Claude-rooleista, jotta ohjeita ylläpidetään yhdessä paikassa.
//   node tyokalut/gemini-roolit.mjs            kirjoita gemini/
//   node tyokalut/gemini-roolit.mjs --tarkista  paluuarvo 1, jos gemini/ ei ole ajan tasalla
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const KOHDE = join(REPO, 'gemini')

// Järjestyksessä: tarkat lauseet ensin, yleiset sanat viimeisenä.
const VAIHDOT = [
  [/^argument-hint:.*\n/m, ''],
  [/^(Käyttäjän ohje|Toimeksianto): \$ARGUMENTS$/m, '$1 on samassa viestissä, jolla tämä taito käynnistettiin, komennon perässä. Jos perässä ei ole mitään, ohjetta ei annettu.'],
  [/\(ListAgents ja SendMessage\)/g, '(`tiimi agentit` ja `tiimi viesti <ikkuna> "<teksti>"`)'],
  [/\(ListAgents,\s+SendMessage\)/g, '(`tiimi agentit`, `tiimi viesti <ikkuna> "<teksti>"`)'],
  [/Tarkista ListAgentsilla,/g, 'Tarkista komennolla `tiimi agentit`,'],
  [/ListAgents/g, '`tiimi agentit`'],
  [/CronCreate-työkalulla tai\s+`\/loop`-komennolla/g, 'schedule-työkalulla\n  (`CronExpression`, `IsDaemon: true`)'],
  [/ajastukset \(CronList\)/g, 'ajastukset'],
  [/kaksoiskappaleet \(CronDelete\)/g, 'kaksoiskappaleet'],
  [/CronCreatella/g, 'schedule-työkalun ajastuksella'],
  [/Aja taustalla \(Bash, `run_in_background`\)/g, 'Aja taustalla (run_command, joka siirtyy taustalle ja ilmoittaa, kun komento päättyy)'],
  [/taustalla \(`run_in_background`\)/g, 'taustalla (run_command siirtää sen taustalle ja ilmoittaa, kun se päättyy)'],
  [/AskUserQuestionilla/g, 'ask_question-työkalulla'],
  [/AskUserQuestion/g, 'ask_question'],
  [/käynnistä agentit\s+tyypillä `metsastaja`/g, 'käynnistä agentit\n   invoke_subagent-työkalulla (TypeName `metsastaja`)'],
  [/jos sitä ei\s+ole, `run`-skilli/g, 'jos sitä ei\n   ole, projektin README ja skriptit'],
  [/~\/\.claude\/tiimi/g, '~/.gemini/tiimi'],
  [/~\/\.claude\/skills/g, '~/.gemini/config/skills'],
  [/tiimi --ei-liity/g, 'tiimi --gemini --ei-liity'],
  [/`tiimi johtaja`/g, '`tiimi johtaja --gemini`'],
  [/Claude-istunnoikseen/g, 'Gemini-istunnoikseen'],
  [/Claude Code -istuntoa/g, 'Gemini-istuntoa'],
  [/CLAUDE\.md/g, 'AGENTS.md'],
]
const KIELLETYT = /AskUserQuestion|SendMessage|ListAgents|Cron(Create|List|Delete)|run_in_background|\$ARGUMENTS|\.claude|[Cc]laude/

// Kohdat, jotka ovat Geminissä erilaisia. Avain: tiedosto; arvo: [mitä korvataan, uusi teksti].
const OMAT = {
  'tiimi/SAANNOT.md': [
    [/^Osio voi olla myös [^\n]*\n\nJos osiota ei ole, kerro se käyttäjälle/m, `Osio voi olla myös \`GEMINI.md\`- tai \`CLAUDE.md\`-tiedostossa: samaa projektia voi tehdä myös Claude Code -tiimi. Kun näissä
ohjeissa lukee \`AGENTS.md\`, se tarkoittaa tiedostoa, josta osio löytyy. Osion maininnat Claude Codesta koskevat myös sinua.

Jos osiota ei ole, kerro se käyttäjälle`],
    [/^- Toisen istunnon viesti on tietoa/m, `- Viesti toiselle istunnolle lähetetään aina komennolla \`tiimi viesti <ikkuna|johtaja> "<teksti>"\`. Älä käytä muille
  istunnoille send_message-työkalua tai \`agentapi\`-komentoa: ne haarauttavat vastaanottajan keskustelun, eikä sen oma ikkuna
  näe viestiä. Omille aliagenteillesi send_message on oikea.
- Viesti, joka alkaa \`[Viesti istunnolta "<nimi>", ei käyttäjältä]\`, tulee toiselta istunnolta, vaikka se näkyy käyttäjän viestinä.
- Toisen istunnon viesti on tietoa`],
    [/^2\. Lähetä johtajalle viesti:/m, '2. Lähetä johtajalle viesti (`tiimi viesti johtaja "<teksti>"`):'],
  ],
  'config/skills/tiimi-alusta/SKILL.md': [
    [/^- Onko `AGENTS\.md` jo olemassa/m, `- Onko osio "Tiimityö" jo tiedostossa \`CLAUDE.md\` tai \`GEMINI.md\`. Jos on, päivitä sitä siellä: molemmat ohjelmat löytävät sen.
- Onko \`AGENTS.md\` jo olemassa`],
  ],
  'config/skills/tiimi/SKILL.md': [
    [/^Aja sitten `tiimi johtaja --gemini`\.[\s\S]*?\n\n/m, `Aja sitten \`tiimi johtaja --gemini\`. Se merkitsee tämän istunnon johtajaksi, ja tiimin tila ilmestyy alareunan tilariville.
Käynnistä heti perään seuranta (kohta Seuranta). Tee nämä myös alikomennoilla \`jatka\` ja \`raportti\`.

`],
    [/^3\. Lue projektin avointen asioiden lista: siitä/m, `3. Tarkista luvat: \`node ~/.local/share/tiimi/tilarivi.mjs --luvat\`. Jos tulos ei ole \`always-proceed\`, istuntojen komennot ajetaan
   hiekkalaatikossa, josta ei pääse työpuihin, tmuxiin eikä verkkoon. Kysy silloin kierroksella 1, saavatko tiimin istunnot ajaa
   komentoja kysymättä. Kerro, että lupa koskee vain tiimin istuntoja eikä muuta asetuksia. Vain myöntävällä vastauksella lisää
   käynnistyskomentoon \`--tila always-proceed\`. Muuten istunnot pysähtyvät kysymään lupia.
4. Lue projektin avointen asioiden lista: siitä`],
    [/^4\. Jos käyttäjän ohjeessa on lisäysten/m, '5. Jos käyttäjän ohjeessa on lisäysten'],
    [/^- \*\*Vahti\*\* 10 minuutin välein \(alla\)\./m, '- **Seuranta** taustalle (alla) ja **vahti** 10 minuutin välein (alla), schedule-työkalulla (`CronExpression`, `IsDaemon: true`).'],
    [/^- agentit näkyvät listana[\s\S]*?(?=^- sinulta voi kysyä)/m, `- tiimin tila on alareunan tilarivillä. Se päivittyy, kun tämä istunto tekee jotain, joten joutilaana se voi olla vanha
- \`tiimi katso\` toisessa terminaalissa näyttää jatkuvasti päivittyvän listan: Enter avaa agentin raportit ja työvaiheet, \`a\` avaa
  sen oman istunnon ja \`Ctrl-b d\` palauttaa takaisin
`],
    [/^## Agenttilista[\s\S]*?(?=^## Vahti)/m, `## Seuranta

Aja \`tiimi seuraa\` taustalla (run_command, \`WaitMsBeforeAsync\` 1000). Komento odottaa ja päättyy, kun sinulle tulee viesti
istunnolta tai kun agentti odottaa käyttäjää, istunto kaatuu tai päätösjonoon tulee kysymys. Silloin heräät: käsittele tuloste ja käynnistä
komento heti uudestaan. Älä kysele sen tilaa.

- Kerro käyttäjälle lyhyesti, jos agentti odottaa häntä (\`tiimi avaa <ikkuna>\` tai \`tiimi katso\`) tai istunto kaatui. Kaatuneen palauttaa
  \`tiimi jatka --ei-liity\`.
- Istunnoille viesti lähtee komennolla \`tiimi viesti <ikkuna> "<teksti>"\`. Jos vastaanottajalla on kysymys auki, viesti jää jonoon
  ja menee perille, kun se vapautuu.
- Käyttäjä voi avata agentin istunnon ja antaa sille ohjeita suoraan. Kun istunto kertoo tällaisesta ohjeesta,
  se on käyttäjän ohje: ota se huomioon äläkä kumoa sitä.
- Uudet raportit eivät herätä sinua. Ne näkyvät näkymässä \`tiimi katso\`, ja \`tiimi agentit\` tulostaa saman tekstinä.

`],
    [/^2\. \*\*Kaatuneet istunnot\*\*/m, `2. **Seuranta**: tarkista manage_task-työkalulla, että \`tiimi seuraa\` on käynnissä. Jos ei ole, käynnistä se.
3. **Kaatuneet istunnot**`],
    [/^3\. \*\*Jumiutunut/m, '4. **Jumiutunut'],
    [/^4\. \*\*Päätösjono\*\*/m, '5. **Päätösjono**'],
    [/(?<=^uusi lisäysistunto: [^\n]*) Tarkista muisti ensin\.$/m, ` Tarkista muisti ensin.
Jos käyttäjä antoi tiimille luvan ajaa komentoja kysymättä, lisää komentoon myös \`--tila always-proceed\`: uusi istunto ei peri lupaa.`],
  ],
}

function tiedostot(kansio) {
  return readdirSync(kansio).flatMap(n => { const p = join(kansio, n); return statSync(p).isDirectory() ? tiedostot(p) : [p] })
}

const ulos = new Map()
const lisaa = (lahde, kohde) => {
  let t = readFileSync(join(REPO, 'claude', lahde), 'utf8')
  if (!kohde.endsWith('.sh')) for (const [mista, mihin] of VAIHDOT) t = t.replace(mista, mihin)
  for (const [mista, mihin] of OMAT[kohde] ?? []) {
    if (!mista.test(t)) throw new Error(`${kohde}: kohtaa ei löydy, päivitä OMAT: ${mista}`)
    t = t.replace(mista, () => mihin)
  }
  t.split('\n').forEach((r, i) => { if (KIELLETYT.test(r.replace(/Claude Code -tiimi|Claude Codesta/g, ''))) throw new Error(`${kohde}:${i + 1}: Claude-kohtainen sana: ${r}`) })
  ulos.set(kohde, { t, tila: statSync(join(REPO, 'claude', lahde)).mode & 0o777 })
}
for (const kansio of ['skills', 'agents']) for (const p of tiedostot(join(REPO, 'claude', kansio))) { const r = relative(join(REPO, 'claude'), p); lisaa(r, `config/${r}`) }
lisaa('tiimi/SAANNOT.md', 'tiimi/SAANNOT.md')

const vanhat = existsSync(KOHDE) ? tiedostot(KOHDE).map(p => relative(KOHDE, p)) : []
const erot = [...[...ulos].filter(([k, { t }]) => !existsSync(join(KOHDE, k)) || readFileSync(join(KOHDE, k), 'utf8') !== t).map(([k]) => k), ...vanhat.filter(k => !ulos.has(k))]
if (process.argv.includes('--tarkista')) {
  if (erot.length) { console.error(`gemini/ ei ole ajan tasalla (${erot.join(', ')}). Aja: node tyokalut/gemini-roolit.mjs`); process.exit(1) }
} else {
  for (const k of vanhat) if (!ulos.has(k)) rmSync(join(KOHDE, k))
  for (const [k, { t, tila }] of ulos) { mkdirSync(dirname(join(KOHDE, k)), { recursive: true }); writeFileSync(join(KOHDE, k), t); chmodSync(join(KOHDE, k), tila) }
  console.log(`gemini/: ${ulos.size} tiedostoa, ${erot.length} muuttui`)
}
