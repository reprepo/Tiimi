---
name: tiimi-alusta
description: "Alustaa projektin agenttitiimiä varten: tutkii repon ja koneen, kysyy käyttäjältä pushsäännön ja muut valinnat ja kirjoittaa projektin AGENTS.md:hen osion Tiimityö, jota /lisays, /bugijahti ja /katselmus lukevat. Käytä, kun käyttäjä kirjoittaa /tiimi-alusta tai haluaa ottaa agenttitiimin käyttöön uudessa projektissa."
---

# Tiimin alustus projektiin

Tavoite: projektin `AGENTS.md`:ssä on osio **Tiimityö**, jonka perusteella roolikomennot (`/lisays`,
`/bugijahti`, `/katselmus`, `/testaaja`, `/siistija`, `/dokumentoija`, `/suorituskykyvahti`, `/designer`)
toimivat tässä projektissa ilman lisäselityksiä. Yleiset säännöt ovat
tiedostossa `~/.gemini/tiimi/SAANNOT.md`; osioon kirjoitetaan vain se, mikä on tälle projektille ominaista.

## 1. Git-repo

Jokainen agentti työskentelee omassa git-työpuussaan, joten kansion pitää olla git-repo, jossa on vähintään yksi commit.
Tarkista se ennen kaikkea muuta: `git rev-parse --verify HEAD`. Jos komento onnistuu, siirry kohtaan 2.

Muuten selvitä syy muuttamatta mitään ja toimi täsmälleen näin. Puhu käyttäjälle selkokieltä: hän ei välttämättä tunne gitiä.

Älä missään vaiheessa avaa tiedostoa, jossa voi olla salaisuuksia (`.env`, avaimet, tunnukset). Kielto koskee kaikkia komentoja, jotka
tulostavat siitä jotain, myös `cat`, `cut`, `sed`, `head` ja `grep`, ja myös pelkkiä muuttujien nimiä: arvo voi jatkua usealle riville ja
tulostua niiden mukana. Pelkkä tiedoston nimi riittää. Kaikki, mitä luet, päätyy keskusteluun.

| Tilanne | Mitä teet |
| --- | --- |
| `git` puuttuu | Kerro asennuskomento (esim. `sudo apt install git`) ja lopeta. Käyttäjä asentaa sen itse. |
| git ei avaa repoa (esim. "dubious ownership") | Näytä gitin oma viesti ja sen neuvoma komento ja lopeta. Älä muuta gitin asetuksia. |
| "not a git repository: <polku>" tai "gitfile does not point to a valid repository" | Kansio on työpuu, jonka pääkopio on siirretty tai poistettu. Kerro se ja lopeta. Siirretyn korjaa `git worktree repair`, joka ajetaan pääkopion uudessa kansiossa. |
| `git rev-parse --git-dir` onnistuu, mutta committeja ei ole | Kysy alla oleva kysymys. Vaihtoehtoa "Projekti on GitHubissa tai muussa palvelussa" ei näytetä. |
| Kansio ei ole git-repo | Etsi projektit alikansioista: `find . -maxdepth 3 -name .git -prune`. Kysy sitten alla oleva kysymys. |

### Kysymys

Yksi ask_question, yksi valinta. Otsikko: `Git-repo`. Kysymys: "Kansio <polku> ei ole git-repo. Tiimi tarvitsee sellaisen, jotta
agentit voivat työskennellä omissa kopioissaan ja muutokset voi perua. Mitä tehdään?" Jos repo on mutta committeja ei, alku on
"Kansion <polku> git-repossa ei ole vielä yhtään tallennettua versiota." Vaihtoehdot tässä järjestyksessä:

- **Projekti on toisessa kansiossa**: "Avaat itse istunnon siinä kansiossa. Saat komennon." Jos löysit alikansioista repoja, luettele ne.
- **Projekti on GitHubissa tai muussa palvelussa**: "Haet sen itse omaan kansioonsa. Saat komennon."
- **Otetaan git käyttöön tässä kansiossa**: "Tiimi tekee sen puolestasi, sinun ei tarvitse ajaa komentoja. Näet ensin listan
  tallennettavista tiedostoista, ja repo luodaan vasta, kun hyväksyt sen. Se syntyy vain tälle koneelle, eikä mitään lähetetä verkkoon."
