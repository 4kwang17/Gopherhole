/**
 * The fictional publication. Brackenhythe, the River Wend, Wendshire, the
 * Lantern and everyone named on the site are invented.
 */

export const SITE_NAME = 'The Brackenhythe Lantern';
export const SITE_TITLE = 'The Brackenhythe Lantern (synthetic demo site)';
export const SITE_TAGLINE = 'News from the town and the Wend estuary since 1911';
/** The fixed date printed in the masthead. Never read from a clock. */
export const EDITION_DATE = '2026-11-27';
/** Host used only inside inert data (JSON-LD, meta tags, configuration blobs). */
export const INERT_ORIGIN = 'https://www.lantern.example.invalid';

export type SectionId = 'news' | 'sport' | 'life';

export interface InBrief {
  readonly title: string;
  readonly text: string;
}

export interface Section {
  readonly id: SectionId;
  readonly path: string;
  readonly name: string;
  readonly intro: string;
  readonly inBrief: readonly InBrief[];
}

export const SECTIONS: readonly Section[] = [
  {
    id: 'news',
    path: '/news',
    name: 'News',
    intro: 'The council, transport, the harbour and everything else happening in Brackenhythe.',
    inBrief: [
      {
        title: 'Quay Street resurfacing',
        text: 'Work to resurface Quay Street will start on 4 January and take six weeks, the council says. The street will stay open to pedestrians throughout.',
      },
      {
        title: 'Defibrillator at the station',
        text: 'A public-access defibrillator has been installed outside Brackenhythe station, paid for by a collection among regular passengers on the Wend Valley line.',
      },
      {
        title: 'Saltings flood wall drop-in',
        text: 'Plans for the raised flood walls at the Saltings can be seen at a drop-in session in the Council House on 9 December, from 2pm to 7pm.',
      },
    ],
  },
  {
    id: 'sport',
    path: '/sport',
    name: 'Sport',
    intro: 'Rowing on the Wend, football at Saltings Lane and Wend Meadow, and the rest of the town’s sport.',
    inBrief: [
      {
        title: 'Juniors head for the winter races',
        text: 'Twelve junior rowers from Gullstone and Narrows will race at the winter head races upriver next month, the largest junior squad the two clubs have sent.',
      },
      {
        title: '500 Saturdays on Marram Parade',
        text: 'The free Saturday 5k run on Marram Parade held its 500th event last weekend, with 412 runners and walkers and a cake stall at the finish.',
      },
      {
        title: 'Coaches wanted',
        text: 'Wendside Boat Club is appealing for volunteers to help coach its learn-to-row courses in the spring. No experience of coaching is needed.',
      },
    ],
  },
  {
    id: 'life',
    path: '/life',
    name: 'Life',
    intro: 'Arts, festivals, community news and your letters.',
    inBrief: [
      {
        title: 'Choral Society at Christmas',
        text: 'Brackenhythe Choral Society gives its Christmas concert in the Market Hall on 12 December at 7.30pm, with carols for everyone in the second half.',
      },
      {
        title: 'Tide Mill open day',
        text: 'The restored Tide Mill at the foot of Mill Lane opens on 6 December, grinding flour on the morning tide. Entry is free.',
      },
      {
        title: 'Lantern Society meeting',
        text: 'The Brackenhythe Lantern Society holds its annual meeting in the Free Library community room on 15 January. New members are welcome.',
      },
    ],
  },
];

export function sectionById(id: SectionId): Section {
  const section = SECTIONS.find((s) => s.id === id);
  if (!section) throw new Error(`unknown section ${id}`);
  return section;
}

/** Topic links in the mega menu, the footer and the search page. Each is a canned search. */
export const TOPICS: readonly string[] = [
  'Council',
  'Transport',
  'Bridges',
  'Rowing',
  'Football',
  'Library',
  'Festivals',
  'Music',
  'Schools',
  'Business',
  'Letters',
];

/** Root-relative URL of a canned topic search. */
export function topicHref(topic: string): string {
  return `/search?q=${encodeURIComponent(topic.toLowerCase())}`;
}

export interface Author {
  readonly name: string;
  readonly role: string;
  readonly bio: string;
}

export const AUTHORS: Readonly<Record<string, Author>> = {
  vesey: {
    name: 'Rhiannon Vesey',
    role: 'Transport reporter',
    bio: 'Rhiannon Vesey covers roads, rail, buses and the river for the Lantern.',
  },
  dewhurst: {
    name: 'Marcus Dewhurst-Penn',
    role: 'Local democracy reporter',
    bio: 'Marcus Dewhurst-Penn reports on Brackenhythe Town Council and its committees.',
  },
  ferrand: {
    name: 'Tobias Ferrand',
    role: 'Sports editor',
    bio: 'Tobias Ferrand has covered rowing and football in the town for eleven years.',
  },
  pemberton: {
    name: 'Ada Pemberton-Lowe',
    role: 'Arts and community reporter',
    bio: 'Ada Pemberton-Lowe writes about the arts, festivals and community life in Brackenhythe.',
  },
  grane: {
    name: 'Ottilie Grane',
    role: 'Editor',
    bio: 'Ottilie Grane has edited the Lantern since 2019.',
  },
  archive: {
    name: 'Lantern staff reporter',
    role: 'From the Lantern archive',
    bio: 'Reports from the archive are reproduced as first published.',
  },
};
