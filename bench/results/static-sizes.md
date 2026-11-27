# Static sizes: what each arm hands to a model

Generated 2026-11-27T22:45:37.874Z by `npm run bench -- static` from static-sizes.json, next to this file. Do not edit by hand.

Computed directly from the pages, with no model involved. Bytes are exact UTF-8 lengths of the text each arm's tool returns. Token figures are estimates from the project estimator, not counts from a model tokenizer. Gopherhole is shown three ways: the root menu alone; the root menu plus the page's "Full text" document (the whole page in two calls, on pages that have one); and the whole tree (the root menu plus every other menu and document, without "Full text", which repeats their text and is never added to them). An agent normally reads only the branch it needs, so the last two are more than a typical read.

Token columns (≈ tok) are estimates: estimateTokens from @gopherhole/core: ceil(UTF-8 bytes / 4). An estimate, not a model tokenizer.

Ratios are of bytes, rounded to 2 decimals here; the exact values are in the JSON file.

| Page | HTML bytes | HTML ≈ tok | Markdown bytes | Markdown ≈ tok | GH root menu bytes | GH root ≈ tok | GH root + full text bytes | GH root + full ≈ tok | GH whole tree bytes | GH tree ≈ tok | Tree nodes | Markdown ÷ HTML | GH root ÷ Markdown | GH root + full ÷ Markdown | GH tree ÷ Markdown |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| demo/ | 258,321 | 64,581 | 10,270 | 2,568 | 517 | 130 | 2,988 | 748 | 5,447 | 1,368 | 16 | 0.04 | 0.05 | 0.29 | 0.53 |
| demo/news | 254,843 | 63,711 | 9,138 | 2,285 | 382 | 96 | 1,933 | 484 | 4,048 | 1,016 | 10 | 0.04 | 0.04 | 0.21 | 0.44 |
| demo/sport | 254,118 | 63,530 | 8,760 | 2,190 | 393 | 99 | 2,080 | 521 | 4,187 | 1,050 | 10 | 0.03 | 0.04 | 0.24 | 0.48 |
| demo/life | 253,840 | 63,460 | 7,350 | 1,838 | 395 | 99 | 2,056 | 515 | 4,209 | 1,056 | 10 | 0.03 | 0.05 | 0.28 | 0.57 |
| demo/news/swing-bridge-reopens | 270,236 | 67,559 | 12,005 | 3,002 | 834 | 209 | 4,949 | 1,238 | 6,728 | 1,685 | 9 | 0.04 | 0.07 | 0.41 | 0.56 |
| demo/news/council-budget-vote | 267,079 | 66,770 | 10,099 | 2,525 | 772 | 193 | 3,910 | 978 | 5,743 | 1,438 | 8 | 0.04 | 0.08 | 0.39 | 0.57 |
| demo/sport/lantern-cup-regatta | 266,912 | 66,728 | 10,275 | 2,569 | 755 | 189 | 3,453 | 864 | 5,163 | 1,294 | 8 | 0.04 | 0.07 | 0.34 | 0.50 |
| demo/sport/rovers-cup-replay | 265,710 | 66,428 | 9,048 | 2,262 | 719 | 180 | 3,389 | 848 | 5,063 | 1,268 | 8 | 0.03 | 0.08 | 0.37 | 0.56 |
| demo/life/library-centenary | 266,411 | 66,603 | 9,297 | 2,325 | 607 | 152 | 3,614 | 904 | 5,476 | 1,372 | 7 | 0.03 | 0.07 | 0.39 | 0.59 |
| demo/life/lantern-night | 269,375 | 67,344 | 13,063 | 3,266 | 578 | 145 | 3,118 | 780 | 4,977 | 1,247 | 6 | 0.05 | 0.04 | 0.24 | 0.38 |
| demo/life/letters-to-the-editor | 266,896 | 66,724 | 9,325 | 2,332 | 939 | 235 | 4,223 | 1,056 | 6,042 | 1,515 | 10 | 0.03 | 0.10 | 0.45 | 0.65 |
| demo/archive/1974-pier-storm | 263,354 | 65,839 | 9,653 | 2,414 | 513 | 129 | 3,113 | 779 | 4,745 | 1,188 | 6 | 0.04 | 0.05 | 0.32 | 0.49 |
| demo/guide | 202,630 | 50,658 | 21,722 | 5,431 | 581 | 146 | 15,136 | 3,785 | 18,019 | 4,518 | 42 | 0.11 | 0.03 | 0.70 | 0.83 |
| demo/about | 57,821 | 14,456 | 5,731 | 1,433 | 688 | 172 | 3,097 | 775 | 3,821 | 960 | 9 | 0.10 | 0.12 | 0.54 | 0.67 |
| demo/search | 225,498 | 56,375 | 4,792 | 1,198 | 215 | 54 | – | – | 2,175 | 546 | 4 | 0.02 | 0.04 | – | 0.45 |
| demo/search?sort=relevance&q=pier | 226,802 | 56,701 | 5,475 | 1,369 | 536 | 134 | – | – | 3,130 | 783 | 4 | 0.02 | 0.10 | – | 0.57 |
| en.wikipedia.org/wiki/Gopher_(protocol) | 489,754 | 122,439 | 148,429 | 37,108 | 991 | 248 | 38,547 | 9,637 | 93,835 | 23,472 | 35 | 0.30 | 0.01 | 0.26 | 0.63 |
| en.wikipedia.org/wiki/University_of_Minnesota | 945,931 | 236,483 | 314,216 | 78,554 | 1,288 | 322 | 86,216 | 21,554 | 212,678 | 53,189 | 52 | 0.33 | 0.00 | 0.27 | 0.68 |
| developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status | 234,364 | 58,591 | 134,812 | 33,703 | 1,176 | 294 | 15,642 | 3,911 | 68,472 | 17,122 | 11 | 0.58 | 0.01 | 0.12 | 0.51 |
| developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/418 | 208,372 | 52,093 | 111,966 | 27,992 | 517 | 130 | – | – | 46,725 | 11,685 | 6 | 0.54 | 0.00 | – | 0.42 |
| docs.python.org/3/library/stdtypes.html | 815,929 | 203,983 | 322,113 | 80,529 | 2,044 | 511 | 203,018 | 50,755 | 245,195 | 61,334 | 92 | 0.39 | 0.01 | 0.63 | 0.76 |
| www.rfc-editor.org/rfc/rfc1436.html | 41,367 | 10,342 | 38,736 | 9,684 | 652 | 163 | 34,846 | 8,712 | 36,390 | 9,105 | 19 | 0.94 | 0.02 | 0.90 | 0.94 |
| kiro.dev/docs/steering/ | 351,328 | 87,832 | 26,494 | 6,624 | 1,369 | 343 | 17,387 | 4,348 | 26,490 | 6,630 | 28 | 0.08 | 0.05 | 0.66 | 1.00 |
| **All demo-site pages measured (16)** | 3,869,846 | 967,467 | 156,003 | 39,007 | 9,424 | 2,362 | 57,059 (14 pages) | 14,275 | 88,973 | 22,304 | | 0.04 | 0.06 | 0.39 | 0.57 |
| **All real pages measured (7)** | 3,087,045 | 771,763 | 1,096,766 | 274,194 | 8,037 | 2,011 | 395,656 (6 pages) | 98,917 | 729,785 | 182,537 | | 0.36 | 0.01 | 0.40 | 0.67 |

Every page in the list was available.

GH = Gopherhole. HTML = the `fetch_html` tool, Markdown = the `fetch_markdown` tool (both start with a one-line `URL:` header), GH root menu = `menu` on the page URL; GH root + full text = the root menu plus `read` of the page's "Full text" document (– where the page has none); GH whole tree = the root menu plus every other menu and document of the page through `menu` and `read`, without "Full text". Totals are sums over the pages above; the root + full text total covers only the pages that have one, and its ratio is to the markdown of those same pages.
