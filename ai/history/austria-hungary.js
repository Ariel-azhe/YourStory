/*
  austria-hungary.js

  What really happened up to each date where an off-history Austria-Hungary
  path can currently end, written by hand (by Claude, not generated through
  the game's Gemini prompt). ai/history/load.js copies these into the shared
  history cache, where the popup finds them. Check before citing.
*/

const E = {
  sarajevo: ['1914-06-28', 'Gavrilo Princip assassinates Archduke Franz Ferdinand and Sophie in Sarajevo.'],
  blankCheque: ['1914-07-06', 'After the Hoyos mission to Berlin, Germany promises Vienna its full support: the "blank cheque".'],
  ultimatum: ['1914-07-23', 'Vienna delivers a 48-hour ultimatum to Serbia.'],
  reply: ['1914-07-25', 'Serbia accepts most of the terms but not all. Vienna breaks off relations and orders partial mobilization.'],
  warSerbia: ['1914-07-28', 'Austria-Hungary declares war on Serbia.'],
  generalMob: ['1914-07-31', 'Austria-Hungary orders general mobilization, after Russia has done the same.'],
  warSpreads: ['1914-08-04', 'Germany is at war with Russia and France and invades Belgium; Britain declares war on Germany.'],
  warRussia: ['1914-08-06', 'Austria-Hungary declares war on Russia.'],
  serbiaInvaded: ['1914-08-12', 'Austro-Hungarian forces invade Serbia; France and Britain are now at war with the Monarchy.'],
  cer: ['1914-08-24', 'Serbia wins the Battle of Cer, and the first invasion is driven out of the country.'],
  krasnik: ['1914-08-25', 'Austro-Hungarian forces win at Kraśnik as the great battles in Galicia open.'],
  gnilaLipa: ['1914-08-30', 'Russian armies defeat the Austro-Hungarian forces east of Lemberg on the Gnila Lipa.'],
  lemberg: ['1914-09-03', 'Russian troops take Lemberg, the capital of Galicia.'],
  galiciaRetreat: ['1914-09-11', 'After defeat at Rawa Ruska, Conrad orders a general retreat from Galicia; Przemyśl is soon besieged.'],
  przemyslRelief: ['1914-10-09', 'Przemyśl is relieved for the first time as Austro-German offensives push back the Russians.'],
  ottoman: ['1914-11-02', 'The Ottoman Empire enters the war on the side of the Central Powers; Russia declares war on it.'],
  thirdSerbia: ['1914-11-06', 'General Potiorek opens a new invasion of Serbia.'],
  przemyslSiege2: ['1914-11-09', 'Przemyśl is besieged again as the Russians advance once more.'],
  kolubara: ['1914-11-16', 'Heavy fighting begins on the Kolubara river in Serbia.'],
  serbiaFails: ['1914-12-15', 'Serbia retakes Belgrade and expels the invaders for the third time.'],
  carpathians: ['1915-01-23', 'Winter offensives begin in the Carpathians, at terrible cost in men lost to battle and frost.'],
  przemyslFalls: ['1915-03-22', 'Przemyśl surrenders to Russia with its whole garrison.'],
  londonTreaty: ['1915-04-26', 'Italy secretly agrees to join the Entente in the Treaty of London.'],
  gorlice: ['1915-05-02', 'The Austro-German offensive at Gorlice-Tarnów breaks through the Russian front.'],
  italyWar: ['1915-05-23', 'Italy declares war on Austria-Hungary, opening a new front.'],
  przemyslBack: ['1915-06-03', 'Central Powers forces retake Przemyśl.'],
  lembergBack: ['1915-06-22', 'Austro-Hungarian troops retake Lemberg.'],
  isonzo1: ['1915-06-23', 'Italy opens the first of its offensives on the Isonzo river.'],
  isonzo2: ['1915-07-18', 'The Second Battle of the Isonzo begins, with heavy losses on both sides.'],
  warsaw: ['1915-08-05', 'German forces enter Warsaw as Russia retreats from Poland.'],
};

const events = (...keys) => keys.map((k) => ({ date: E[k][0], event: E[k][1] }));

const SOURCES = [
  'Christopher Clark, The Sleepwalkers: How Europe Went to War in 1914',
  'Samuel R. Williamson Jr., Austria-Hungary and the Origins of the First World War',
  'Holger H. Herwig, The First World War: Germany and Austria-Hungary, 1914-1918',
  'Manfried Rauchensteiner, The First World War and the End of the Habsburg Monarchy, 1914-1918',
  'Norman Stone, The Eastern Front, 1914-1917',
];
const UNCERTAINTY = 'The events and dates here are well established, though some dates vary slightly between accounts. Historians still debate how far each government was responsible for the war and how far Vienna and Berlin expected it to stay local.';

