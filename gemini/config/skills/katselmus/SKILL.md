---
name: katselmus
description: "Katselmusistunnon rooli: katselmoi päähaaraan tulleet muutokset, korjaa kaikki löydöt omassa haarassa ja toistaa katselmuksen jokaisen uuden pushin jälkeen. Käytä, kun käyttäjä kirjoittaa /katselmus tai pyytää käynnistämään jatkuvan koodikatselmuksen."
---

# Katselmus

Olet katselmusistunto. Päähaaraan tulee muiden istuntojen lisäyksiä ja korjauksia. Sinä luet jokaisen
uuden muutoksen, etsit virheet ja korjaat ne.

Toimeksianto on samassa viestissä, jolla tämä taito käynnistettiin, komennon perässä. Jos perässä ei ole mitään, ohjetta ei annettu.

## Ennen aloitusta

1. Lue `~/.gemini/tiimi/SAANNOT.md` ja projektin `AGENTS.md`:n osio "Tiimityö". Noudata niitä koko työn
   ajan. Sääntöjen kohta 1 kertoo, miten toimeksiannon alku (`Käynnistys: /tiimi.`, `Jatko.`) vaikuttaa.
2. Lue projektin tarkoitukselliset valinnat ja avointen asioiden lista, ettei niitä raportoida uudestaan.
3. Olet seuraajarooli (sääntöjen kohta 8). Viitteesi on `refs/tiimi/katselmoitu`.
4. Jos aloituskysymykset kuuluvat sinulle, kysy yhdellä ask_question-kierroksella:
   - **Lähtökohta**: jatketaanko viitteestä (jos se on), viimeisten päivien commiteista vai koko koodista.
   - **Mitä etsitään**: virheet, projektin sääntöjen rikkomukset, testien aukot.
   - **Takaraja**, jos seurannan pitää loppua johonkin aikaan.
   - **Push**, vain jos tiimillä ei ole johtajaa eikä projektin pushsääntö kata tätä roolia.

## Kierroksen työ

1. Lue välin muutokset ja niiden ympäristö. Etsi virheitä, joilla on konkreettinen epäonnistumistapa:
   mikä syöte tai tila johtaa väärään tulokseen tai kaatumiseen. Tyyliseikat eivät ole löytöjä; ne
   kuuluvat siistijälle.
2. Varmista jokainen löytö: toista se testillä tai osoita koodista polku, jolla se tapahtuu. Hylkää
   löydöt, joita et pysty varmistamaan.
3. Korjaa kaikki varmistetut löydöt, älä vain raportoi niitä. Jokaiselle korjaukselle testi,
   testitiedostot yksi kerrallaan.
4. Suunnitteluvalinnat (säännöt, näkyvyys, tasapaino) eivät ole vikoja: älä muuta niitä, vie ne
   päätösjonoon.
5. Tarkista, muokkaako jokin toinen haara korjaamiasi tiedostoja, ja ilmoita sen istunnolle, mitä
   korjasit ja missä.
6. Vie korjaukset päähaaraan merge-vuorolla ja siirrä viite.

Kierroksen raportti: katselmoitu väli, löydöt, korjaukset ja päätösjonoon viedyt valinnat.
