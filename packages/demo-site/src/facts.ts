/**
 * Ground truth for the benchmark. Every answer is in the visible text of its
 * page, and every route is checked by the tests: each link exists with that
 * text, each search form produces that URL, and for routes without a typed
 * search the length equals the shortest link distance through the pages in
 * `reads`.
 */
import type { DemoFact } from './types';

const HOME = '/';
const GUIDE = '/guide';
const BRIDGE = '/news/swing-bridge-reopens';
const BUDGET = '/news/council-budget-vote';
const REGATTA = '/sport/lantern-cup-regatta';
const ROVERS = '/sport/rovers-cup-replay';
const LIBRARY = '/life/library-centenary';
const LANTERNS = '/life/lantern-night';
const LETTERS = '/life/letters-to-the-editor';
const ARCHIVE = '/archive/1974-pier-storm';

export const demoFacts: readonly DemoFact[] = [
  {
    id: 'bridge-repair-firm',
    question: 'Which engineering firm carried out the repair of the Wend Swing Bridge?',
    answer: 'Pellow Marsh Engineering',
    acceptable: ['Pellow Marsh Engineering', 'Pellow Marsh', 'Pellow Marsh Engineering Ltd'],
    path: BRIDGE,
    reads: [BRIDGE],
    route: [{ kind: 'link', from: HOME, text: 'Wend Swing Bridge reopens', to: BRIDGE }],
    search: 'none',
  },
  {
    id: 'bridge-first-opened',
    question: 'According to the Brackenhythe Town Guide, in what year did the Wend Swing Bridge first open?',
    answer: '1894',
    acceptable: ['1894'],
    path: GUIDE,
    heading: 'Transport › Bridges',
    reads: [GUIDE],
    route: [{ kind: 'link', from: HOME, text: 'Town Guide', to: GUIDE }],
    search: 'none',
  },
  {
    id: 'regatta-winner-founded',
    question: 'In what year was the club that won the men’s eights at the 2026 Lantern Cup regatta founded?',
    answer: '1872',
    acceptable: ['1872'],
    path: GUIDE,
    heading: 'Clubs and societies › Rowing',
    reads: [REGATTA, GUIDE],
    route: [
      { kind: 'link', from: HOME, text: 'Gullstone take Lantern Cup eights', to: REGATTA },
      { kind: 'link', from: REGATTA, text: 'the Town Guide’s rowing section', to: '/guide#rowing' },
    ],
    search: 'none',
  },
  {
    id: 'rovers-winning-goal',
    question: 'Who scored Brackenhythe Rovers’ winning goal in their Wendshire Senior Cup quarter-final replay?',
    answer: 'Tobiah Wrenfield',
    acceptable: ['Tobiah Wrenfield', 'Wrenfield'],
    path: ROVERS,
    reads: [ROVERS],
    route: [
      { kind: 'link', from: HOME, text: 'Sport', to: '/sport' },
      { kind: 'link', from: '/sport', text: 'Wrenfield’s late winner', to: ROVERS },
    ],
    search: 'none',
  },
  {
    id: 'replay-ground-capacity',
    question: 'What is the capacity of the ground where Brackenhythe Rovers played their Wendshire Senior Cup quarter-final replay?',
    answer: '1,850',
    acceptable: ['1,850', '1850'],
    path: GUIDE,
    heading: 'Clubs and societies › Football',
    reads: [ROVERS, GUIDE],
    route: [
      { kind: 'link', from: HOME, text: 'Sport', to: '/sport' },
      { kind: 'link', from: '/sport', text: 'Wrenfield’s late winner', to: ROVERS },
      { kind: 'link', from: ROVERS, text: 'Wend Meadow', to: '/guide#football' },
    ],
    search: 'none',
  },
  {
    id: 'letters-bridge-writer',
    question: 'Who wrote the letter headed “A bridge too slow” on the Lantern’s letters page?',
    answer: 'Hester Quaile',
    acceptable: ['Hester Quaile'],
    path: LETTERS,
    reads: [LETTERS],
    route: [
      { kind: 'link', from: HOME, text: 'Life', to: '/life' },
      { kind: 'link', from: '/life', text: 'Letters: a bridge too slow', to: LETTERS },
    ],
    search: 'none',
  },
  {
    id: 'library-benefactor-street',
    question: 'Which Brackenhythe street is named after the founding benefactor of the town’s Free Library?',
    answer: 'Oakhurst Row',
    acceptable: ['Oakhurst Row'],
    path: GUIDE,
    heading: 'History › Street names',
    reads: [LIBRARY, GUIDE],
    route: [
      { kind: 'link', from: HOME, text: 'A century of stories', to: LIBRARY },
      { kind: 'link', from: LIBRARY, text: 'the Town Guide', to: '/guide#free-library' },
    ],
    search: 'none',
  },
  {
    id: 'lighthouse-range',
    question: 'According to the Town Guide, how far can the light of the Narrows Lighthouse be seen in clear weather?',
    answer: '18 nautical miles',
    acceptable: ['18 nautical miles', '18 nm', '18 nmi', 'eighteen nautical miles'],
    path: GUIDE,
    heading: 'Landmarks › Narrows Lighthouse',
    reads: [GUIDE],
    route: [{ kind: 'link', from: HOME, text: 'Town Guide', to: GUIDE }],
    search: 'none',
  },
  {
    id: 'wettest-month',
    question: 'According to the climate table in the Town Guide, which month has the highest average rainfall in Brackenhythe?',
    answer: 'November',
    acceptable: ['November', 'Nov'],
    path: GUIDE,
    heading: 'Geography › Climate',
    reads: [GUIDE],
    route: [{ kind: 'link', from: HOME, text: 'Town Guide', to: GUIDE }],
    search: 'none',
  },
  {
    id: 'budget-proposer-ward',
    question: 'Which ward does the councillor who proposed Brackenhythe’s 2027–28 budget represent?',
    answer: 'Quayside',
    acceptable: ['Quayside', 'Quayside ward'],
    path: GUIDE,
    heading: 'Civic life › Wards and councillors',
    reads: [BUDGET, GUIDE],
    route: [
      { kind: 'link', from: HOME, text: 'Council approves £61.7m budget', to: BUDGET },
      { kind: 'link', from: BUDGET, text: 'the Town Guide', to: '/guide#council' },
    ],
    search: 'none',
  },
  {
    id: 'lantern-night-lanterns',
    question: 'How many lanterns were carried in the 2026 Lantern Night procession?',
    answer: '1,400',
    acceptable: ['1,400', '1400', 'fourteen hundred'],
    path: LANTERNS,
    reads: [LANTERNS],
    route: [{ kind: 'link', from: HOME, text: '1,400 lanterns light the way', to: LANTERNS }],
    search: 'none',
  },
  {
    id: 'harbourmaster-name',
    question: 'What is the name of Brackenhythe’s harbourmaster?',
    answer: 'Jonah Treloar',
    acceptable: ['Jonah Treloar', 'Captain Jonah Treloar', 'Treloar'],
    path: LETTERS,
    reads: [LETTERS],
    route: [
      { kind: 'search', from: HOME, query: 'harbourmaster', to: '/search?sort=relevance&q=harbourmaster' },
      {
        kind: 'link',
        from: '/search?sort=relevance&q=harbourmaster',
        text: 'Letters: a bridge too slow',
        to: LETTERS,
      },
    ],
    search: 'easiest',
  },
  {
    id: 'pier-storm-coxswain',
    question: 'Who was the coxswain of the Brackenhythe lifeboat on the night the town’s pier was destroyed?',
    answer: 'Ezra Penhallow',
    acceptable: ['Ezra Penhallow', 'Penhallow'],
    path: ARCHIVE,
    reads: [ARCHIVE],
    route: [
      { kind: 'search', from: HOME, query: 'pier', to: '/search?sort=relevance&q=pier' },
      { kind: 'link', from: '/search?sort=relevance&q=pier', text: 'the night the pier fell', to: ARCHIVE },
    ],
    search: 'only',
  },
  {
    id: 'pier-storm-coaster',
    question: 'What was the name of the coaster whose crew the Brackenhythe lifeboat rescued in December 1974?',
    answer: 'Merrow Belle',
    acceptable: ['Merrow Belle', 'the Merrow Belle'],
    path: ARCHIVE,
    reads: [ARCHIVE],
    route: [
      { kind: 'search', from: HOME, query: 'lifeboat', to: '/search?sort=relevance&q=lifeboat' },
      { kind: 'link', from: '/search?sort=relevance&q=lifeboat', text: 'the night the pier fell', to: ARCHIVE },
    ],
    search: 'only',
  },
];