- **Ei nyt**: "Mitään ei muuteta."

Käytä selitteitä sellaisinaan: älä lupaa muuta kuin niissä lukee. Merkitse suositus nimen perään äläkä muuta järjestystä. Suositus on
"Projekti on toisessa kansiossa", jos alikansioissa on repoja, ja "Otetaan git käyttöön tässä kansiossa", jos repoja ei löytynyt ja
kansiossa on projektin tiedostoja. Vaihtoehtoa "Otetaan git käyttöön tässä kansiossa" ei näytetä, jos kansio on kotihakemisto, levyn
juuri (`/`, `/mnt/c`) tai muu kansio, jossa on monta erillistä projektia. Kerro syy: repoon päätyisi tiedostoja, jotka eivät kuulu
projektiin.

### Vastauksen jälkeen

- **Projekti on toisessa kansiossa**: anna komento `cd <kansio>` ja pyydä avaamaan istunto siellä ja kirjoittamaan `/tiimi-alusta`. Lopeta.
- **Projekti on GitHubissa tai muussa palvelussa**: pyydä osoite ja anna komennot `git clone <osoite>` ja `cd <kansio>`. Käyttäjä ajaa ne
  itse, avaa istunnon uudessa kansiossa ja kirjoittaa `/tiimi-alusta`. Lopeta.
- **Otetaan git käyttöön tässä kansiossa**: tee kohta "Repon luominen".
- **Ei nyt**: kerro, että tiimi ei toimi ilman repoa mutta tavallinen istunto toimii. Lopeta.

### Repon luominen

Sinä ajat komennot. Käyttäjä vain katsoo listan, vastaa kysymyksiin ja antaa luvan. Käytä komentoa `tiimi repo`: älä aja komentoja
`git init`, `git add` tai `git commit` äläkä muokkaa tiedostoa `.gitignore`.

1. Aja `tiimi repo tarkista`. Se ei muuta mitään. Jos se kieltäytyy, kerro syy ja sen neuvo ja lopeta. Älä kierrä kieltoa.
2. Näytä käyttäjälle koko tuloste ennen kuin kysyt mitään, myös ennen kohdan 3 kysymyksiä, ja kerro selkokielellä: nämä tallennetaan, nämä jäävät pois ja miksi, nämä rivit lisätään tiedostoon
   `.gitignore`. Pois jätetyt tiedostot säilyvät kansiossa, mutta agentit eivät näe niitä. Sano myös, että haku ei löydä kaikkia
   salaisuuksia: jos listalla on jotain, mitä ei saa tallentaa, käyttäjän pitää sanoa se nyt.
3. Jos pois jäi projektin oma koodi- tai asetustiedosto, koska siinä on salaisuus ("sisältää: ..."), sovellus ei luultavasti toimi
   agenttien kopioissa ilman sitä. Kerro tiedosto ja rivi, älä salaisuutta, ja kysy jokaisesta:
   - **Siirretään salaisuus .env-tiedostoon** (suositus): "Koodi lukee sen sieltä, ja tiedosto voidaan tallentaa. Salaisuus ei näy
     tässä keskustelussa." Kun käyttäjä valitsee tämän, älä avaa kooditiedostoa etkä `.env`-tiedostoa, vaan aja
     `tiimi repo siirra-env <tiedosto> <NIMI> --tilalle '<koodi>'`. Koodi on se, millä tiedoston kieli lukee ympäristömuuttujan,
     esimerkiksi `process.env.NIMI` tai `os.environ["NIMI"]`. Komento lisää rivin, tarkistaa, ettei nimi ole jo käytössä, ja kertoo, onko
     tiedostossa vielä muita salaisuuksia: siirrä nekin samalla tavalla. Jos komento kieltäytyy, käyttäjä siirtää salaisuuden itse:
     välitä komennon neuvo sellaisenaan.
     Kun muita ei ole, avaa siirretty kooditiedosto ja tarkista, lataako sovellus `.env`-tiedoston käynnistyessään. Kerro tulos aina
     käyttäjälle. Jos se ei lataa tai et saa sitä selville, sano, että sovellus voi lakata toimimasta, ja neuvo, miten lataus lisätään
     (esimerkiksi `node --env-file=.env <tiedosto>` tai Pythonissa `python-dotenv`). Älä muuta käynnistystä kysymättä.
     Käynnistä tarkistus uudestaan ilman valintaa `--ota`: tiedosto on nyt tallennettavien listalla.
   - **Jätetään tiedosto pois**: "Agentit eivät näe tiedostoa eivätkä voi muuttaa sitä."
   - **Otetaan tiedosto mukaan**: "Salaisuus jää repon historiaan, vaikka se myöhemmin poistettaisiin tiedostosta. Jos repo joskus
     viedään verkkoon, salaisuus menee mukana." Valinta: `--ota <polku>`.
