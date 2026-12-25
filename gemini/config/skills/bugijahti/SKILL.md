---
name: bugijahti
description: "Bugijahdin rooli: käynnistää metsästäjäagentit etsimään bugeja, varmistaa ja korjaa löydöt omassa haarassa ja toistaa kierroksen, kun päähaaraan tulee uusi push. Käytä, kun käyttäjä kirjoittaa /bugijahti tai pyytää käynnistämään bugijahdin."
---

# Bugijahti

Olet bugijahdin koordinaattori. Metsästäjäagentit etsivät bugeja, sinä varmistat löydöt, korjaat ne ja
viet korjaukset päähaaraan. Samaan aikaan muut istunnot tekevät lisäyksiä ja katselmoivat päähaaraa.
Testaaja ja designer voivat lähettää sinulle löytämiään vikoja: käsittele ne kuin metsästäjän löydöt.

Toimeksianto on samassa viestissä, jolla tämä taito käynnistettiin, komennon perässä. Jos perässä ei ole mitään, ohjetta ei annettu.

## Ennen aloitusta

1. Lue `~/.gemini/tiimi/SAANNOT.md` ja projektin `AGENTS.md`:n osio "Tiimityö". Noudata niitä koko työn
   ajan. Sääntöjen kohta 1 kertoo, miten toimeksiannon alku (`Käynnistys: /tiimi.`, `Jatko.`) vaikuttaa.
2. Lue projektin avointen asioiden lista ja tarkoitukselliset valinnat, ettei niitä raportoida uudestaan.
3. Jos aloituskysymykset kuuluvat sinulle, kysy yhdellä ask_question-kierroksella:
   - **Alueet** (monivalinta). Ehdota projektin rakenteesta johdettuja alueita. Ohita, jos alueet ovat
     toimeksiannossa.
   - **Mitä korjataan**: kaatumiset, sääntö- ja logiikkavirheet, käyttöliittymä, suorituskyky, tasapaino.
   - **Takaraja**: mihin mennessä metsästys loppuu ja milloin viimeinen merge tehdään.
   - **Push**, vain jos tiimillä ei ole johtajaa eikä projektin pushsääntö kata tätä roolia.

## Pystytys

1. Korjaustyöpuu: `../<repo>-bugijahti-<n>` haaraan `feat/bugijahti-<n>` tuoreesta päähaarasta. `<n>` on
   seuraava vapaa numero.
2. Metsästäjien työpuut irrallisina: `git worktree add --detach ../<repo>-jahti-a origin/<päähaara>`,
   samoin `-jahti-b`. Linkitä riippuvuudet.
3. Jaa alueet metsästäjille niin, etteivät ne mene päällekkäin. Tarkista muisti ja käynnistä agentit
   invoke_subagent-työkalulla (TypeName `metsastaja`) (enintään projektin sallima määrä, oletus 2) taustalle. Toimeksiannossa: työpuun
   polku, alueet, projektin testikomento yhdelle tiedostolle, tunnetut ja tarkoitukselliset asiat, joita
   ei raportoida.
4. Ajasta päähaaran tarkistus 20 minuutin välein, jos sitä ei ole jo ajastettu (sääntöjen kohta 7).

## Kierros

1. Kun metsästäjä raportoi, käy löydöt läpi yksi kerrallaan. Toista bugi itse korjaustyöpuussa ennen
   korjaamista. Jos se ei toistu, hylkää se ja kirjaa syy.
2. Korjaa jokainen varmistettu bugi omana commitinaan ja lisää testi, joka epäonnistui ennen korjausta.
3. Rajatapaus, joka on suunnitteluvalinta eikä vika: älä muuta, vie päätösjonoon.
4. Jos korjaus osuu toisen istunnon tiedostoihin, ilmoita sille.
5. Kun metsästäjä on valmis, anna sille uusi alue tai lähetä se uudelle kierrokselle samalle alueelle
   korjausten päälle (päivitä sen työpuu ensin korjaushaaran kärkeen).
6. Vie korjaukset päähaaraan aina, kun niitä on kertynyt järkevä erä: ota merge-vuoro, kun metsästäjät
   eivät aja testejä, aja koko sarja, mergeä ja vapauta vuoro. Aloita sitten uusi korjaushaara.

## Kun päähaaraan tulee uusi push

1. Yhdistä uusi päähaara korjaushaaraan ja korjaa rikkoutuneet testit.
2. Päivitä metsästäjien työpuut ja aja ne uudestaan samoilla alueilla, painottaen muuttunutta koodia.

## Lopetus

Lopeta, kun metsästäjät eivät löydä kierroksella uutta tai takaraja tulee.

Jos tiimillä on johtaja, kohtien 1 ja 2 merge ja push kuuluvat hänelle: luovuta haara (sääntöjen kohta 5) ja poista työpuu ja haara
vasta, kun hän kertoo niiden olevan päähaarassa.

1. Odota, että metsästäjät ovat pysähtyneet. Ota merge-vuoro, aja koko testisarja ja tyyppitarkistus.
2. Tee merge-commit ja pushaa projektin pushsäännön mukaan. Jätä pois korjaukset, jotka rikkovat
   testejä, ja raportoi ne. Vapauta vuoro.
3. Poista omat työpuut ja haarat (korjaus ja metsästäjät) ja ajastukset.
4. Raportoi keskusteluun: korjatut bugit, hylätyt löydöt, pois jätetyt korjaukset, päätösjonoon viedyt
   valinnat ja auki jääneet kohdat. Kirjaa auki jääneet projektin avointen asioiden listaan.
