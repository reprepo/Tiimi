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

| Tilanne | Mitä teet |
| --- | --- |
| `git` puuttuu | Kerro asennuskomento (esim. `sudo apt install git`) ja lopeta. Käyttäjä asentaa sen itse. |
| git ei avaa repoa (esim. "dubious ownership") | Näytä gitin oma viesti ja sen neuvoma komento ja lopeta. Älä muuta gitin asetuksia. |
| "not a git repository: <polku>" | Kansio on työpuu, jonka pääkopio on siirretty tai poistettu. Kerro se ja lopeta. Siirretyn korjaa `git worktree repair`, joka ajetaan pääkopion uudessa kansiossa. |
| `git rev-parse --git-dir` onnistuu, mutta committeja ei ole | Kysy alla oleva kysymys ilman vaihtoehtoa 2. |
| Kansio ei ole git-repo | Etsi projektit alikansioista: `find . -maxdepth 3 -name .git -prune`. Kysy sitten alla oleva kysymys. |

### Kysymys

Yksi ask_question, yksi valinta. Otsikko: `Git-repo`. Kysymys: "Kansio <polku> ei ole git-repo. Tiimi tarvitsee sellaisen, jotta
agentit voivat työskennellä omissa kopioissaan ja muutokset voi perua. Mitä tehdään?" Jos repo on mutta committeja ei, alku on
"Kansion <polku> git-repossa ei ole vielä yhtään tallennettua versiota." Vaihtoehdot tässä järjestyksessä:

1. **Projekti on toisessa kansiossa**: "Avaat istunnon siinä kansiossa." Jos löysit alikansioista repoja, luettele ne selitteessä.
2. **Projekti on GitHubissa tai muussa palvelussa**: "Se haetaan ensin omaan kansioonsa."
3. **Otetaan git käyttöön tässä kansiossa**: "Tiimi luo repon puolestasi. Se syntyy vain tälle koneelle, piilokansioon .git, eikä mitään
   lähetetä verkkoon. Näet ensin listan tallennettavista tiedostoista, ja mitään ei tehdä ennen kuin hyväksyt sen."
4. **Ei nyt**: "Mitään ei muuteta."

Jos alikansioissa on repoja, merkitse vaihtoehto 1 suositukseksi. Jos kansiossa on projektin tiedostoja eikä repoja löytynyt,
suosittele vaihtoehtoa 3. Jätä vaihtoehto 3 pois, jos kansio on kotihakemisto, levyn juuri (`/`, `/mnt/c`) tai muu kansio, jossa on
monta erillistä projektia, ja kerro syy: repoon päätyisi tiedostoja, jotka eivät kuulu projektiin.

### Vastauksen jälkeen

- **1**: kerro komento `cd <kansio>` ja pyydä avaamaan istunto siellä ja kirjoittamaan `/tiimi-alusta`. Lopeta.
- **2**: pyydä osoite, anna komento `git clone <osoite>` ja jatka kuten kohdassa 1. Lopeta.
- **3**: tee kohta "Repon luominen".
- **4**: kerro, että tiimi ei toimi ilman repoa mutta tavallinen istunto toimii. Lopeta.

### Repon luominen

Komento `tiimi repo` tekee työn. Älä aja itse komentoja `git init`, `git add` tai `git commit` äläkä muokkaa tiedostoa `.gitignore`.

1. Aja `tiimi repo tarkista`. Se ei muuta mitään. Jos se kieltäytyy, kerro syy ja sen neuvo ja lopeta. Älä kierrä kieltoa.
2. Näytä käyttäjälle koko tuloste ja kerro selkokielellä: nämä tallennetaan, nämä jäävät pois ja miksi, nämä rivit lisätään tiedostoon
   `.gitignore`. Pois jätetyt tiedostot säilyvät kansiossa, mutta agentit eivät näe niitä. Sano myös, että haku ei löydä kaikkia
   salaisuuksia: jos listalla on jotain, mitä ei saa tallentaa, käyttäjän pitää sanoa se nyt.
3. Jos pois jäi projektin oma koodi- tai asetustiedosto, koska siinä on salaisuus ("sisältää: ..."), sovellus ei luultavasti toimi
   agenttien kopioissa ilman sitä. Kerro tiedosto ja rivi, älä salaisuutta, ja kysy jokaisesta:
   - **Siirretään salaisuus .env-tiedostoon** (suositus): "Koodi lukee sen sieltä, ja tiedosto voidaan tallentaa." Tee muutos vasta,
     kun käyttäjä valitsee tämän, ja näytä, mitä muutit.
   - **Jätetään tiedosto pois**: "Agentit eivät näe tiedostoa eivätkä voi muuttaa sitä."
   - **Otetaan tiedosto mukaan**: "Salaisuus jää repon historiaan, vaikka se myöhemmin poistettaisiin tiedostosta. Jos repo joskus
     viedään verkkoon, salaisuus menee mukana." Valinta: `--ota <polku>`.
4. Muut toiveet: `--ota <polku>` tallentaa pois jätettävän tiedoston tai kansion ja `--jata <polku>` jättää pois tallennettavan. Aja
   tarkistus uudestaan jokaisen muutoksen jälkeen samoilla valinnoilla ja näytä uusi lista.
5. Kysy lupa: "Luodaanko repo tällä listalla?" / "Muutetaan listaa" / "Ei luoda". Jos tallentajan nimi puuttuu, kysy samalla nimi. Kerro,
   että se näkyy vain tämän repon versioissa ja sähköpostin paikalle tulee keksitty osoite.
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

- **Pushsääntö**: kaikki roolit saavat pushata, kun testit ovat vihreät / vain korjaukset (bugijahti ja
  katselmus) / aina kysytään. Jos push laukaisee julkaisun, sano se kysymyksessä. Jos etärepoa ei ole, älä kysy
  tätä: kirjaa osioon, että etärepoa ei ole eikä mitään pushata.
- **Agenttien enimmäismäärä**: ehdota koneen muistin perusteella.
- **Avointen asioiden lista**: olemassa oleva tiedosto, uusi `docs/AVOIMET.md` tai ei listaa.
- **Vienti repoon**: commit ja push päähaaraan / commit omaan haaraan / jätä commitoimatta. Jos etärepoa ei ole, ensimmäinen
  vaihtoehto on "tallenna versioksi kansioosi" ja suositus: agentit näkevät osion vasta, kun se on päähaarassa.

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
