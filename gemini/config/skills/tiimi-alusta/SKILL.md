---
name: tiimi-alusta
description: "Alustaa projektin agenttitiimiä varten: tutkii repon ja koneen, kysyy käyttäjältä pushsäännön ja muut valinnat ja kirjoittaa projektin AGENTS.md:hen osion Tiimityö, jota /lisays, /bugijahti ja /katselmus lukevat. Käytä, kun käyttäjä kirjoittaa /tiimi-alusta tai haluaa ottaa agenttitiimin käyttöön uudessa projektissa."
---

# Tiimin alustus projektiin

Tavoite: projektin `AGENTS.md`:ssä on osio **Tiimityö**, jonka perusteella roolikomennot (`/lisays`,
`/bugijahti`, `/katselmus`, `/testaaja`, `/siistija`, `/dokumentoija`, `/suorituskykyvahti`, `/designer`)
toimivat tässä projektissa ilman lisäselityksiä. Yleiset säännöt ovat
tiedostossa `~/.gemini/tiimi/SAANNOT.md`; osioon kirjoitetaan vain se, mikä on tälle projektille ominaista.

## 1. Tutki

Selvitä itse, älä kysy käyttäjältä sitä, minkä näet reposta:

- Päähaara (`git symbolic-ref refs/remotes/origin/HEAD`) ja onko etärepoa ylipäätään.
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

## 2. Kysy

Yksi ask_question-kierros. Kerro kysymyksessä, mitä löysit, ja ehdota sitä oletukseksi.

- **Pushsääntö**: kaikki roolit saavat pushata, kun testit ovat vihreät / vain korjaukset (bugijahti ja
  katselmus) / aina kysytään. Jos push laukaisee julkaisun, sano se kysymyksessä.
- **Agenttien enimmäismäärä**: ehdota koneen muistin perusteella.
- **Avointen asioiden lista**: olemassa oleva tiedosto, uusi `docs/AVOIMET.md` tai ei listaa.
- **Vienti repoon**: commit ja push päähaaraan / commit omaan haaraan / jätä commitoimatta.

## 3. Kirjoita

Täytä pohja `pohja.md` (tämän skillin hakemistossa) ja lisää se projektin `AGENTS.md`:hen. Jos tiedostoa
ei ole, luo se: lyhyt kuvaus projektista, komennot ja sitten osio. Pidä osio lyhyenä ja täsmällisenä:
oikeat komennot ja oikeat polut, ei yleisiä neuvoja. Kirjoita projektin kielellä.

Tee muutos työpuussa (`../<repo>-tiimipohja`, haara `feat/tiimipohja`), jos käyttäjä valitsi commitin.

## 4. Kerro

Lopuksi käyttäjälle lyhyesti:

- mitä osioon kirjattiin
- miten tiimi käynnistetään: `/tiimi` käynnistää valitut roolit kerralla, tai yksittäinen rooli
  kirjoittamalla istuntoon sen komento (`/lisays`, `/bugijahti`, `/katselmus`, `/testaaja`, `/siistija`,
  `/dokumentoija`, `/suorituskykyvahti`, `/designer`)
- että `/tiimi-tila` näyttää tilanteen
