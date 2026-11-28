import type { Framing } from '../shared/classification.ts';

// Synthetic examples authored for this experiment. Neither evaluation/cases.ts
// nor the CNN excerpts are used for training or selecting model settings.
// Matching EN/DE rows share a group and always stay in the same split.
const examples: Record<Framing, { en: string; de: string }> = {
  negative: {
    en: `An armed man opened fire in a restaurant and several diners lost their lives.
Doctors have diagnosed the mayor with an aggressive malignant tumour.
A passenger aircraft came down in the mountains with nobody surviving.
A mother describes the sexual violence she suffered at the hands of her partner.
Rising water swept away a village and residents have nowhere to sleep.
The factory shut permanently, leaving its entire workforce without an income.
Two cyclists sustained life-threatening wounds when a lorry hit them.
A bomb tore through an apartment building while families were sleeping.
Food supplies have collapsed and children are becoming severely malnourished.
The missing teenager was found lifeless in the river.
A fast-moving blaze consumed a residential block overnight.
An infectious illness is spreading rapidly and intensive care units are full.
Families are mourning relatives who did not survive the train derailment.
The new medicine failed and the patients' conditions deteriorated.
Armed forces shelled a school and children were taken to hospital.
Police uncovered a network trafficking people into forced labour.
The storm demolished coastal homes and cut off entire communities.
A court heard how a man repeatedly beat his wife over many years.
Mine workers suffocated when an underground tunnel collapsed.
The number of people sleeping on the streets has risen sharply.
Firefighters found two victims who had died in the house.
An ambulance was struck and the patient inside was killed.
Fresh fighting has broken out despite yesterday's peace talks.
The singer's illness has returned and doctors say it cannot be cured.
The rescue attempt ended in tragedy when the boat sank.
Cancer claimed the life of a much-loved local teacher.
Several people were stabbed in an unprovoked attack at the station.
The harvest has failed again and villagers face starvation.
An elderly couple lost their savings in a financial scam.
The town's only hospital is closing, leaving residents without urgent care.`,
    de: `Ein bewaffneter Mann schoss in einem Restaurant; mehrere Gäste kamen ums Leben.
Ärzte haben beim Bürgermeister einen aggressiven bösartigen Tumor festgestellt.
Ein Passagierflugzeug zerschellte in den Bergen, niemand überlebte.
Eine Mutter schildert die sexuelle Gewalt durch ihren Partner.
Wassermassen rissen ein Dorf mit; die Bewohner haben keinen Schlafplatz mehr.
Die Fabrik schließt endgültig und die gesamte Belegschaft steht ohne Einkommen da.
Ein Lastwagen erfasste zwei Radfahrer, die lebensgefährliche Verletzungen erlitten.
Eine Bombe zerriss ein Wohnhaus, während die Familien schliefen.
Die Versorgung ist zusammengebrochen, Kinder leiden an schwerer Unterernährung.
Der vermisste Jugendliche wurde leblos im Fluss gefunden.
In der Nacht fraßen sich Flammen durch einen Wohnblock.
Eine ansteckende Krankheit breitet sich rasch aus, die Intensivstationen sind voll.
Familien trauern um Angehörige, die das Zugunglück nicht überlebt haben.
Das neue Medikament wirkte nicht und der Zustand der Patienten verschlechterte sich.
Soldaten beschossen eine Schule, Kinder mussten ins Krankenhaus gebracht werden.
Die Polizei entdeckte ein Netzwerk für Menschenhandel und Zwangsarbeit.
Der Sturm verwüstete Häuser an der Küste und schnitt ganze Gemeinden ab.
Vor Gericht wurde bekannt, dass ein Mann seine Frau jahrelang schlug.
Bergarbeiter erstickten beim Einsturz eines unterirdischen Stollens.
Die Zahl der Menschen, die auf der Straße schlafen müssen, steigt stark an.
Die Feuerwehr fand zwei Opfer, die im Haus gestorben waren.
Ein Rettungswagen wurde getroffen und der Patient darin getötet.
Trotz der Friedensgespräche von gestern sind neue Kämpfe ausgebrochen.
Die Krankheit der Sängerin ist zurückgekehrt und gilt als unheilbar.
Der Rettungsversuch endete tragisch, als das Boot unterging.
Eine beliebte Lehrerin ist ihrer Krebserkrankung erlegen.
Am Bahnhof wurden mehrere Menschen ohne erkennbaren Anlass niedergestochen.
Die Ernte ist erneut ausgefallen, den Dorfbewohnern droht der Hungertod.
Ein älteres Ehepaar verlor seine Ersparnisse durch Anlagebetrug.
Das einzige Krankenhaus der Stadt schließt und die Notversorgung fällt weg.`,
  },
  positive: {
    en: `Hostages held for months have been freed and embraced their loved ones.
Diplomats signed a peace deal that brings years of armed hostilities to an end.
All passengers were safely evacuated before the aircraft caught fire.
Search teams located the lost hikers alive and led them back to safety.
An innocent prisoner was exonerated after new evidence cleared her name.
Aid deliveries finally reached hungry families in the isolated town.
A missing little boy has been found safe at his grandparents' house.
The two countries agreed to release prisoners and stop launching missiles.
Volunteers raised enough money to save families from losing their housing.
Emergency crews pulled everyone out of the sinking ferry unharmed.
A new vaccination campaign has prevented thousands of serious infections.
The separated siblings met again for the first time in twenty years.
A pilot landed the damaged aircraft safely and everyone walked away.
A victim of domestic violence has moved into secure housing with her children.
The community celebrates as clean drinking water reaches every household.
An endangered species is thriving following a successful protection programme.
The children held in captivity are finally home with their parents.
Scientists developed a test that detects dangerous infections much earlier.
The company reversed its closure plan and saved hundreds of jobs.
Neighbours organised a joyful festival and raised funds for local families.`,
    de: `Die seit Monaten festgehaltenen Geiseln sind frei und umarmten ihre Angehörigen.
Ein Friedensabkommen beendet die jahrelangen bewaffneten Auseinandersetzungen.
Alle Passagiere konnten das Flugzeug verlassen, bevor es Feuer fing.
Suchtrupps fanden die Wanderer lebend und brachten sie in Sicherheit.
Eine unschuldig Inhaftierte wurde nach neuen Beweisen vollständig entlastet.
Hilfslieferungen haben die hungernden Familien in der abgeschnittenen Stadt erreicht.
Ein vermisster kleiner Junge wurde wohlbehalten bei seinen Großeltern gefunden.
Beide Staaten wollen Gefangene freilassen und den Raketenbeschuss einstellen.
Ehrenamtliche sammelten genug Geld, damit Familien ihre Wohnungen behalten können.
Rettungskräfte holten alle Menschen unverletzt von der sinkenden Fähre.
Eine Impfkampagne hat Tausende schwere Infektionen verhindert.
Die getrennten Geschwister trafen sich nach zwanzig Jahren wieder.
Ein Pilot landete die beschädigte Maschine sicher, alle konnten sie verlassen.
Eine von häuslicher Gewalt betroffene Frau lebt mit ihren Kindern nun in einer sicheren Unterkunft.
Die Gemeinde feiert, weil nun jeder Haushalt sauberes Trinkwasser erhält.
Eine bedrohte Tierart erholt sich dank eines erfolgreichen Schutzprogramms.
Die entführten Kinder sind endlich wieder bei ihren Eltern zu Hause.
Forscher entwickelten einen Test, der gefährliche Infektionen früher erkennt.
Das Unternehmen verzichtet auf die Schließung und erhält Hunderte Arbeitsplätze.
Die Nachbarschaft veranstaltete ein fröhliches Fest und sammelte Spenden für Familien.`,
  },
  recovery: {
    en: `After months of chemotherapy, tests show the patient is now free of disease.
The wounded firefighter has regained his strength and returned to his family.
A survivor describes learning to enjoy life again following a traumatic assault.
The teenager who suffered a brain injury is walking again after rehabilitation.
Doctors announced that the woman's tumour has completely disappeared.
Residents move into newly constructed homes following last year's landslide.
The town has rebuilt its hospital and restored services after the hurricane.
His journey back to health after leukaemia is the focus of the documentary.
A former soldier is making steady progress in therapy for post-traumatic stress.
The child who was seriously burned has healed and is back at school.
She celebrates five years of remission after treatment for breast cancer.
The economy is recovering and formerly unemployed residents are finding work.
The family speaks about overcoming grief and rebuilding their lives.
The injured athlete has finished rehabilitation and can compete again.
The forest is growing back after the devastating fire two years ago.
A new operation restored the sight of patients who had gone blind.
The woman who survived sepsis is celebrating a successful return to everyday life.
The village is flourishing again following years of drought and poverty.
The documentary follows a successful recovery from a serious eating disorder.
The clinic's new treatment has put a patient's chronic illness into remission.`,
    de: `Nach Monaten der Chemotherapie zeigen die Untersuchungen keine Erkrankung mehr.
Der verletzte Feuerwehrmann ist wieder zu Kräften gekommen und bei seiner Familie.
Eine Überlebende erzählt, wie sie nach einem traumatischen Übergriff wieder Lebensfreude fand.
Der Jugendliche mit der Hirnverletzung kann nach der Rehabilitation wieder gehen.
Ärzte teilten mit, dass der Tumor der Frau vollständig verschwunden ist.
Nach dem Erdrutsch im vergangenen Jahr beziehen Bewohner neu gebaute Häuser.
Die Stadt hat ihr Krankenhaus nach dem Wirbelsturm wieder aufgebaut und eröffnet.
Der Dokumentarfilm begleitet seinen Weg zurück ins Leben nach der Leukämie.
Ein ehemaliger Soldat macht bei der Behandlung seiner Traumafolgen gute Fortschritte.
Das Kind mit schweren Verbrennungen ist gesund und geht wieder zur Schule.
Nach der Brustkrebsbehandlung feiert sie fünf Jahre ohne Rückfall.
Die Wirtschaft erholt sich und ehemals Arbeitslose finden wieder Beschäftigung.
Die Familie erzählt, wie sie ihre Trauer bewältigt und ihr Leben neu aufgebaut hat.
Die verletzte Sportlerin hat ihre Reha abgeschlossen und kann wieder antreten.
Zwei Jahre nach dem verheerenden Feuer wächst der Wald wieder nach.
Eine neue Operation gab erblindeten Patienten ihr Augenlicht zurück.
Die Frau hat ihre Blutvergiftung überstanden und feiert die Rückkehr in den Alltag.
Nach Jahren der Dürre und Armut blüht das Dorf wieder auf.
Der Film begleitet die erfolgreiche Überwindung einer schweren Essstörung.
Eine neue Behandlung hat die chronische Erkrankung eines Patienten zum Stillstand gebracht.`,
  },
  neutral: {
    en: `The detective series returns with a fictional investigation into a violent crime.
An author explains how she invented the villain in her latest thriller.
A history lesson examines the causes of a nineteenth-century battle.
The museum has opened a display about medicine during the Middle Ages.
The article lists practical steps for checking smoke alarms at home.
A training exercise helps firefighters practise responding to emergencies.
The football club is working on its attacking tactics before Saturday's match.
A software patch resolves the error that caused the programme to stop working.
The restaurant serves soup and freshly baked bread on Fridays.
Commuters can use a new tram route from the station to the university.
The board game asks players to solve an imaginary kidnapping.
A theatre production explores a fictional family's experience of grief.
Students learn how vaccines work in biology class.
The guide describes where to store a first-aid kit.
The insurance article explains what the term accidental damage means.
A film critic reviews the latest disaster movie and its special effects.
The planetarium is offering a show about comets and meteors.
The new dictionary explains the origin of the German word Krieg.
A local survey asks residents which colour they prefer for the library walls.
The weather forecast promises sunshine for the weekend.
A podcast discusses how mystery writers research police procedure.
The chess player launched an attack on the opponent's king.
The charity publishes its meeting dates and annual accounts.
The page compares the nutritional information of different breakfast cereals.`,
    de: `Die Krimiserie kehrt mit einer erfundenen Ermittlung zu einem Gewaltverbrechen zurück.
Eine Autorin erklärt, wie sie den Bösewicht ihres neuen Thrillers erfunden hat.
Im Geschichtsunterricht geht es um die Ursachen einer Schlacht im neunzehnten Jahrhundert.
Das Museum eröffnet eine Ausstellung über Medizin im Mittelalter.
Der Artikel erklärt, wie man die Rauchmelder zu Hause überprüft.
Bei einer Übung trainiert die Feuerwehr den Umgang mit Notfällen.
Der Fußballverein arbeitet vor dem Spiel am Samstag an seiner Angriffstaktik.
Ein Software-Patch behebt den Fehler, der das Programm zum Absturz brachte.
Das Restaurant bietet freitags Suppe und frisch gebackenes Brot an.
Eine neue Straßenbahnlinie verbindet den Bahnhof mit der Universität.
In dem Brettspiel lösen die Spieler einen erfundenen Entführungsfall.
Ein Theaterstück zeigt die Trauer einer fiktiven Familie.
Im Biologieunterricht lernen Schüler, wie Impfungen funktionieren.
Der Ratgeber beschreibt den richtigen Aufbewahrungsort für den Verbandskasten.
Ein Versicherungsartikel erläutert die Bedeutung des Begriffs Unfallschaden.
Ein Filmkritiker bewertet den neuen Katastrophenfilm und seine Spezialeffekte.
Das Planetarium zeigt eine Vorführung über Kometen und Meteore.
Das neue Wörterbuch erklärt die Herkunft des Wortes Krieg.
Eine Umfrage fragt nach der Wunschfarbe für die Wände der Bibliothek.
Der Wetterbericht kündigt Sonnenschein für das Wochenende an.
Ein Podcast erklärt, wie Krimiautoren über Polizeiarbeit recherchieren.
Der Schachspieler greift den gegnerischen König an.
Der Verein veröffentlicht seine Sitzungstermine und den Jahresabschluss.
Die Seite vergleicht die Nährwerte verschiedener Frühstücksflocken.`,
  },
  mixed: {
    en: `Several hostages were released, but a number of others are still held captive.
Rescuers brought one child to safety while another remains trapped underground.
The ceasefire has reduced the fighting, although civilians are still being wounded.
One village has been rebuilt, but neighbouring communities remain in ruins.
The treatment cured some participants while others developed severe complications.
The missing father was found alive, but search teams have not located his daughter.
Some workers kept their jobs, while hundreds of colleagues were made redundant.
Flood water has receded in the town centre, but families outside town are still stranded.
The family welcomed one son home while mourning the loss of his brother.
The operation saved her life, but she faces permanent damage to her health.
Peace negotiations have made progress, yet attacks continue in several areas.
The new aid route brings food to some villages, while others are still starving.
Two survivors were pulled from the rubble; several other residents are unaccounted for.
The patient's tumour has shrunk, but doctors found new damage to her lungs.
Thousands have returned to their homes, although many remain too damaged to inhabit.
Some children are back at school, while others remain displaced by the violence.`,
    de: `Mehrere Geiseln wurden freigelassen, andere werden weiterhin gefangen gehalten.
Ein Kind wurde in Sicherheit gebracht, ein anderes sitzt noch unter der Erde fest.
Die Waffenruhe hat die Kämpfe verringert, doch Zivilisten werden weiter verwundet.
Ein Dorf ist wieder aufgebaut, die Nachbarorte liegen jedoch weiterhin in Trümmern.
Die Behandlung heilte einige Teilnehmer, bei anderen traten schwere Komplikationen auf.
Der vermisste Vater wurde lebend gefunden, seine Tochter wird noch gesucht.
Einige Beschäftigte behalten ihre Stellen, Hunderte Kollegen werden jedoch entlassen.
Im Zentrum sinkt das Hochwasser, außerhalb sitzen Familien weiterhin fest.
Die Familie begrüßte einen Sohn zu Hause und trauert gleichzeitig um seinen Bruder.
Die Operation rettete ihr Leben, sie muss aber mit bleibenden Gesundheitsschäden rechnen.
Die Friedensverhandlungen kommen voran, trotzdem gibt es weiterhin Angriffe.
Die neue Hilfsroute versorgt einige Dörfer, in anderen hungern die Menschen noch.
Zwei Überlebende wurden aus den Trümmern gezogen; mehrere Bewohner bleiben verschwunden.
Der Tumor der Patientin ist kleiner geworden, aber ihre Lunge wurde weiter geschädigt.
Tausende sind zurückgekehrt, doch viele Häuser sind weiterhin unbewohnbar.
Einige Kinder gehen wieder zur Schule, andere sind wegen der Gewalt noch auf der Flucht.`,
  },
  uncertain: {
    en: `Unverified social media posts claim that a building has collapsed.
Officials cannot confirm whether anyone was hurt in the incident.
There are conflicting accounts of what happened at the border crossing.
The cause of the loud noise is unknown and reports of damage are unconfirmed.
Police say it is too early to know whether a crime took place.
The newspaper could not independently verify claims of civilian casualties.
Rumours that the factory is closing have not been confirmed by the company.
Medical staff are investigating a suspected outbreak but no diagnosis has been established.
Witnesses disagree about whether the missing man was on board the boat.
An online report alleges an attack, but authorities say they have no evidence yet.
The number of people affected is unknown and initial estimates may change.
There may have been an accident, although emergency services have not verified the report.
It remains unclear whether the apparent gunshots came from weapons or fireworks.
The aid organisation says it has not confirmed reports of starvation in the town.
Investigators are checking a possible threat and have released no further details.
Reports that the patient has died are disputed by the hospital.`,
    de: `Ungeprüfte Beiträge in sozialen Medien behaupten, ein Gebäude sei eingestürzt.
Die Behörden können nicht bestätigen, ob bei dem Vorfall jemand zu Schaden kam.
Es gibt widersprüchliche Angaben zu den Ereignissen am Grenzübergang.
Die Ursache des lauten Knalls ist unbekannt, Schäden sind bisher nicht bestätigt.
Laut Polizei ist es zu früh, um von einer Straftat auszugehen.
Die Zeitung konnte die Angaben über zivile Opfer nicht unabhängig überprüfen.
Gerüchte über eine Werksschließung wurden vom Unternehmen nicht bestätigt.
Das Krankenhaus untersucht einen möglichen Ausbruch, eine Diagnose steht noch aus.
Zeugen widersprechen sich bei der Frage, ob der Vermisste an Bord war.
Im Internet wird ein Angriff behauptet, der Polizei fehlen bislang Belege.
Wie viele Menschen betroffen sind, ist unbekannt; erste Zahlen können sich noch ändern.
Möglicherweise gab es einen Unfall, die Rettungsleitstelle konnte die Meldung nicht verifizieren.
Ob die vermeintlichen Schüsse von Waffen oder Feuerwerk stammen, bleibt offen.
Die Hilfsorganisation hat die Berichte über Hunger in der Stadt nicht bestätigt.
Ermittler prüfen eine mögliche Bedrohung und nennen bisher keine Einzelheiten.
Das Krankenhaus widerspricht Meldungen, der Patient sei gestorben.`,
  },
};