4. Muut toiveet: `--ota <polku>` tallentaa pois jätettävän tiedoston tai kansion ja `--jata <polku>` jättää pois tallennettavan. Aja
   tarkistus uudestaan jokaisen muutoksen jälkeen samoilla valinnoilla.
5. Kysy lupa. Se koskee vain listaa, jonka käyttäjä on nähnyt kokonaan: jos lista on muuttunut, näytä ennen kysymystä koko uusi tuloste
   `.gitignore`-riveineen, ei tiivistelmää eikä pelkkiä eroja. Kysymys: "Luodaanko repo yllä olevalla listalla?" Vaihtoehdot: "Luodaan" /
   "Muutetaan listaa" / "Ei luoda". Nimestä ja sähköpostista kerro vain se, mitä tulosteessa lukee. Jos siinä on tallentaja, älä kysy
   nimeä. Kysy nimi samalla kierroksella vain, jos tuloste sanoo sen puuttuvan.
6. Vasta luvan jälkeen: `tiimi repo luo <tunnus>` samoilla valinnoilla, tarvittaessa `--nimi "<nimi>"`. Tunnus on viimeisen näytetyn
   listan. Jos komento kertoo, että tiedostot ovat muuttuneet, palaa kohtaan 1 ja kysy lupa uudestaan. Vanha lupa ei koske uutta listaa.
7. Kerro, että repo on luotu, ja jatka kohdasta 2. Etärepoa ei luoda eikä ehdoteta.

## 2. Tutki

Selvitä itse, älä kysy käyttäjältä sitä, minkä näet reposta:

- Onko etärepoa (`git remote`; tyhjä tuloste tarkoittaa, että ei ole) ja mikä on päähaara
  (`git symbolic-ref refs/remotes/origin/HEAD`, ilman etärepoa pääkopiossa auki oleva haara).
- Olemassa olevat työpuut ja niiden nimeämistapa (`git worktree list`).
- Testikomennot: koko sarja, yksi testitiedosto vähällä rinnakkaisuudella ja tyyppitarkistus tai
  linttaus. Kokeile yhden tiedoston komentoa, että se toimii.
- Sovelluksen käynnistys ja katselu: millä komennolla sovellus käynnistyy, missä osoitteessa tai miten
  sitä käytetään, miten siitä saa kuvakaappauksen ja minne kuvat tallennetaan. Testaaja ja designer
  tarvitsevat tämän.
- Suorituskyvyn mittarit: nopeustestit, benchmarkit tai muu komento, jolla nopeutta mitataan.
- Riippuvuushakemistot, jotka työpuuhun pitää linkittää tai asentaa (`node_modules`, `.venv`, `target`).
- Koneen muisti ja ytimet (`free -m`, `nproc`). Arvioi, montako rinnakkaista agenttia kone kestää:
  alle 8 Gt yksi, 8–16 Gt kaksi, enemmän kolme tai neljä.
- Laukaiseeko push päähaaraan julkaisun (CI-määrittelyt).
- Onko osio "Tiimityö" jo tiedostossa `CLAUDE.md` tai `GEMINI.md`. Jos on, päivitä sitä siellä: molemmat ohjelmat löytävät sen.
- Onko `AGENTS.md` jo olemassa ja onko siinä jo osio "Tiimityö". Jos on, päivitä sitä, älä tee toista.
- Onko projektilla jo avointen asioiden lista (TODO, docs-hakemisto, issue-seuranta).

