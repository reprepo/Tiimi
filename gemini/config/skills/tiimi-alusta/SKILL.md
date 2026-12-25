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
| "not a git repository: <polku>" tai "gitfile does not point to a valid repository" | Kansio on työpuu, jonka pääkopio on siirretty tai poistettu. Kerro se ja lopeta. Siirretyn korjaa `git worktree repair`, joka ajetaan pääkopion uudessa kansiossa. |
| `git rev-parse --git-dir` onnistuu, mutta committeja ei ole | Kysy alla oleva kysymys ilman vaihtoehtoa 2. |
| Kansio ei ole git-repo | Etsi projektit alikansioista: `find . -maxdepth 3 -name .git -prune`. Kysy sitten alla oleva kysymys. |

### Kysymys

Yksi ask_question, yksi valinta. Otsikko: `Git-repo`. Kysymys: "Kansio <polku> ei ole git-repo. Tiimi tarvitsee sellaisen, jotta
agentit voivat työskennellä omissa kopioissaan ja muutokset voi perua. Mitä tehdään?" Jos repo on mutta committeja ei, alku on
"Kansion <polku> git-repossa ei ole vielä yhtään tallennettua versiota." Vaihtoehdot tässä järjestyksessä:

1. **Projekti on toisessa kansiossa**: "Avaat istunnon siinä kansiossa." Jos löysit alikansioista repoja, luettele ne selitteessä.
2. **Projekti on GitHubissa tai muussa palvelussa**: "Se haetaan ensin omaan kansioonsa."
3. **Otetaan git käyttöön tässä kansiossa**: "Repo syntyy vain tälle koneelle, piilokansioon .git. Nykyiset tiedostosi eivät muutu, eikä
   mitään lähetetä verkkoon. Saat komennot ja ajat ne itse."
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

Käyttäjä ajaa komennot itse. Älä aja niitä hänen puolestaan.

1. Katso, mitä repoon tulisi: `ls -A` ja `du -ah --max-depth=2 . | sort -rh | head -30`. Etsi tiedostot, jotka eivät kuulu repoon:
   salaisuudet (`.env`, `*.pem`, `*.key`, tunnukset; näytä vain nimet, älä sisältöä), riippuvuudet ja käännöstulokset (`node_modules`,
   `.venv`, `target`, `dist`) ja yli 50 Mt:n tiedostot.
2. Näytä käyttäjälle, mitä tallennetaan ja mitä jää pois, ja ehdota poisjätettävät rivit tiedostoon `.gitignore`. Kirjoita tiedosto
   vasta, kun hän hyväksyy ne. Jos tiedosto on jo olemassa, lisää rivit sen loppuun.
3. Anna komennot yksi kerrallaan: `git init -b main` (jätä pois, jos repo on jo olemassa), `git add -A`, `git status --short`. Tarkista
   viimeisen tuloste: listalla ei saa olla mitään, minkä piti jäädä pois. Vasta sitten: `git commit -m "Ensimmäinen versio"`.
   Jos git pyytää nimeä ja sähköpostia, neuvo asettamaan ne vain tähän repoon: `git config user.name "<nimi>"` ja
   `git config user.email "<sähköposti>"`.
4. Tarkista `git rev-parse --verify HEAD` ja jatka kohdasta 2. Etärepoa ei luoda eikä ehdoteta.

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