export interface TrainingExample {
  id: string;
  group: string;
  text: string;
  language: 'en' | 'de';
  framing: Framing;
  split: 'train' | 'validation';
}

export const trainingExamples: TrainingExample[] = Object.entries(
  examples,
).flatMap(([framing, languages]) => {
  const english = languages.en.split('\n');
  const german = languages.de.split('\n');
  if (english.length !== german.length)
    throw new Error(`Unpaired translations for ${framing}`);
  return english.flatMap((text, index) =>
    ['en', 'de'].map((language) => ({
      id: `${framing}-${index}-${language}`,
      group: `${framing}-${index}`,
      text: language === 'en' ? text : german[index]!,
      language: language as 'en' | 'de',
      framing: framing as Framing,
      split: index % 5 === 0 ? ('validation' as const) : ('train' as const),
    })),
  );
});

export function normalizeExampleText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

export function assertDatasetSeparation(
  evaluationItems: readonly { text: string }[],
): void {
  const trainingTexts = new Set(
    trainingExamples.map((example) => normalizeExampleText(example.text)),
  );
  if (
    evaluationItems.some((example) =>
      trainingTexts.has(normalizeExampleText(example.text)),
    )
  ) {
    throw new Error('Evaluation overlaps fitting or validation.');
  }
  const trainingGroups = new Set(
    trainingExamples
      .filter((example) => example.split === 'train')
      .map((example) => example.group),
  );
  if (
    trainingExamples
      .filter((example) => example.split === 'validation')
      .some((example) => trainingGroups.has(example.group))
  ) {
    throw new Error('Translation group crosses splits.');
  }
}
