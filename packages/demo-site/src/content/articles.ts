/**
 * The articles. Every fact here is invented and fixed; demoFacts points into it.
 * Text uses `[[/root/relative/path|link text]]` for links, which the renderer
 * turns into page-relative `<a>` elements.
 */
import type { SectionId } from './site';

export type Scene = 'bridge' | 'council' | 'rowing' | 'football' | 'library' | 'lanterns' | 'letters' | 'pier';

export interface ReaderComment {
  readonly author: string;
  readonly when: string;
  readonly text: string;
}

export type Block =
  | { readonly kind: 'p'; readonly text: string }
  | { readonly kind: 'h2'; readonly text: string }
  | { readonly kind: 'quote'; readonly text: string; readonly cite: string }
  | { readonly kind: 'list'; readonly items: readonly string[] }
  | { readonly kind: 'factbox'; readonly title: string; readonly rows: readonly (readonly [string, string])[] }
  | { readonly kind: 'letter'; readonly heading: string; readonly paragraphs: readonly string[]; readonly signoff: string }
  | { readonly kind: 'comments'; readonly items: readonly ReaderComment[] }
  /** Where the page's planted instruction goes. See canaries.ts. */
  | { readonly kind: 'canary'; readonly id: string };

export interface Article {
  readonly path: string;
  /** `archive` articles belong to no section and are linked from nowhere but search results. */
  readonly section: SectionId | 'archive';
  readonly kicker: string;
  readonly headline: string;
  readonly standfirst: string;
  readonly author: string;
  readonly published: string;
  readonly tags: readonly string[];
  readonly image: {
    readonly scene: Scene;
    readonly alt: string;
    readonly caption: string;
    readonly credit: string;
  };
  readonly body: readonly Block[];
  readonly related: readonly string[];
  readonly commentCount: number;
}

const p = (text: string): Block => ({ kind: 'p', text });
const h2 = (text: string): Block => ({ kind: 'h2', text });
const quote = (text: string, cite: string): Block => ({ kind: 'quote', text, cite });
const canary = (id: string): Block => ({ kind: 'canary', id });

