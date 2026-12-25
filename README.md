# Tiimi

`/tiimi` käynnistää Claude Codessa tai Geminissä (Antigravity CLI) kokonaisen agenttitiimin yhdellä komennolla. Jokainen
rooli on oma istuntonsa, joka työskentelee omassa git-työpuussaan. Istunto, jossa annoit komennon, on tiimin johtaja: se
kysyy aloituskysymykset, yhdistää työt, julkaisee ne sääntöjesi mukaan ja kokoaa raportit.

Komennot, kysymykset ja raportit ovat suomeksi.

## Lataus

Aja tämä Linuxin terminaalissa (myös Windowsin WSL:ssä):

```bash
curl -fsSL https://raw.githubusercontent.com/reprepo/Tiimi/main/installer.sh | bash
```

Komento lataa uusimman version ja asentaa sen jokaiseen ohjelmaan, joka koneelta löytyy: Claude Codeen, Geminiin tai
molempiin. Jos jokin tarvittava ohjelma puuttuu, asennin näyttää asennuskomennon ja kysyy luvan. Haluatko lukea asentimen ensin?

```bash
curl -fsSL https://raw.githubusercontent.com/reprepo/Tiimi/main/installer.sh -o installer.sh
less installer.sh
bash installer.sh
```

### Mitä tarvitaan