## 3. Kysy

Yksi ask_question-kierros. Kerro kysymyksessä, mitä löysit, ja ehdota sitä oletukseksi.

- **Pushsääntö**, vaihtoehdot tässä järjestyksessä. Jos push laukaisee julkaisun, sano se kysymyksessä.
  - **Johtaja kokoaa ja pushaa** (suositus): "Istunto, johon kirjoitit /tiimi, yhdistää muiden valmiit työt ja pushaa ne kerralla,
    kun kaikki testit ovat vihreät. Yksin käynnistetty rooli kysyy luvan."
  - **Myös yksin käynnistetty rooli saa pushata**: "Tiimissä pushaa johtaja. Rooli, jonka käynnistät yksin, pushaa itse, kun testit
    ovat vihreät."
  - **Vain korjaukset ilman lupaa**: "Bugijahdin ja katselmuksen korjaukset pushataan, muihin kysytään lupa."
  - **Aina kysytään**: "Mitään ei pushata ilman lupaasi."

  Jos osiossa on jo pushsääntö, ehdota sitä äläkä muuta sitä kysymättä. Jos testejä ei ole, kerro, että käyttäjä hyväksyy jokaisen
  erän ennen pushia valinnasta riippumatta. Jos etärepoa ei ole, älä kysy tätä: kirjaa osioon, että etärepoa ei ole eikä mitään
  pushata.
- **Agenttien enimmäismäärä**: ehdota koneen muistin perusteella.
- **Avointen asioiden lista**: olemassa oleva tiedosto, uusi `docs/AVOIMET.md` tai ei listaa.
- **Vienti repoon**: commit ja push päähaaraan / commit omaan haaraan / jätä commitoimatta. Jos etärepoa ei ole, ensimmäinen
  vaihtoehto on "tallenna versioksi kansioosi" ja suositus: agentit näkevät osion vasta, kun se on päähaarassa.
  Selite: "Alustuksen tiedostot tulevat kansioosi heti, eikä niistä kysytä enää erikseen." Vastaus on lupa vain alustuksen omiin
  tiedostoihin (`AGENTS.md` ja avointen asioiden lista), myös kun testejä ei ole.

## 4. Kirjoita

Täytä pohja `pohja.md` (tämän skillin hakemistossa) ja lisää se projektin `AGENTS.md`:hen. Jos tiedostoa
ei ole, luo se: lyhyt kuvaus projektista, komennot ja sitten osio. Pidä osio lyhyenä ja täsmällisenä:
oikeat komennot ja oikeat polut, ei yleisiä neuvoja. Kirjoita projektin kielellä.

Jos etärepoa ei ole, muuta pohjaa kahdesta kohdasta: työpuun komennon loppuun tulee `<päähaara>` eikä `origin/<päähaara>`, ja
osion "Push" sisältö on "Ei etärepoa, mitään ei pushata. Valmis erä siirretään pääkopion päähaaraan (yleisten sääntöjen kohta 5)."
Jos testejä ei ole, kirjaa se: silloin käyttäjä hyväksyy jokaisen erän ennen siirtoa.

Tee muutos työpuussa (`../<repo>-tiimipohja`, haara `feat/tiimipohja`), jos käyttäjä valitsi commitin.
Ilman etärepoa siirrä se päähaaraan samalla komennolla kuin sääntöjen kohdan 5 erä.

## 5. Kerro

Lopuksi käyttäjälle lyhyesti:

- mitä osioon kirjattiin
- miten tiimi käynnistetään: `/tiimi` käynnistää valitut roolit kerralla, tai yksittäinen rooli
  kirjoittamalla istuntoon sen komento (`/lisays`, `/bugijahti`, `/katselmus`, `/testaaja`, `/siistija`,
  `/dokumentoija`, `/suorituskykyvahti`, `/designer`)
- että `/tiimi-tila` näyttää tilanteen