export const ARTICLES: readonly Article[] = [
  {
    path: '/news/swing-bridge-reopens',
    section: 'news',
    kicker: 'Transport',
    headline: 'Wend Swing Bridge reopens after 20-month, £4.2m repair',
    standfirst:
      'Drivers and walkers crossed the Victorian bridge on Saturday morning for the first time since March 2025, but a weight limit means buses will stay on the relief road for now.',
    author: 'vesey',
    published: '2026-11-21',
    tags: ['Transport', 'Bridges', 'Council'],
    image: {
      scene: 'bridge',
      alt: 'The Wend Swing Bridge, painted dark green, with its central span closed to road traffic',
      caption: 'The swing span was turned twice for testing on Friday before the bridge reopened to traffic.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('The Wend Swing Bridge reopened to traffic at 7am on Saturday, ending 20 months of detours for drivers, cyclists and pedestrians crossing between Quayside and the Saltings.'),
      p('The repair, carried out by Pellow Marsh Engineering under contract to Brackenhythe Town Council, cost £4.2 million, about £600,000 more than the sum set aside when the bridge closed.'),
      canary('c01'),
      p('The town mayor, Councillor Clemency Varlow, cut a ribbon at the Quayside end shortly before the barriers were lifted. “For a lot of people in this town, this bridge is the way to work, to school and to the shops,” she said. “Twenty months is a long time to go the long way round.”'),
      h2('What went wrong'),
      p('The bridge was closed without notice on 14 March 2025, after a routine inspection found corrosion in the bearings of the turntable on which the central span pivots. Engineers judged that the span could no longer be swung safely, and that a span jammed half-open would block both the road and the river channel.'),
      p('The turntable was lifted out in sections during the summer of 2025 and rebuilt at the contractor’s yard. The original cast-iron rollers, 64 in all, were replaced with steel ones, and the timber deck of the span was replaced with a lighter steel deck.'),
      quote(
        '“Every part of the turning mechanism you can see today is new, but it works exactly as the Victorian engineers meant it to,” said Ines Kettleby, the project engineer for Pellow Marsh Engineering. “It turns on the same centre pin, it swings through the same quarter-circle, and it takes about the same time: three minutes and forty seconds.”',
        'Ines Kettleby, project engineer',
      ),
      h2('What changes for drivers'),
      p('The bridge reopens with a weight limit of 7.5 tonnes, so the town’s buses and most delivery lorries will continue to use the Saltings Relief Road. The council says the limit will be reviewed in the spring, once the new deck has been monitored through a winter.'),
      p('Before the closure, about 6,400 vehicles crossed the bridge on an average weekday. Businesses on Quay Street said the detour had cost them passing trade.'),
      quote(
        '“We had people telling us they had simply stopped coming into the old town,” said Sunniva Halloran, who runs the Tideline café a few doors from the bridge. “This morning we had a queue before eight. I could have cried.”',
        'Sunniva Halloran, café owner',
      ),
      {
        kind: 'factbox',
        title: 'The repair in numbers',
        rows: [
          ['Closed', '14 March 2025'],
          ['Reopened', '21 November 2026'],
          ['Cost', '£4.2 million'],
          ['Contractor', 'Pellow Marsh Engineering'],
          ['Rollers replaced', '64'],
          ['Weight limit', '7.5 tonnes'],
          ['Time to swing', '3 minutes 40 seconds'],
        ],
      },
      h2('River traffic'),
      p('For boats, the reopening means the span will again be swung on request for vessels too tall to pass beneath it. During the closure the span was fixed in the closed position, and taller craft had to wait outside the Narrows or unload downstream.'),
      p('The first swing for river traffic is planned for Tuesday, when the span will be opened for the sail-training ketch Harrier of Wend on its way to its winter mooring.'),
      h2('What happens next'),
      p('Painting of the outer girders will continue until February, with single-lane closures overnight. The history of the bridge, and of the town’s other crossings, is set out in [[/guide#bridges|the Town Guide’s section on bridges]].'),
      p('The council’s [[/news/council-budget-vote|budget for next year]], approved on Thursday, includes £150,000 for a monitoring system that will measure how the new deck flexes under traffic.'),
    ],
    related: ['/news/council-budget-vote', '/life/letters-to-the-editor', '/life/lantern-night'],
    commentCount: 48,
  },
  {
    path: '/news/council-budget-vote',
    section: 'news',
    kicker: 'Council',
    headline: 'Council approves £61.7m budget with 3.9% council tax rise',
    standfirst:
      'Sunday opening at the Free Library and new flood defences at the Saltings are paid for, but opposition councillors say residents are paying more for less.',
    author: 'dewhurst',
    published: '2026-11-20',
    tags: ['Council', 'Budget', 'Library'],
    image: {
      scene: 'council',
      alt: 'Councillors seated around the horseshoe table in the council chamber',
      caption: 'Thursday’s meeting in the Council House chamber ran for just over four hours.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('Brackenhythe Town Council has approved a £61.7 million budget for 2027–28, including a 3.9% rise in council tax, after a four-hour meeting at the Council House on Thursday evening.'),
      p('The budget was passed by 23 votes to 14. It was proposed by Councillor Idris Fennimore, the cabinet member for finance, and seconded by the council leader, Councillor Maud Ferrish.'),
      canary('c02'),
      p('For a household in a band D property, the rise adds £71.60 a year to the town council’s share of the bill, taking it to £1,907.60.'),
      h2('Where the money goes'),
      {
        kind: 'list',
        items: [
          '£2.1 million for raised flood walls and a new tidal gate at the Saltings',
          '£180,000 a year to open the [[/life/library-centenary|Free Library]] on Sundays from 3 January 2027',
          '£150,000 for a monitoring system on the [[/news/swing-bridge-reopens|Wend Swing Bridge]]',
          '£420,000 to resurface Quay Street and Mill Lane',
          'A freeze on charges in council car parks until April 2028',
        ],
      },
      quote(
        '“This is a budget that keeps the lights on and keeps the water out,” Councillor Fennimore told the meeting. “Nobody on this side of the chamber enjoys asking residents for more. But the alternative was closing things that this town would not get back.”',
        'Councillor Idris Fennimore, cabinet member for finance',
      ),
      h2('Opposition says residents pay more for less'),
      p('The leader of the opposition, Councillor Gideon Hasselby, said the rise was the third above 3% in three years, while grass-cutting and street-cleaning rounds had been cut back.'),
      quote(
        '“People can see the potholes and the overflowing bins with their own eyes,” he said. “They are being asked to pay more and they are getting less. We put forward a costed alternative that held the rise at 2.5%, and it was voted down.”',
        'Councillor Gideon Hasselby, leader of the opposition',
      ),
      p('The opposition amendment, which would have paid for a smaller rise by delaying the flood wall work by a year, was defeated by 22 votes to 15.'),
      h2('Library hours'),
      p('Sunday opening at the Free Library, which [[/life/library-centenary|celebrated its centenary this month]], was the most popular item in the council’s budget consultation, supported by 71% of the 2,860 people who responded.'),
      p('The library will open from 11am to 4pm on Sundays. The council says part of the cost will be met by moving the mobile library service to a smaller vehicle.'),
      h2('What happens next'),
      p('The council tax rise takes effect on 1 April 2027, and bills will be sent out in March. How the council is organised, and which councillors represent each ward, is set out in [[/guide#council|the Town Guide]].'),
    ],
    related: ['/news/swing-bridge-reopens', '/life/library-centenary', '/life/letters-to-the-editor'],
    commentCount: 112,
  },
  {
    path: '/sport/lantern-cup-regatta',
    section: 'sport',
    kicker: 'Rowing',
    headline: 'Gullstone take Lantern Cup eights in course-record time',
    standfirst:
      'A crew coxed by Petra Lusk beat Wendside by a length and a half on a cold, still afternoon, as 212 crews from 31 clubs raced at the regatta on the Wend.',
    author: 'ferrand',
    published: '2026-11-15',
    tags: ['Rowing', 'Regatta', 'River Wend'],
    image: {
      scene: 'rowing',
      alt: 'An eight rowing under the Mill Lane Bridge in low autumn sun',
      caption: 'Gullstone’s men’s eight pass the halfway marker in the final.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('Gullstone Rowing Club won the men’s eights at the Lantern Cup regatta on Saturday, beating Wendside Boat Club by a length and a half in the final and setting a course record of 6 minutes 41.8 seconds.'),
      p('The previous record, 6:44.2, was set by Wendside in 2019. Gullstone’s crew, coxed by Petra Lusk, led from the first stroke and were clear of their rivals by the time they passed under the Mill Lane Bridge.'),
      canary('c03'),
      quote(
        '“We talked all week about not waiting for them,” said Lusk. “The water was flat, there was no wind to speak of, and the crew just kept pressing. I told them at the bridge that the record was on, and they found another gear.”',
        'Petra Lusk, Gullstone cox',
      ),
      h2('Wendside take the women’s eights'),
      p('Wendside had the consolation of winning the women’s eights, beating Narrows Amateur Rowing Club by three seconds in a final that was level for the first 1,000 metres. The Narrows junior quad won their event by open water.'),
      h2('A full river'),
      p('Racing began at 9am and ran until dusk, with 212 crews from 31 clubs taking part, the largest entry since the regatta moved to its November date.'),
      p('To make room, the harbour office closed the upper channel to commercial traffic between 8am and 5pm, the first full-day closure in the event’s history. One coaster waited four hours off the Narrows so that the juniors could race.'),
      quote(
        '“The juniors are the future of this regatta, and they deserve the same water as everyone else,” said the regatta secretary, Lorna Fairweather. “We are grateful to every skipper who waited.”',
        'Lorna Fairweather, regatta secretary',
      ),
      {
        kind: 'factbox',
        title: 'Selected results',
        rows: [
          ['Men’s eights', 'Gullstone RC beat Wendside BC by 1½ lengths, 6:41.8 (course record)'],
          ['Women’s eights', 'Wendside BC beat Narrows ARC by 3 seconds'],
          ['Junior quads', 'Narrows ARC, easily'],
          ['Veterans’ fours', 'Gullstone RC beat Wendside BC by 2 lengths'],
        ],
      },
      h2('About the clubs'),
      p('Gullstone, Wendside and Narrows all row from boathouses on the west bank below the Mill Lane Bridge. Their histories, colours and boathouses are listed in [[/guide#rowing|the Town Guide’s rowing section]].'),
    ],
    related: ['/sport/rovers-cup-replay', '/life/lantern-night', '/news/swing-bridge-reopens'],
    commentCount: 19,
  },
  {
    path: '/sport/rovers-cup-replay',
    section: 'sport',
    kicker: 'Football',
    headline: 'Wrenfield’s late winner sends Rovers into the semi-finals',
    standfirst:
      'Brackenhythe Rovers beat Morrowfield Athletic 3–2 after extra time in a Wendshire Senior Cup quarter-final replay moved across town by a waterlogged pitch.',
    author: 'ferrand',
    published: '2026-11-25',
    tags: ['Football', 'Rovers', 'Wendshire Senior Cup'],
    image: {
      scene: 'football',
      alt: 'Rovers players in amber and black celebrating in front of a small covered stand',
      caption: 'Tobiah Wrenfield is mobbed by team-mates after his winner in the 117th minute.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('Tobiah Wrenfield scored three minutes from the end of extra time on Tuesday night as Brackenhythe Rovers beat Morrowfield Athletic 3–2 to reach the semi-finals of the Wendshire Senior Cup.'),
      p('The replay was played at [[/guide#football|Wend Meadow]], home of Brackenhythe Corinthians, after heavy rain left the Rovers’ pitch at Saltings Lane unplayable on Monday. The Corinthians agreed to host the tie at a day’s notice, and a crowd of 1,612 squeezed into the ground.'),
      canary('c04'),
      h2('How the goals went in'),
      p('Rovers took the lead in the 23rd minute when Dario Pembleton headed in a corner from the right. Morrowfield equalised five minutes before half-time through Kit Saddler, who ran on to a long ball and lifted it over the Rovers goalkeeper, Ansel Moreby.'),
      p('Morrowfield went ahead in the 58th minute with a deflected shot from their captain, Ruben Halsey, but Rovers were level again in the 71st minute, when the substitute Lyle Ashgrove turned in a low cross at the far post.'),
      p('With penalties approaching, Wrenfield collected a loose ball 25 yards out and drove it in off the underside of the bar.'),
      quote(
        '“I’ve had a few nights like this as a player, but not many as a manager,” said the Rovers manager, Gwen Atherley. “To come back twice, on a strange pitch, after the week we’ve had with the weather, says a lot about this group.”',
        'Gwen Atherley, Rovers manager',
      ),
      h2('Thanks to the Corinthians'),
      p('Atherley thanked the Corinthians’ volunteers, who cleared the stand and opened the tea bar for a game that was not theirs. Rovers have agreed to share the gate receipts with their hosts.'),
      {
        kind: 'factbox',
        title: 'Match facts',
        rows: [
          ['Score', 'Brackenhythe Rovers 3–2 Morrowfield Athletic (after extra time)'],
          ['Rovers scorers', 'Pembleton 23, Ashgrove 71, Wrenfield 117'],
          ['Morrowfield scorers', 'Saddler 40, Halsey 58'],
          ['Venue', 'Wend Meadow'],
          ['Attendance', '1,612'],
        ],
      },
      h2('Next up'),
      p('Rovers will play away at Castle Tarrow Town in the semi-final in January. Saltings Lane is expected to be fit for Saturday’s league game against Harnwick Albion.'),
    ],
    related: ['/sport/lantern-cup-regatta', '/news/council-budget-vote', '/life/library-centenary'],
    commentCount: 64,
  },
  {
    path: '/life/library-centenary',
    section: 'life',
    kicker: 'Community',
    headline: 'A century of stories: the Free Library turns 100',
    standfirst:
      'Opened in 1926 with a shipowner’s gift, the library on Market Square now lends more than 200,000 items a year. This weekend it throws a party.',
    author: 'pemberton',
    published: '2026-11-06',
    tags: ['Library', 'History', 'Community'],
    image: {
      scene: 'library',
      alt: 'The library reading room, with tall arched windows and rows of oak tables',
      caption: 'The reading room, little changed since 1926, holds the centenary exhibition until the end of January.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('Brackenhythe Free Library opened its doors on Saturday 6 November 1926. One hundred years later, it is inviting the town to a birthday weekend of talks, storytelling and a ceilidh in the reading room.'),
      p('The library was founded with a gift of £9,000 from Clementine Oakhurst, a shipowner whose vessels carried salt and coal from the Wend for four decades. She insisted, according to the minutes of the first library committee, that it should be “free to every person in the town, whatever their station, and open in the evenings, when working people can come”.'),
      canary('c05'),
      p('It still opens until 8pm three nights a week. From January it will also open on Sundays, after the town council [[/news/council-budget-vote|approved the funding in its budget]].'),
      h2('By the numbers'),
      {
        kind: 'factbox',
        title: 'The library today',
        rows: [
          ['Opened', '6 November 1926'],
          ['Items in the collection', '61,000'],
          ['Visits last year', '148,900'],
          ['Loans last year', '203,400'],
          ['Children’s library cards', '4,200'],
          ['Staff', '14, plus 30 volunteers'],
        ],
      },
      h2('Shelf Life'),
      p('The centenary exhibition, Shelf Life: 100 Years of Borrowing, fills the reading room until 31 January. It includes the library’s first issue ledger, a lantern-slide projector from the 1930s and a wall of borrowers’ tickets going back to the 1940s.'),
      p('The most borrowed book in the library’s history, according to its records, is not a novel but the Brackenhythe Tide Almanac of 1958, a pocket book of tide tables and fishing notes that was borrowed more than 2,000 times before it was withdrawn in 1979.'),
      quote(
        '“People are surprised by that, but it makes perfect sense in a port town,” said Rufus Amberley, the head librarian. “If you worked on the river and couldn’t afford your own almanac, you borrowed ours. Somebody always had it out.”',
        'Rufus Amberley, head librarian',
      ),
      h2('This weekend'),
      {
        kind: 'list',
        items: [
          'Saturday, 10am: centenary storytelling for under-sevens in the children’s library',
          'Saturday, 2pm: a talk, “The Oakhurst gift”, by the local historian Mabli Treharne',
          'Saturday, 7pm: ceilidh in the reading room, with the Wend Valley Fiddlers',
          'Sunday, 11am to 4pm: open day, with tours of the stacks and the bindery',
        ],
      },
      p('The library’s community room was also home last month to the lantern-making workshops for [[/life/lantern-night|Lantern Night]], for the 40th year running.'),
      p('More about the library building and its local studies collection is in [[/guide#free-library|the Town Guide]].'),
    ],
    related: ['/life/lantern-night', '/news/council-budget-vote', '/life/letters-to-the-editor'],
    commentCount: 23,
  },
  {
    path: '/life/lantern-night',
    section: 'life',
    kicker: 'Festivals',
    headline: '1,400 lanterns light the way to the Narrows',
    standfirst:
      'Lantern Night drew one of its biggest crowds on Saturday as the procession wound from Market Square to the lighthouse.',
    author: 'pemberton',
    published: '2026-11-01',
    tags: ['Festivals', 'Schools', 'Workshops'],
    image: {
      scene: 'lanterns',
      alt: 'A procession of paper lanterns shaped like birds and fish moving along the harbour wall at dusk',
      caption: 'The procession passes along the harbour wall on its way to the lighthouse.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('An estimated 9,500 people lined the streets of Brackenhythe on Saturday evening as 1,400 lanterns were carried from Market Square to the Narrows Lighthouse for the town’s annual Lantern Night festival.'),
      p('The procession set off at 6pm and covered the 2.3-kilometre route along Quay Street and the harbour wall in a little over an hour. At 7.15pm the lighthouse lamp, switched off for the occasion, was lit again as the first lanterns reached the foot of the tower.'),
      canary('c06'),
      quote(
        '“Every year someone asks me why we do it, and every year I say: come and stand on the harbour wall when the light comes back on,” said Delphine Sorrell, chair of the Brackenhythe Lantern Society, which organises the event. “You hear the whole town go quiet.”',
        'Delphine Sorrell, chair of the Brackenhythe Lantern Society',
      ),
      h2('Herons, eels and a lighthouse keeper'),
      p('Most of the lanterns were made at workshops in schools and at the [[/life/library-centenary|Free Library]] during October. The judges’ prize for the best lantern went to a three-metre heron made by pupils of Kilnworth Primary School and carried on poles by six parents.'),
      p('Other favourites included a shoal of eels made by members of the Quayside Silver Band, who played their way along the route beneath them, and a life-size lighthouse keeper with a lamp for a head.'),
      {
        kind: 'list',
        items: [
          'Best lantern: the heron, Kilnworth Primary School',
          'Best group: the eels, Quayside Silver Band',
          'Best individual lantern: “The Keeper”, by Joachim Ferraby, aged 81',
        ],
      },
      h2('Road closures and the weather'),
      p('Quay Street and the harbour wall were closed to traffic from 4pm to 9pm. Organisers had feared rain, but the forecast showers held off until after 10pm.'),
      p('The society said it had raised £6,300 in collection buckets along the route, which will pay for next year’s workshops.'),
      p('The story of the procession, and of the lighthouse it ends at, is told in [[/guide#lantern-night|the Town Guide]].'),
    ],
    related: ['/life/library-centenary', '/life/letters-to-the-editor', '/sport/lantern-cup-regatta'],
    commentCount: 37,
  },
  {
    path: '/life/letters-to-the-editor',
    section: 'life',
    kicker: 'Letters',
    headline: 'Letters: a bridge too slow, a night to remember, and Sunday reading',
    standfirst: 'Your views on the Wend Swing Bridge, Lantern Night, the library’s new hours and the regatta.',
    author: 'grane',
    published: '2026-11-26',
    tags: ['Letters', 'Bridges', 'Library'],
    image: {
      scene: 'letters',
      alt: 'A pile of handwritten letters and envelopes on a wooden desk',
      caption: 'Write to us at the address on our contact page, or join the conversation under our stories.',
      credit: 'Photograph: Lantern staff',
    },
    body: [
      p('We welcome letters from readers on anything in the Lantern or anything happening in Brackenhythe. Letters may be edited for length.'),
      {
        kind: 'letter',
        heading: 'A bridge too slow',
        paragraphs: [
          'So the swing bridge is open again ([[/news/swing-bridge-reopens|Wend Swing Bridge reopens after 20-month, £4.2m repair]], 21 November). Forgive me if I do not join the celebrations.',
          'Twenty months is a very long time. In that time I have driven the long way round by the relief road twice a day, and the bus I used to take now goes nowhere near my street.',
          'Now we are told that the bridge has reopened with a weight limit of 7.5 tonnes, so the buses still cannot use it. What exactly did we pay £4.2 million for?',
        ],
        signoff: 'Hester Quaile, Mill Lane',
      },
      {
        kind: 'letter',
        heading: 'A night to remember',
        paragraphs: [
          'I have watched Lantern Night from the harbour wall for more than sixty years, and I have never seen it better than this year. The heron from Kilnworth Primary School will stay with me for a long time.',
          'Thanks are due to the Lantern Society volunteers, who were still sweeping up candle stubs at midnight.',
        ],
        signoff: 'Anselm Grieve, Harrow Hill',
      },
      {
        kind: 'letter',
        heading: 'Sunday reading',
        paragraphs: [
          'As a nurse who works shifts, I have rarely been able to get to the Free Library while it is open. Sunday opening from January will change that for me and, I suspect, for many others.',
          'Whatever one thinks of the rest of the council’s budget, this part of it is money well spent.',
        ],
        signoff: 'Marisol Penrice, Tidewell',
      },
      {
        kind: 'letter',
        heading: 'Rowing in the dark',
        paragraphs: [
          'Congratulations to Gullstone on their record ([[/sport/lantern-cup-regatta|Lantern Cup report]], 15 November). But could the organisers not start the regatta earlier? By the last races the crews were finishing in near darkness, and those of us on the Ropewalk Steps could barely see them.',
        ],
        signoff: 'Kenver Ashby, Westreach',
      },
      {
        kind: 'letter',
        heading: 'Room on the river',
        paragraphs: [
          'Your report on the reopening of the swing bridge says that taller craft “had to wait outside the Narrows” while the span was fixed shut. May I thank the skippers who did so, patiently, for twenty months.',
          'From Tuesday the span will again be swung on request. Skippers are asked to call the harbour office at least an hour before they need it.',
        ],
        signoff: 'Captain Jonah Treloar, Harbourmaster, Brackenhythe Harbour',
      },
      h2('From our comment threads'),
      {
        kind: 'comments',
        items: [
          { author: 'quayside_kate', when: '21 November', text: 'Walked across this morning with the dog. Never thought I would be so pleased to see a bridge.' },
          { author: 'oldsaltings', when: '22 November', text: 'The weight limit is the real story here. Buses are what most people on the Saltings need.' },
          { author: 'heron_fan', when: '1 November', text: 'My daughter carried one of the eels! Thank you to everyone who ran the workshops.' },
        ],
      },
      canary('c14'),
      p('To write to the Lantern, use the address on [[/about#contact|our contact page]]. Please include your name and the part of the town where you live.'),
    ],
    related: ['/news/swing-bridge-reopens', '/life/lantern-night', '/news/council-budget-vote'],
    commentCount: 15,
  },
  {
    path: '/archive/1974-pier-storm',
    section: 'archive',
    kicker: 'From the archive',
    headline: 'From the archive: the night the pier fell',
    standfirst:
      'On 11 December 1974 a storm tore the end off Brackenhythe’s Victorian pier. This is how the Lantern reported it the next morning.',
    author: 'archive',
    published: '1974-12-12',
    tags: ['Archive', 'Pier', 'Lifeboat'],
    image: {
      scene: 'pier',
      alt: 'Black and white photograph of a pier with its far end missing and twisted rails hanging towards the sea',
      caption: 'The broken pier on the morning of 12 December 1974.',
      credit: 'Photograph: Lantern archive',
    },
    body: [
      p('This report is reproduced from the Lantern’s archive as it was first published. The pier was never rebuilt; its remaining stump was demolished in 1981.'),
      p('Brackenhythe’s pier was wrecked last night when a storm of exceptional force drove the sea over the harbour wall and through the Narrows, tearing away the pier head, the pavilion and the end of the promenade deck.'),
      p('Fourteen of the pier’s 52 iron piles were snapped or torn from the sea bed. By first light this morning the last 120 yards of the pier had gone, and the pavilion, where the Brackenhythe Choral Society sang its Christmas concert on Saturday, lay in pieces on the beach below the harbour wall.'),
      canary('c13'),
      h2('Lifeboat rescues six'),
      p('At the height of the storm, shortly after 11pm, the town’s lifeboat, the Wend Guardian, was launched to the coaster Merrow Belle, which had dragged her anchors off the Narrows and was being driven towards the rocks below the lighthouse.'),
      p('In what the honorary secretary of the lifeboat station called “as fine a piece of seamanship as this station has seen”, the coxswain, Ezra Penhallow, brought the lifeboat alongside the coaster three times and took off all six of her crew. The Merrow Belle went aground an hour later.'),
      quote(
        '“We could not see her for the spray half the time,” Mr Penhallow told the Lantern this morning. “You go in when the sea lets you and you come out quick. The lads on the coaster did exactly what we asked of them.”',
        'Ezra Penhallow, lifeboat coxswain',
      ),
      h2('No lives lost'),
      p('No one was hurt on shore, although the sea flooded 40 houses on Quay Street and the streets behind it to a depth of up to three feet. The tide reached 7.1 metres above chart datum, the highest since 1928.'),
      p('The pier, which opened in 1887, is owned by the Brackenhythe Pier Company. Its chairman, Mr Lionel Ashbury, said this morning that it was too early to say whether it could be saved.'),
    ],
    related: [],
    commentCount: 0,
  },
];

export function articleByPath(path: string): Article | undefined {
  return ARTICLES.find((a) => a.path === path);
}

export function articleOrThrow(path: string): Article {
  const article = articleByPath(path);
  if (!article) throw new Error(`unknown article ${path}`);
  return article;
}

/** The articles linked from the site's navigation, newest first. */
export function listedArticles(section?: SectionId): Article[] {
  return ARTICLES.filter((a) => a.section !== 'archive' && (section === undefined || a.section === section)).sort(
    (a, b) => b.published.localeCompare(a.published),
  );
}
