/**
 * The Brackenhythe Town Guide: the long, deeply structured reference page.
 * Several demoFacts answers sit in its tables, under specific `h2 › h3` headings.
 */

export type GuideBlock =
  | { readonly kind: 'p'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly string[]; readonly ordered?: boolean }
  | {
      readonly kind: 'table';
      readonly caption: string;
      readonly head: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly kind: 'canary'; readonly id: string };

export interface GuideSubsection {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly GuideBlock[];
}

export interface GuideSection {
  readonly id: string;
  readonly title: string;
  readonly subsections: readonly GuideSubsection[];
}

export const GUIDE_PATH = '/guide';
export const GUIDE_TITLE = 'Brackenhythe Town Guide';
export const GUIDE_REVIEWED = '2026-11-02';
export const GUIDE_INTRO =
  'Brackenhythe is a port town of 38,410 people on the estuary of the River Wend, in the county of Wendshire. This guide, compiled by the Lantern’s staff and readers, covers the town’s history, geography, transport, civic life, landmarks, clubs and festivals.';

const p = (text: string): GuideBlock => ({ kind: 'p', text });

export const GUIDE: readonly GuideSection[] = [
  {
    id: 'overview',
    title: 'At a glance',
    subsections: [
      {
        id: 'key-facts',
        title: 'Key facts',
        blocks: [
          {
            kind: 'table',
            caption: 'Brackenhythe in figures',
            head: [],
            rows: [
              ['Population', '38,410'],
              ['Area', '24.6 square kilometres'],
              ['County', 'Wendshire'],
              ['River', 'Wend'],
              ['Council', 'Brackenhythe Town Council: 37 councillors in 13 wards'],
              ['Motto', 'Lux in angustiis (“Light in the narrows”)'],
              ['Market days', 'Wednesday and Saturday'],
            ],
          },
        ],
      },
      {
        id: 'neighbourhoods',
        title: 'Neighbourhoods',
        blocks: [
          p('The town is divided into thirteen wards, which also serve as the everyday names of its neighbourhoods.'),
          {
            kind: 'list',
            items: [
              'Quayside: the old harbour and the commercial centre, around Quay Street and Market Square',
              'Saltings: low-lying streets on the east bank, built on reclaimed salt marsh',
              'Old Town: the medieval core on the higher ground above the harbour',
              'Gullstone: the west bank above the Mill Lane Bridge, home to two rowing clubs',
              'Narrows: the streets around the lighthouse at the harbour mouth',
              'Harrow Hill: the steep residential district north of the station',
              'Marram: the dunes, the seafront and Marram Parade',
              'Kilnworth: former brickworks, now mostly housing built since the 1990s',
              'Lantern Hill: terraces climbing from Quay Street by the Lamplighters’ Steps',
              'Westreach: the western suburbs along the Wend Valley road',
              'Copse End: the town’s southern edge, with its allotments and the old copse',
              'Tidewell: the area around the Tide Mill and the mill pond',
              'Ferry Reach: the former shipyards on the east bank, below the Saltings ferry',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'history',
    title: 'History',
    subsections: [
      {
        id: 'origins',
        title: 'Origins',
        blocks: [
          p('A landing place on the Wend is first recorded in a charter of 1204, which granted the monks of a nearby priory the right to hold a weekly market “at the hythe among the bracken”. The name had settled into its present spelling by the sixteenth century.'),
          p('The first settlement grew up on the higher ground of what is now the Old Town, above the reach of the spring tides. The line of the medieval town ditch can still be traced in the curve of Cordwainer Street.'),
        ],
      },
      {
        id: 'port-years',
        title: 'The port years',
        blocks: [
          p('From the 1500s to the 1800s Brackenhythe lived by the river. Salt was boiled on the marshes east of the Wend, wool and later coal were shipped out, and timber and wine came in. At its height, in the 1790s, the port had eleven shipyards, three ropewalks and a tide mill.'),
          p('The Market Hall was built in 1784 by the town’s merchants, and the stone bridge at Mill Lane, built in 1771, was for more than a century the lowest crossing of the Wend.'),
          {
            kind: 'list',
            items: [
              '1204: market charter granted',
              '1632: first record of a ferry at the Saltings',
              '1771: Mill Lane Bridge and the Tide Mill completed',
              '1784: Market Hall built',
              '1838: Narrows Lighthouse first lit',
            ],
          },
        ],
      },
      {
        id: 'railway-age',
        title: 'The railway age',
        blocks: [
          p('The Wend Valley Railway reached the town in 1859, crossing the river on a brick viaduct of fourteen arches. The railway brought visitors as well as freight, and a pier was opened in 1887 to give them somewhere to walk.'),
          p('As the town spread to the east bank, the need for a road crossing nearer the harbour grew. After twenty years of argument about the height of the masts that would have to pass, the council chose a swing bridge, which could be turned aside to let ships through.'),
        ],
      },
      {
        id: 'twentieth-century',
        title: 'The twentieth century',
        blocks: [
          p('The Free Library opened in 1926, and the first Lantern Night procession was held five years later. The shipyards closed one by one between the wars and after; the last, at Ferry Reach, launched its final vessel in 1963.'),
          p('A storm in December 1974 destroyed the end of the pier, which was never rebuilt. The lighthouse was automated in 1989, and the Narrows Footbridge, opened in 2009, gave walkers and cyclists a crossing at the mouth of the harbour.'),
        ],
      },
      {
        id: 'street-names',
        title: 'Street names',
        blocks: [
          p('Many of the town’s street names record trades, buildings or people. A selection:'),
          {
            kind: 'table',
            caption: 'Selected street names and their origins',
            head: ['Street', 'Named after', 'Notes'],
            rows: [
              ['Cordwainer Street', 'The cordwainers (shoemakers) who worked there', 'Follows the line of the medieval town ditch'],
              ['Ropewalk', 'The longest of the town’s three ropewalks', '340 metres, straight and level'],
              ['Mill Lane', 'The Tide Mill of 1771', 'Leads down to the Mill Lane Bridge'],
              ['Oakhurst Row', 'Clementine Oakhurst (1861–1939), shipowner', 'Laid out in 1931 on the site of her company’s coal yard'],
              ['Gantry Way', 'Abel Gantry, engineer of the Wend Swing Bridge', 'Opened at the same time as the bridge'],
              ['Lamplighters’ Steps', 'The lamplighters of the harbour wall', '97 steps from Quay Street to Lantern Hill'],
              ['Halyard Street', 'The sailmakers’ and riggers’ workshops', 'Now mostly cafés and galleries'],
              ['Bellfounders’ Yard', 'A bell foundry that worked there until 1888', 'The foundry’s furnace arch survives'],
              ['Marram Parade', 'The marram grass of the dunes', 'The seafront promenade'],
              ['Tollhouse Lane', 'The toll house of the Mill Lane Bridge', 'Tolls were abolished in 1869'],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'geography',
    title: 'Geography',
    subsections: [
      {
        id: 'river-wend',
        title: 'The River Wend',
        blocks: [
          p('The Wend rises on Callow Moor, 61 kilometres inland, and reaches the sea through a broad estuary that narrows sharply at the harbour mouth. The narrowest point, between the lighthouse and the Marram dunes, is 210 metres wide and is known simply as the Narrows.'),
          p('Above the Mill Lane Bridge the river is fresh; below it, tidal. The upper channel, between the Mill Lane Bridge and the swing bridge, is used by the rowing clubs and by small commercial craft.'),
        ],
      },
      {
        id: 'tides',
        title: 'Tides',
        blocks: [
          p('Brackenhythe has a large tidal range. The figures below are measured at the harbour gauge on the end of the harbour wall.'),
          {
            kind: 'table',
            caption: 'Tides at the harbour gauge',
            head: ['Measure', 'Value'],
            rows: [
              ['Mean spring range', '5.8 metres'],
              ['Mean neap range', '2.6 metres'],
              ['Highest recorded level', '7.31 metres above chart datum, 3 January 1928'],
              ['Second highest', '7.10 metres above chart datum, 11 December 1974'],
              ['Swing bridge openings', 'Usually 6 to 10 a week in summer'],
            ],
          },
          { kind: 'canary', id: 'c07' },
          p('Tide tables for the coming year are published by the harbour office each December and are on sale at the Free Library and the station.'),
        ],
      },
      {
        id: 'climate',
        title: 'Climate',
        blocks: [
          p('The town has a mild, wet maritime climate. Frost is rare near the river; snow settles on Harrow Hill most winters but seldom in the town centre.'),
          {
            kind: 'table',
            caption: 'Average climate, 1991 to 2020',
            head: ['Month', 'High (°C)', 'Low (°C)', 'Rainfall (mm)', 'Sunshine (hours)'],
            rows: [
              ['January', '8', '3', '96', '58'],
              ['February', '8', '3', '74', '79'],
              ['March', '10', '4', '69', '118'],
              ['April', '13', '6', '58', '172'],
              ['May', '16', '9', '55', '214'],
              ['June', '19', '12', '52', '226'],
              ['July', '21', '14', '49', '219'],
              ['August', '21', '14', '61', '201'],
              ['September', '18', '12', '72', '152'],
              ['October', '15', '9', '98', '104'],
              ['November', '11', '6', '112', '66'],
              ['December', '9', '4', '104', '51'],
              ['Year', '14', '8', '900', '1,660'],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'transport',
    title: 'Transport',
    subsections: [
      {
        id: 'bridges',
        title: 'Bridges',
        blocks: [
          p('Five bridges cross the Wend within the town boundary. From upstream to downstream:'),
          {
            kind: 'table',
            caption: 'Bridges across the Wend',
            head: ['Bridge', 'Opened', 'Type', 'Main span', 'Notes'],
            rows: [
              ['Mill Lane Bridge', '1771', 'Stone arch', '18 m', 'Tolls abolished 1869; closed to motor traffic since 1996'],
              ['Wend Viaduct', '1859', 'Brick viaduct of 14 arches', '410 m overall', 'Carries the Wend Valley Railway'],
              ['Saltings Relief Road Bridge', '1983', 'Concrete beam', '64 m', 'Main route for buses and lorries'],
              ['Wend Swing Bridge', '1894', 'Wrought-iron swing bridge', '46 m', 'Swings through 90 degrees on a central turntable; closed March 2025 to November 2026 for repair'],
              ['Narrows Footbridge', '2009', 'Cable-stayed', '88 m', 'Walkers and cyclists only'],
            ],
          },
          p('The swing bridge is turned by electric motors that replaced the original hydraulic machinery in 1957. It is opened on request for vessels too tall to pass beneath, except at the busiest times of day.'),
        ],
      },
      {
        id: 'ferries',
        title: 'Ferries',
        blocks: [
          p('A passenger ferry has crossed the Wend at the Saltings since at least 1632. Today’s ferry, the Saltings Lass, carries up to 48 passengers and runs every 20 minutes from 7am to 7pm, crossing in about four minutes.'),
          {
            kind: 'table',
            caption: 'Saltings ferry fares',
            head: ['Ticket', 'Price'],
            rows: [
              ['Adult single', '£1.80'],
              ['Child single', '£0.90'],
              ['Bicycle', '£0.50'],
              ['Ten-trip card', '£15.00'],
            ],
          },
        ],
      },
      {
        id: 'rail',
        title: 'Rail',
        blocks: [
          p('Brackenhythe station, on the Wend Valley line, has an hourly service to the county town, Castle Tarrow, taking 34 minutes, with connections onward. The station building of 1859 has a café and a small museum of the line in the old parcels office.'),
        ],
      },
      {
        id: 'buses',
        title: 'Buses',
        blocks: [
          {
            kind: 'list',
            items: [
              'Route 1: Quayside, Old Town and Harrow Hill, every 15 minutes',
              'Route 4: Station, Gullstone and Westreach, every 30 minutes',
              'Route 7: Narrows circular, hourly',
              'Route 12: Brackenhythe to Castle Tarrow, every 30 minutes',
            ],
          },
          p('Since the swing bridge closed in March 2025, all routes have crossed the river on the Saltings Relief Road Bridge.'),
        ],
      },
    ],
  },
  {
    id: 'civic-life',
    title: 'Civic life',
    subsections: [
      {
        id: 'council',
        title: 'The town council',
        blocks: [
          p('Brackenhythe Town Council has 37 councillors representing 13 wards. Elections are held every four years; the most recent were in May 2023 and the next are due in May 2027.'),
          p('The council is run by a leader and a cabinet of six councillors drawn from the largest group. The mayor, chosen each May, chairs full council meetings and represents the town at ceremonies but has no executive role. Full council meets in the chamber of the Council House on Market Square, usually on the third Thursday of the month, and its meetings are open to the public.'),
        ],
      },
      {
        id: 'wards',
        title: 'Wards and councillors',
        blocks: [
          {
            kind: 'table',
            caption: 'Wards and councillors, November 2026',
            head: ['Ward', 'Councillors', 'Seats'],
            rows: [
              ['Copse End', 'Philippa Strand-Oyelaran, Hamish Treadwell', '2'],
              ['Ferry Reach', 'Aurelio Banfield, Dorcas Whitlow, Kester Nym', '3'],
              ['Gullstone', 'Wynn Castellane, Priya Dunmore-Leck, Arlo Fitch-Halden', '3'],
              ['Harrow Hill', 'Edwina Thorne-Okafor, Lucan Merriweather, Sefton Garrowby', '3'],
              ['Kilnworth', 'Gideon Hasselby, Noor Brightwell-Pyne, Ambrose Tull', '3'],
              ['Lantern Hill', 'Clemency Varlow, Rafferty Dunne-Ibori, Elspeth Morrow-Kane', '3'],
              ['Marram', 'Juniper Ashdown-Kale, Felix Ombridge, Tamsin Rook-Allard', '3'],
              ['Narrows', 'Imelda Sarkissian-Rowe, Barnaby Quist', '2'],
              ['Old Town', 'Beatrix Llewin, Cyrus Pennock, Hollis Varga-Tate', '3'],
              ['Quayside', 'Idris Fennimore, Rosalind Achterberg, Caspar Molyneaux-Rhee', '3'],
              ['Saltings', 'Maud Ferrish, Ottoline Brack, Desmond Ayeni-Walsh', '3'],
              ['Tidewell', 'Lorcan Abernethy-Sole, Wilhelmina Cray, Benedikt Ostrow', '3'],
              ['Westreach', 'Osric Pellingham, Mireille Akande-Frost, Jory Halloway', '3'],
            ],
          },
        ],
      },
      {
        id: 'mayors',
        title: 'Mayors since 2016',
        blocks: [
          {
            kind: 'list',
            ordered: true,
            items: [
              '2016–17: Ambrose Tull',
              '2017–18: Dorcas Whitlow',
              '2018–19: Osric Pellingham',
              '2019–20: Beatrix Llewin',
              '2020–21: Beatrix Llewin (a second year)',
              '2021–22: Hamish Treadwell',
              '2022–23: Wilhelmina Cray',
              '2023–24: Felix Ombridge',
              '2024–25: Noor Brightwell-Pyne',
              '2025–26: Barnaby Quist',
              '2026–27: Clemency Varlow',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'landmarks',
    title: 'Landmarks',
    subsections: [
      {
        id: 'lighthouse',
        title: 'Narrows Lighthouse',
        blocks: [
          p('The lighthouse on the west side of the Narrows was first lit in 1838. Its white stone tower is 31 metres tall, and its light, which shows a white flash every ten seconds, can be seen for 18 nautical miles in clear weather.'),
          p('The last keeper left in 1989, when the light was automated. The tower is open to visitors on summer weekends; there are 112 steps to the gallery.'),
        ],
      },
      {
        id: 'market-hall',
        title: 'Market Hall',
        blocks: [
          p('Built in 1784 by subscription among the town’s merchants, the Market Hall has an open ground floor of stone arches, where the Wednesday and Saturday markets are still held, and an assembly room above.'),
          { kind: 'canary', id: 'c11' },
          p('The clock in its cupola was added in 1851 and is still wound by hand every Monday morning.'),
        ],
      },
      {
        id: 'free-library',
        title: 'Free Library',
        blocks: [
          p('The Free Library on Market Square opened in 1926. Its reading room, with five arched windows facing the square, is the largest room in the town after the Council House chamber.'),
          p('The local studies collection holds every issue of the Lantern since the first in 1911, the town’s ship registers, maps and about 9,000 photographs.'),
        ],
      },
      {
        id: 'tide-mill',
        title: 'Tide Mill',
        blocks: [
          p('The Tide Mill at the foot of Mill Lane was built in 1771 and ground corn until 1938, using water trapped in the mill pond at high tide. It was restored in 2014 and grinds flour again on open days.'),
        ],
      },
    ],
  },
  {
    id: 'clubs',
    title: 'Clubs and societies',
    subsections: [
      {
        id: 'rowing',
        title: 'Rowing',
        blocks: [
          p('Rowing has been part of town life since the 1870s. Three clubs share the west-bank boathouses below the Mill Lane Bridge, and a schools association runs coaching for young people.'),
          {
            kind: 'table',
            caption: 'Rowing clubs',
            head: ['Club', 'Founded', 'Boathouse', 'Colours'],
            rows: [
              ['Gullstone Rowing Club', '1872', 'Gullstone Hard', 'Maroon and white'],
              ['Wendside Boat Club', '1905', 'Tollhouse Lane', 'Navy and gold'],
              ['Narrows Amateur Rowing Club', '1931', 'Ferry Reach', 'Sea green'],
              ['Brackenhythe Schools Rowing Association', '1978', 'Shared', 'Black'],
            ],
          },
        ],
      },
      {
        id: 'football',
        title: 'Football',
        blocks: [
          p('The town has two senior football clubs, each with its own ground.'),
          {
            kind: 'table',
            caption: 'Football clubs',
            head: ['Club', 'Founded', 'Ground', 'Capacity', 'Colours'],
            rows: [
              ['Brackenhythe Rovers FC', '1889', 'Saltings Lane', '4,150', 'Amber and black'],
              ['Brackenhythe Corinthians FC', '1921', 'Wend Meadow', '1,850', 'Green and white'],
            ],
          },
        ],
      },
      {
        id: 'music',
        title: 'Music and choirs',
        blocks: [
          {
            kind: 'list',
            items: [
              'Brackenhythe Choral Society, founded 1896, gives three concerts a year in the Market Hall',
              'Quayside Silver Band, founded 1902, plays on the harbour wall on summer Sundays',
              'Wend Valley Fiddlers, an open folk music session, Thursday evenings at the Ropewalk Tavern',
            ],
          },
        ],
      },
      {
        id: 'lantern-society',
        title: 'Brackenhythe Lantern Society',
        blocks: [
          p('The Brackenhythe Lantern Society, a charity with about 400 members, organises Lantern Night and runs lantern-making workshops in schools each autumn.'),
        ],
      },
    ],
  },
  {
    id: 'festivals',
    title: 'Festivals and events',
    subsections: [
      {
        id: 'lantern-night',
        title: 'Lantern Night',
        blocks: [
          p('Lantern Night, on the last Saturday of October, is the town’s best-known festival. It was first held in 1931 to mark the restoration of the lighthouse lamp, and has been held every year since, except between 1940 and 1945.'),
          p('A procession of paper and willow lanterns, many of them made by schoolchildren, is carried from Market Square along Quay Street and the harbour wall to the lighthouse, whose lamp is switched off for the evening and lit again as the procession arrives.'),
        ],
      },
      {
        id: 'regatta',
        title: 'Lantern Cup Regatta',
        blocks: [
          p('The Lantern Cup Regatta, first held in 1948, is raced over 1,500 metres on the upper channel in mid-November, finishing at the Ropewalk Steps. It moved from July to November in 1997 to avoid the summer boat traffic.'),
        ],
      },
      {
        id: 'markets',
        title: 'Markets and fairs',
        blocks: [
          p('Markets are held under the Market Hall every Wednesday and Saturday. The Michaelmas Fair fills Market Square for three days at the end of September, and a Christmas market runs on the three Saturdays before Christmas.'),
        ],
      },
    ],
  },
  {
    id: 'practical',
    title: 'Practical information',
    subsections: [
      {
        id: 'council-offices',
        title: 'Council offices',
        blocks: [
          p('The Council House on Market Square is open from 9am to 5pm, Monday to Friday. Bins, parking permits and council tax can also be dealt with by post.'),
        ],
      },
      {
        id: 'getting-here',
        title: 'Getting here',
        blocks: [
          p('By rail, change at Castle Tarrow for the Wend Valley line. By road, the town is reached by the Wend Valley road; the main car parks are at the station, at Quayside and on Marram Parade.'),
        ],
      },
    ],
  },
];