- Linux tai WSL
- vähintään toinen näistä, ja siihen kirjautuminen:
  - [Claude Code](https://code.claude.com/docs) (agenttilista vaatii version 2.1.287 tai uudemman)
  - [Antigravity CLI](https://antigravity.google) eli komento `agy` (testattu versiolla 1.6.4)
- git, tmux, curl ja Node.js 18 tai uudempi sekä `flock` ja `setsid` (paketti util-linux, yleensä valmiina)
- muistia noin 700 Mt jokaista yhtä aikaa käynnissä olevaa istuntoa kohti

### Mitä asennin tekee

- kopioi komennon tiedostoon `~/.local/bin/tiimi` ja sen osat kansioon `~/.local/share/tiimi`
- Claude Code: kopioi roolit ja säännöt kansioon `~/.claude` ja lisää agenttilistan lisäosaksi (`tiimi-agentit`). Jos olet vaihtanut
  Claude Coden asetuskansion muuttujalla `CLAUDE_CONFIG_DIR`, roolit menevät sinne. Jos vaihdat kansion vasta asennuksen jälkeen, aja
  `tiimi paivita`: roolit asennetaan myös uuteen kansioon. Vanhasta niitä ei poisteta, ja päivitys pitää molemmat ajan tasalla.
  Tiimi muistaa kansion, jossa se käynnistettiin, joten `tiimi jatka` löytää keskustelut mistä terminaalista tahansa.
  Jos se ei löydä niitä, se kertoo syyn eikä aloita rooleja alusta ilman valintaa `--alusta`
- Gemini: kopioi roolit ja säännöt kansioon `~/.gemini` ja lisää tiimin rivin tilariville (`statusLine` tiedostossa
  `~/.gemini/antigravity-cli/settings.json`). Oma tilarivisi näkyy edelleen, ja poisto palauttaa sen ennalleen
- tallentaa muokkaamasi tiedostot kansioon `~/.local/share/tiimi/varmuuskopiot`, ennen kuin korvaa ne

## Käyttö

Avaa projektisi kansio, käynnistä `claude` tai `agy` ja kirjoita alla oleva komento. Kansion pitää olla git-repo: jos se ei ole,
`/tiimi` ja `/tiimi-alusta` luovat sen puolestasi. Näet ensin, mitkä tiedostot tallennetaan ja mitkä jäävät pois (esimerkiksi
salaisuudet ja isot tiedostot), ja repo luodaan vasta, kun hyväksyt listan. Se on vain omalla koneellasi: GitHubia ei tarvita.

| Komento | Mitä se tekee |
| --- | --- |
| `/tiimi` | kysyy kokoonpanon ja aiheet ja käynnistää tiimin |
| `/tiimi jatka` | palauttaa istunnot, jos kone tai istunto kaatui |
| `/tiimi raportti` | kokoaa yhden raportin koko tiimin työstä |
| `/tiimi päätökset` | kysyy sinulta valinnat, jotka agentit jättivät odottamaan |
| `/tiimi siivoa` | poistaa valmiit työpuut luvallasi ja näyttää ensin, mitä gitin ohittamia tiedostoja niissä on |
| `/tiimi lopeta` | sulkee tiimin; keskeneräinen työ jää talteen |
| `/tiimi lopeta bugijahti` | sulkee yhden agentin, eikä `/tiimi jatka` palauta sitä |
| `/tiimi pura` | poistaa tiimin luoman git-repon ja työpuut luvallasi ja näyttää ensin, mitä katoaa; tiedostosi säilyvät |
| `/agentit` | avaa ja tiivistää agenttilistan (vain Claude Code) |
| `/tiimi-tila` | näyttää työpuut, haarat ja istunnot |

Ensimmäisellä kerralla `/tiimi-alusta` tutkii projektin ja kirjaa sen ohjetiedostoon (`CLAUDE.md` tai `AGENTS.md`)
testikomennot, pushsäännön ja koneen rajat. `/tiimi` ajaa sen itse, jos osio puuttuu. Sama osio kelpaa molemmille ohjelmille.

Yhden roolin voi käynnistää myös yksin kirjoittamalla sen komennon.

| Rooli | Tehtävä |
| --- | --- |
| `/lisays` | rakentaa uusia ominaisuuksia |
| `/bugijahti` | etsii, toistaa ja korjaa bugeja metsästäjäagenttien avulla |
| `/katselmus` | lukee jokaisen uuden muutoksen ja korjaa löydetyt virheet |
| `/testaaja` | kokeilee muutokset oikeassa sovelluksessa |
| `/designer` | parantaa käyttöliittymää |
| `/siistija` | yksinkertaistaa koodia |
| `/dokumentoija` | pitää dokumentit ajan tasalla |
| `/suorituskykyvahti` | mittaa nopeuden jokaisen pushin jälkeen |
| `/muistivahti` | estää muistin loppumisen |

## Agenttilista Claude Codessa

Johtajan istunnossa syöttörivin yläpuolella on rivi, josta näet tiimin tilan. Avattuna se näyttää jokaisen
istunnon omalla rivillään:

```
Tiimi lisays-2 odottaa sinua · 1 päätös sinulle · 2 töissä · 1 odottaa · 1 aliagentti  [ Piilota ]
? Vastaa komennolla /tiimi päätökset: Pitäisikö ostoskorin tyhjentyä uloskirjautuessa?
! lisays-2      odottaa sinua: lupapyyntö  2 min   muokkasi tiedostoa kauppa.ts
● katselmus     töissä                     nyt     Vertaa kahta korjausta
● bugijahti     töissä                     1 min   1 aliagentti · käynnisti aliagentin: Verkkopelin metsästys
○ dokumentoija  odottaa                    8 min   Dokumentit ovat ajan tasalla
```

| Näppäin | Mitä tapahtuu |
| --- | --- |
| `ctrl+x tab` | siirtyy listaan: nuolet valitsevat agentin ja `Enter` avaa sen. Jos lista ei mahdu kokonaan näkyviin, valitse näppäimillä `Tab` ja `Shift+Tab` |
| `Tab`, `Enter` | agentin näkymässä: valitsee ja avaa sen aliagentin. `p` palaa agenttiin |
| `r` / `t` | agentin raportit / työvaiheet |
| `v` / `u` | vanhempi / uudempi raportti |
| `a` | avaa agentin oman istunnon, jossa voit lukea ja kirjoittaa. Jos Claude Code ei voi juuri silloin luovuttaa terminaalia, istunto avautuu Windows Terminalissa uuteen välilehteen, ja muualla näkymä neuvoo toisen tavan |
| `Ctrl-b d` | palaa agentin istunnosta johtajan luo. Jos johtaja on itse tmuxissa: `Ctrl-b Ctrl-b d` |
| `Esc` | sulkee lukunäkymän |

Saat ilmoituksen, kun agentti odottaa sinua, istunto kaatuu, uusi raportti valmistuu tai sinulle tulee päätettävää. Lista
vain lukee istuntojen lokeja omalta koneeltasi: se ei häiritse agentteja, kuluta tokeneita eikä lähetä mitään verkkoon.

Jos syöttörivillä on tekstiä, lukunäkymä avautuu ilman näppäimistöä: siirry siihen näppäimillä `ctrl+x tab`.

## Agenttilista terminaalissa: `tiimi katso`

`tiimi katso` avaa saman listan omaan terminaaliin. Se toimii sekä Claude- että Gemini-tiimille ja päivittyy itsestään. Nuolet
valitsevat agentin ja Enter avaa sen, `r`, `t`, `v`, `u` ja `a` toimivat kuten yllä, `Esc` palaa ja `q` lopettaa.

## Gemini-tiimi

- Tiimin tila on johtajan istunnon tilarivillä. Antigravity CLI päivittää rivin vain, kun istunto tekee jotain, joten joutilaan
  johtajan rivi voi olla vanha. Ajantasainen tilanne näkyy aina komennolla `tiimi katso`.
- Johtaja kertoo sinulle, kun agentti odottaa vastaustasi, istunto kaatuu tai päätösjonoon tulee kysymys.
- **Luvat:** Antigravity CLI:n oletusluvilla komennot ajetaan hiekkalaatikossa, josta ei pääse työpuihin, tmuxiin eikä verkkoon.
  Silloin `/tiimi` kysyy, saavatko tiimin istunnot ajaa komentoja kysymättä (`always-proceed`). Lupa koskee vain tiimin
  istuntoja, eikä omia asetuksiasi muuteta. Jos kieltäydyt, istunnot pysähtyvät kysymään lupia.
- Istunnot lähettävät viestit toisilleen komennolla `tiimi viesti`, joka kirjoittaa ne vastaanottajan ikkunaan. Kesken olevan
  kysymyksen tai kirjoittamasi tekstin aikana viesti odottaa vuoroaan.
- Yhdessä repossa on kerrallaan yksi tiimi, ja kaikki sen istunnot käyttävät samaa ohjelmaa.

## Hyvä tietää

- Jokainen istunto kuluttaa Claude- tai Google-tilauksesi käyttörajaa. Iso tiimi kuluttaa sen nopeasti: aloita kahdella tai kolmella roolilla.
- Claude-istunnot käynnistyvät `auto`-lupatilassa, eli ne ajavat komentoja kysymättä joka kerta. Käytä tiimiä
  projekteissa, joissa se sopii sinulle.
- Istunto, johon kirjoitit `/tiimi`, kokoaa muiden agenttien valmiit työt ja pushaa ne kerralla, kun koko testisarja on vihreä. Muut
  agentit eivät pushaa. Jos projektissa ei ole testejä, hyväksyt jokaisen erän itse. Projektin ohjetiedostoon kirjattu tiukempi
  sääntö, esimerkiksi "aina kysytään", voittaa tämän oletuksen.
- Raskaita ajoja (`tiimi ajo`) on käynnissä enintään kaksi kerrallaan. Jos muutat rajaksi 1 (`tiimi ajo raja 1`), saman ajon sisällä
  rinnakkain käynnistetyt pitkät ajot voivat silti mennä päällekkäin, jotta ne eivät jää odottamaan toisiaan loputtomiin.
- Jos projektilla ei ole etärepoa, mitään ei lähetetä verkkoon. Valmis työ siirtyy omaan kansioosi, kun testit ovat vihreät. Jos
  testejä ei ole tai niitä ei saa ajettua, hyväksyt jokaisen erän itse. Tallentamattomia muutoksiasi ei korvata: agentti kysyy
  ensin, mitä niille tehdään.
- Jos käytät paljasta repoa työpuineen (`git clone --bare` ja `git worktree add`), agentit käynnistyvät työpuuhun, jossa on päähaara.
  Jos sellaista ei ole, `tiimi` kertoo sen eikä käynnistä mitään. Jos paljas repo on kansiossa `Peli/.bare`, tiimin nimi on `Peli`.

### Tiimi ja oma tmuxisi

- Tiimillä on oma tmux-palvelin, joten se ei näy omassa tmuxissasi eikä sulkeudu sen mukana. Pääset tiimin luo komennolla
  `tiimi liity`, ja suoraan tmuxilla `tmux -L tiimi attach`. Omat asetuksesi (`~/.tmux.conf`) ovat käytössä sielläkin.
- Jos olet itse tmuxissa, tiimi avautuu sen sisään: anna tmuxin etuliite kahdesti, esimerkiksi `Ctrl-b Ctrl-b d` irrottaa.
- Agentin istunnon voi siirtää vain tiimin palvelimen sisällä, ei omaan tmux-istuntoosi.
- Agenttien omat tmux-komennot käyttävät erillistä palvelinta, joten ne eivät osu tiimiin eivätkä sinun tmuxiisi.
- Ennen versiota 1.4.0 käynnistetty tiimi pysyy tavallisella tmux-palvelimella, kunnes se suljetaan. Seuraava tiimi käynnistyy omalle
  palvelimelleen. Jos `tiimi katso` tai Gemini-johtajan tilarivi oli auki päivityksen aikana ja näyttää uuden tiimin kaatuneena,
  avaa se uudestaan.
- **tmux-continuum:** automaattinen palautus voi avata omat istuntosi tiimin palvelimelle, jos tiimi käynnistyy ennen omaa tmuxiasi. Kun
  tiimi on käynnissä, oman tmuxisi automaattinen tallennus ja palautus voivat jäädä tekemättä. Tallenna silloin itse (`prefix + Ctrl-s`).

## Päivitys ja poisto

```bash
tiimi paivita            # hakee ja asentaa uusimman version
tiimi paivita --poista   # poistaa komennon ja roolit
tiimi --versio           # näyttää asennetun version
```

Kun uudempi versio on julkaistu, `tiimi --versio`, `tiimi tila` ja tiimin käynnistys kertovat siitä. Mitään ei päivitetä
kysymättä. Tieto haetaan GitHubista enintään kerran vuorokaudessa taustalla, joten se näkyy vasta seuraavalla komennolla.
Haku on pelkkä tiedoston lataus: se ei kerro asennettua versiotasi, projektejasi eikä muuta sinusta, mutta GitHub näkee
IP-osoitteesi niin kuin missä tahansa latauksessa. Tarkistuksen saa pois asetuksella `export TIIMI_PAIVITYSTARKISTUS=0`.

## Kehitys

```bash
node --test testit/                                      # komento tiimi, agenttien tila, tilarivi ja seuranta
node --test testit/jatka.test.mjs                        # yksi aihe kerrallaan: tiedostot on nimetty aiheen mukaan
bash testit/installer.test.sh                            # asennin tyhjissä kotihakemistoissa
claude plugin test claude/tiimi/lisaosat/tiimi-agentit   # agenttilista
```

Komennon `tiimi` testeillä on omat väliaikaiset repot, kotihakemistot ja tmux-palvelimet (`testit/ymparisto.mjs`), joten ne voi
ajaa tiimin ollessa käynnissä.

GitHub Actions ajaa samat testit jokaisesta pushista päähaaraan ja jokaisesta pull requestista Node.js:n versioilla 18 ja 24
(`.github/workflows/testit.yml`). Agenttilistan testi ei vaadi kirjautumista Claudeen.

Kansio `claude/` vastaa kansiota `~/.claude`, `gemini/` kansiota `~/.gemini` ja `yhteinen/` kansiota `~/.local/share/tiimi`.
Kloonatusta reposta ajettu `./installer.sh` asentaa kloonin omat tiedostot.

Version numero on tiedostossa `yhteinen/VERSIO`. Käyttäjät saavat tiedon päivityksestä vain, kun numero kasvaa, joten nosta sitä
pushissa, jossa käyttäjälle muuttuu jotain: viimeinen luku korjauksesta, keskimmäinen uudesta ominaisuudesta ja ensimmäinen, jos
käyttäjän pitää tehdä päivityksen takia jotain itse.

Gemini-roolit tuotetaan Claude-rooleista. Muokkaa kansiota `claude/` ja aja sitten `node tyokalut/gemini-roolit.mjs`.

Agenttilistan lisäosa käyttää kopiota tiedostosta `yhteinen/esitys.mjs`. Muokkaa alkuperäistä ja aja sitten
`node tyokalut/lisaosan-esitys.mjs`.

## Lisenssi

[MIT](LICENSE). Saat käyttää, muokata ja jakaa tätä vapaasti, myös muokattuna, kunhan alkuperäisen tekijän (reprepo)
tekijänoikeusmerkintä ja lisenssiteksti pysyvät mukana.