const SUMMARIES = {
  '1914-07-28': {
    headline: 'Vienna Declares War on Serbia',
    description: 'After Franz Ferdinand was killed in Sarajevo, Vienna blamed Serbia and resolved to settle with it by force. With Germany\'s promise of support, it sent an ultimatum designed to be hard to accept, rejected Serbia\'s conciliatory but incomplete reply, and declared war.',
    events: events('sarajevo', 'blankCheque', 'ultimatum', 'reply', 'warSerbia'),
    situation: 'Austria-Hungary is at war with Serbia, though only that local war has been declared. Russia is taking military precautions in support of Serbia, Britain is pressing for mediation, and Germany stands behind Vienna.',
  },
  '1914-08-20': {
    headline: 'A Local War Becomes a Continental One',
    description: 'Vienna\'s war on Serbia did not stay local. Russia mobilized in Serbia\'s support, Germany went to war with Russia and France, and Britain entered after the invasion of Belgium. Austria-Hungary had to fight on two fronts, and its first invasion of Serbia met determined resistance.',
    events: events('warSerbia', 'generalMob', 'warSpreads', 'warRussia', 'serbiaInvaded'),
    situation: 'Austro-Hungarian troops in Serbia are being pushed back around Cer, an unexpected setback against a much smaller state. The bulk of the army is deploying in Galicia to face Russia, and Italy and Romania have stayed neutral despite their ties to the Monarchy.',
  },
  '1914-09-01': {
    headline: 'Defeat in Serbia, Crisis in Galicia',
    description: 'The war\'s first month went badly. Serbia drove out the first invasion, and Conrad\'s armies met Russia in huge battles across Galicia. Early success at Kraśnik was followed by defeat east of Lemberg, at a cost of very heavy casualties.',
    events: events('warRussia', 'cer', 'krasnik', 'gnilaLipa'),
    situation: 'Austria-Hungary is at war with Serbia, Russia, France and Britain. Its forces in eastern Galicia are falling back toward Lemberg while fighting continues at Komarów. Germany, its main ally, is heavily committed in France and East Prussia.',
  },
  '1914-11-05': {
    headline: 'A Battered Army, a Wider War',
    description: 'The Galician battles cost Austria-Hungary much of its trained pre-war army and forced a long retreat, with Lemberg lost and Przemyśl besieged before being relieved. Vienna now depended increasingly on German help in the east, and its attempts on Serbia had still not succeeded.',
    events: events('lemberg', 'galiciaRetreat', 'przemyslRelief', 'ottoman'),
    situation: 'The front in the east remains in motion, with Russian forces pressing forward again. In Serbia, General Potiorek is preparing a further offensive. The Ottoman Empire has joined the Central Powers, and the war no longer looks likely to end quickly.',
  },
  '1914-11-10': {
    headline: 'A New Invasion of Serbia',
    description: 'After heavy losses and retreat in Galicia, the Monarchy faced Russia with a much weakened army, relying more on German support. On the southern front Potiorek launched another attempt to defeat Serbia, while in the east Przemyśl was cut off again.',
    events: events('galiciaRetreat', 'przemyslRelief', 'ottoman', 'thirdSerbia', 'przemyslSiege2'),
    situation: 'Austro-Hungarian troops are advancing in western Serbia against exhausted, poorly supplied defenders. In the east, Przemyśl and its garrison are besieged. At home the war economy is under strain, and the Army High Command holds wide powers.',
  },
  '1914-11-15': {
    headline: 'Advancing in Serbia, Besieged in Galicia',
    description: 'The war had settled into a pattern of crisis on two fronts. Having lost Lemberg and much of its pre-war army, Austria-Hungary was again defending against Russia while Potiorek\'s new offensive pushed into Serbia.',
    events: events('lemberg', 'ottoman', 'thirdSerbia', 'przemyslSiege2'),
    situation: 'Serbian forces are falling back under pressure in the west of the country, short of ammunition. Przemyśl remains under siege. Germany and Austria-Hungary are trying to hold the Russians in Poland and Galicia.',
  },
  '1914-11-20': {
    headline: 'The Fight on the Kolubara',
    description: 'Potiorek\'s November offensive drove the Serbian army back, and the campaign reached the Kolubara river. In the east the Monarchy, its pre-war army badly depleted, was fighting to stop Russia reaching Kraków and the Carpathian passes, with Przemyśl again besieged.',
    events: events('thirdSerbia', 'przemyslSiege2', 'kolubara'),
    situation: 'Heavy fighting continues on the Kolubara in worsening weather, with supply a growing problem for the Austro-Hungarian forces. Przemyśl remains cut off, and the Russians remain a serious threat in western Galicia.',
  },
  '1915-06-10': {
    headline: 'Italy Attacks as Russia Retreats',
    description: 'Serbia had defeated every invasion by the end of 1914, and the Carpathian winter fighting and the fall of Przemyśl brought the Monarchy close to disaster. The Gorlice-Tarnów breakthrough then reversed the eastern war, but Italy, bought by the Entente, declared war in May.',
    events: events('serbiaFails', 'przemyslFalls', 'gorlice', 'italyWar', 'przemyslBack'),
    situation: 'Austro-German forces are driving the Russians out of Galicia, and Przemyśl has been retaken. The Monarchy now also holds a new mountain front against Italy, and depends heavily on German command and resources in the east.',
  },
  '1915-06-20': {
    headline: 'Pushing Toward Lemberg',
    description: 'A disastrous winter in the Carpathians and the loss of Przemyśl gave way to success after the Gorlice-Tarnów breakthrough in May. Italy\'s entry into the war, despite Vienna\'s late offers of territory, opened a third front.',
    events: events('przemyslFalls', 'londonTreaty', 'gorlice', 'italyWar', 'przemyslBack'),
    situation: 'The Central Powers are closing on Lemberg in eastern Galicia as Russia falls back. The Italian front has been quiet in comparison so far, but Italy is preparing a major offensive on the Isonzo.',
  },
  '1915-07-01': {
    headline: 'Galicia Regained, Isonzo Ablaze',
    description: 'The Gorlice-Tarnów offensive won back most of Galicia, including Przemyśl and Lemberg, reversing the worst losses of the war\'s first year. But Italy had entered the war and now launched its first major attack across the Isonzo.',
    events: events('gorlice', 'italyWar', 'przemyslBack', 'lembergBack', 'isonzo1'),
    situation: 'Austro-Hungarian troops, heavily outnumbered, are holding strong positions on the Isonzo against Italian attacks. In the east the advance continues into Russian Poland, under increasingly German direction.',
  },
  '1915-07-05': {
    headline: 'Holding the Isonzo Line',
    description: 'After a year of disasters and recoveries, the Monarchy had regained most of Galicia with German help. Italy\'s declaration of war added a new front, and its first Isonzo offensive was now under way.',
    events: events('italyWar', 'przemyslBack', 'lembergBack', 'isonzo1'),
    situation: 'The First Battle of the Isonzo is continuing, with Italian gains small and costly. Russia is retreating in the east, while Serbia remains undefeated but exhausted and hit by disease.',
  },
  '1915-07-15': {
    headline: 'First Isonzo Battle Ends, Russia Retreats',
    description: 'Italy\'s first offensive on the Isonzo made little progress, and Austria-Hungary held the line in the mountains. In the east, the campaign launched at Gorlice-Tarnów had recovered most of Galicia and was pressing on into Russian Poland.',
    events: events('gorlice', 'italyWar', 'lembergBack', 'isonzo1'),
    situation: 'The Monarchy is fighting on three fronts, with Serbia quiet for now. Its army, rebuilt with new recruits after huge losses, relies heavily on German leadership in the east, and food and manpower are under growing pressure at home.',
  },
  '1915-08-01': {
    headline: 'Second Isonzo Battle Rages',
    description: 'Italy\'s renewed attack on the Isonzo brought far heavier fighting than the first, with severe losses on both sides. In the east the Central Powers kept driving Russia back through Poland after retaking Galicia.',
    events: events('italyWar', 'lembergBack', 'isonzo1', 'isonzo2'),
    situation: 'The Second Battle of the Isonzo is still being fought on the Karst plateau. Russia is falling back on Warsaw, and Austria-Hungary, though militarily recovered, is more dependent than ever on Germany.',
  },
  '1915-08-20': {
    headline: 'Warsaw Falls, Italy Held',
    description: 'Italy\'s two offensives on the Isonzo won little ground at great cost. In the east the great retreat of Russia continued: Warsaw fell in early August, and Russian Poland was passing into the hands of the Central Powers.',
    events: events('gorlice', 'lembergBack', 'isonzo1', 'isonzo2', 'warsaw'),
    situation: 'The Isonzo front is temporarily calmer after the second battle, and Russia is still retreating. Serbia remains unconquered. The Monarchy has survived its worst crises, but its losses are enormous and its reliance on Germany is deep.',
  },
};

for (const summary of Object.values(SUMMARIES)) {
  summary.sources = SOURCES;
  summary.uncertainty = UNCERTAINTY;
}

module.exports = { SUMMARIES };
