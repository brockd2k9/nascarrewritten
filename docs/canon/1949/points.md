# 1949 Under the NASCAR Rewritten Points System

Calculated by the archive's statistics engine (the same code that will score the season once it is entered), run in memory over the researched results (`results.md`, `data/results-researched.json`). Nothing was written to the archive.

**Approved with the 1949 canon, December 20, 2026; entered and published in the archive December 21, 2026 (standings there equal these).** A race-by-race audit of the title contenders, with finishing points and bonuses in separate columns, is in `scoring-audit.md`.

**Inputs as decided December 20, 2026 (Q1–Q7, `research-final.md` §16):** Littlejohn's Daytona #7 is Frank Christian's (Q1). Langhorne's most-laps leader is not established and its lap leaders are incomplete (Q2). Lap leaders are complete for Charlotte, Daytona, Occoneechee, Hamburg, Martinsville and North Wilkesboro; Heidelberg stays incomplete and Al Bonnell receives no lap-leader bonus (Q3). **No pole bonus at Occoneechee or Hamburg**: no qualifying pole is recorded there (Q5). Owners and numbers from the race tables are included (Q6).

**Rules (scoring decisions S1–S10, approved December 19, 2026; see `../scoring-decisions.md`):** 100-90-80-70-60-50-40-30-20-10 for 1st–10th, 0 below. +5 for an officially recorded pole won by qualifying. +1 to every driver documented as leading a lap, even without a lap count. +1 more for the most laps led, only where that can be established. A disqualified car scores nothing. Never below zero. Ties: wins, then best-finish countback, then poles; a tie that survives all three below 1st is shared (**T**).

Each race cell is `race:finish=points`. `(≤n)` is the **possible maximum** for that race if undocumented bonuses were owed — it is shown, never counted. Missing lap-leader information is never read as zero.

| Pos | Driver | Pts | Possible max | Wins | Poles | Real 1949 pos (purse points) | Per race | Tiebreak |
|---|---|---|---|---|---|---|---|---|
| 1 | Red Byron | 368 | 370 | 2 | 1 | 1 (842.5) | CLT:3=80  DAB:1=101  OCC:22=0  LAN:3=85 (≤87)  MAR:1=102  NWS:16=0 |  |
| 2 | Lee Petty | 342 | 344 | 1 | 0 | 2 (725) | CLT:17=0  OCC:9=20  LAN:7=40 (≤42)  MAR:2=90  HEI:1=102  NWS:2=90 |  |
| 3 | Bob Flock | 300 | 301 | 2 | 1 | 3 (704) | CLT:32=6  DAB:22=0  OCC:1=102  LAN:2=91 (≤92)  MAR:14=0  NWS:1=101 |  |
| 4 | Bill Blair | 244 | 246 | 0 | 0 | 4 (567.5) | CLT:12=2  DAB:5=60  OCC:6=50  LAN:5=60 (≤62)  MAR:5=60  NWS:10=12 |  |
| 5 | Fonty Flock | 241 | 243 | 0 | 0 | 5 (554.5) | CLT:2=90  DAB:19=0  OCC:4=70  LAN:45=0 (≤2)  MAR:12=1  NWS:3=80 |  |
| 6 | Ray Erickson | 210 | 211 | 0 | 0 | 7 (422) | HAM:2=90  MAR:3=80  HEI:15=0 (≤1)  NWS:7=40 |  |
| 7 | Tim Flock | 190 | 192 | 0 | 0 | 8 (421) | CLT:5=60  DAB:2=90  OCC:7=40  LAN:31=0 (≤2)  NWS:19=0 |  |
| 8 | Curtis Turner | 167 | 168 | 1 | 1 | 6 (430) | CLT:9=20  DAB:25=0  OCC:20=0  LAN:1=101 (≤102)  MAR:9=26  NWS:9=20 |  |
| 9 | Frank Mundy | 150 | 152 | 0 | 0 | 10 (370) | CLT:30=0  DAB:3=80  LAN:4=70 (≤72)  NWS:22=0 | Best finishes countback (most 2nds, 3rds…) |
| 10 | Bill Snowden | 150 | 150 | 0 | 0 | 11 (315) | CLT:22=0  DAB:7=40  OCC:5=60  MAR:6=50 | Best finishes countback (most 2nds, 3rds…) |
| 11 | Glenn Dunaway | 142 | 143 | 0 | 0 | 9 (384) | CLT:DQ 0  DAB:28=0  OCC:3=80  HAM:9=22  MAR:7=40  HEI:18=0 (≤1) |  |
| 12 | Bill Rexford | 140 | 143 | 0 | 0 | 12 (286) | LAN:14=0 (≤2)  HAM:5=60  HEI:3=80 (≤81) | Best finishes countback (most 2nds, 3rds…) |
| 13T | Clyde Minter | 140 | 140 | 0 | 0 | 14 (280) | MAR:4=70  NWS:4=70 | Tied after all tiebreakers |
| 13T | Sam Rice | 140 | 141 | 0 | 0 | 17 (231) | CLT:4=70  HEI:4=70 (≤71) | Tied after all tiebreakers |
| 15 | Gober Sosebee | 127 | 129 | 0 | 1 | 15 (265) | DAB:8=37  OCC:2=90  LAN:19=0 (≤2) |  |
| 16 | Sara Christian | 110 | 113 | 0 | 0 | 13 (282) | CLT:14=0  DAB:18=0  OCC:23=0  LAN:6=50 (≤52)  HEI:5=60 (≤61)  NWS:12=0 |  |
| 17 | Jim Roper | 101 | 101 | 1 | 0 | 16 (253) | CLT:1=101  OCC:15=0 | Best finishes countback (most 2nds, 3rds…) |
| 18 | Jack White | 101 | 101 | 1 | 0 | 18 (200) | HAM:1=101 | Best finishes countback (most 2nds, 3rds…) |
| 19 | Dick Linder | 90 | 93 | 0 | 0 | 19 (180.5) | LAN:26=0 (≤2)  HEI:2=90 (≤91)  NWS:20=0 |  |
| 20 | Billy Rafter | 80 | 80 | 0 | 0 | 20 (160) | HAM:3=80 |  |
| 21T | Joe Littlejohn | 70 | 70 | 0 | 0 | 24 (140) | DAB:4=70 | Tied after all tiebreakers |
| 21T | Mike Eagan | 70 | 70 | 0 | 0 | 23 (140) | HAM:4=70 | Tied after all tiebreakers |
| 23 | Jack Russell | 70 | 73 | 0 | 0 | 22 (140) | LAN:42=0 (≤2)  HAM:7=40  HEI:8=30 (≤31) | Best finishes countback (most 2nds, 3rds…) |
| 24 | Herb Thomas | 60 | 60 | 0 | 0 | 25 (132) | CLT:29=0  DAB:12=0  OCC:26=0  NWS:5=60 | Best finishes countback (most 2nds, 3rds…) |
| 25 | Archie Smith | 60 | 60 | 0 | 0 | 21 (145) | CLT:6=50  MAR:10=10 | Best finishes countback (most 2nds, 3rds…) |
| 26T | Frank Christian | 50 | 50 | 0 | 0 | 27 (100) | DAB:6=50 | Tied after all tiebreakers |
| 26T | Frankie Schneider | 50 | 50 | 0 | 0 | 30 (100) | HAM:6=50 | Tied after all tiebreakers |
| 26T | Lloyd Moore | 50 | 51 | 0 | 0 | 29 (100) | HEI:6=50 (≤51) | Tied after all tiebreakers |
| 26T | Roy Hall | 50 | 50 | 0 | 0 | 28 (100) | NWS:6=50 | Tied after all tiebreakers |
| 30 | Sterling Long | 40 | 40 | 0 | 0 | 26 (100) | CLT:7=40  OCC:28=0 | Best finishes countback (most 2nds, 3rds…) |
| 31 | John Wright | 40 | 41 | 0 | 0 | 34 (80) | HEI:7=40 (≤41) | Best finishes countback (most 2nds, 3rds…) |
| 32 | Slick Smith | 30 | 30 | 0 | 0 | 31 (99) | CLT:8=30  DAB:13=0  MAR:13=0  NWS:13=0 | Best finishes countback (most 2nds, 3rds…) |
| 33 | Otis Martin | 30 | 30 | 0 | 0 | 35 (69.5) | CLT:20=0  OCC:8=30  MAR:15=0  NWS:21=0 | Best finishes countback (most 2nds, 3rds…) |
| 34T | Al Keller | 30 | 32 | 0 | 0 | 32 (90) | LAN:8=30 (≤32) | Tied after all tiebreakers |
| 34T | Al Wagoner | 30 | 30 | 0 | 0 | 39 (60) | MAR:8=30 | Tied after all tiebreakers |
| 34T | Charles Muscatell | 30 | 30 | 0 | 0 | 38 (60) | HAM:8=30 | Tied after all tiebreakers |
| 34T | Raymond Lewis | 30 | 30 | 0 | 0 | 37 (60) | NWS:8=30 | Tied after all tiebreakers |
| 38 | Jimmy Thompson | 30 | 30 | 0 | 0 | 36 (65) | CLT:10=10  DAB:9=20 | Best finishes countback (most 2nds, 3rds…) |
| 39 | Al Bonnell | 25 | 28 | 0 | 1 | 33 (80) | LAN:9=20 (≤22)  HEI:23=5 (≤6) |  |
| 40 | Skip Lewis | 20 | 21 | 0 | 0 | 40 (40) | HEI:9=20 (≤21) |  |
| 41T | Buddy Helms | 10 | 10 | 0 | 0 | 42 (27.5) | OCC:10=10 | Tied after all tiebreakers |
| 41T | Don Rogala | 10 | 11 | 0 | 0 | None (0) | HEI:10=10 (≤11) | Tied after all tiebreakers |
| 41T | Ellis Pearce | 10 | 10 | 0 | 0 | 48 (20) | HAM:10=10 | Tied after all tiebreakers |
| 41T | Jack Etheridge | 10 | 10 | 0 | 0 | 47 (20) | DAB:10=10 | Tied after all tiebreakers |
| 41T | Lou Volk | 10 | 12 | 0 | 0 | 41 (30) | LAN:10=10 (≤12) | Tied after all tiebreakers |
| 46 | Kenneth Wagner | 5 | 6 | 0 | 1 | 50 (19) | MAR:11=0  HEI:16=0 (≤1)  NWS:15=5 |  |
| 47T | Bob Apperson | 0 | 0 | 0 | 0 | 43 (25) | OCC:13=0  NWS:11=0 | Tied after all tiebreakers |
| 47T | Ted Chamberlain | 0 | 1 | 0 | 0 | 44 (24) | HAM:11=0  HEI:13=0 (≤1) | Tied after all tiebreakers |
| 49 | Bobby Greene | 0 | 0 | 0 | 0 | 49 (19.5) | OCC:11=0  NWS:17=0 | Best finishes countback (most 2nds, 3rds…) |
| 50 | Buck Baker | 0 | 0 | 0 | 0 | 46 (20) | CLT:11=0  DAB:23=0 | Best finishes countback (most 2nds, 3rds…) |
| 51 | Ethel Flock Mobley | 0 | 2 | 0 | 0 | ? (?) | DAB:11=0  LAN:44=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 52T | Bill Bennett | 0 | 2 | 0 | 0 | 45 (24) | LAN:11=0 (≤2) | Tied after all tiebreakers |
| 52T | Clarence Burris | 0 | 1 | 0 | 0 | 53 (16) | HEI:11=0 (≤1) | Tied after all tiebreakers |
| 54T | Budd Olsen | 0 | 2 | 0 | 0 | 51 (18) | LAN:12=0 (≤2) | Tied after all tiebreakers |
| 54T | J. D. Edwards | 0 | 0 | 0 | 0 | 54 (13.5) | OCC:12=0 | Tied after all tiebreakers |
| 54T | Joe Merola | 0 | 1 | 0 | 0 | 57 (12) | HEI:12=0 (≤1) | Tied after all tiebreakers |
| 54T | Sam Rider | 0 | 0 | 0 | 0 | 56 (12) | HAM:12=0 | Tied after all tiebreakers |
| 58T | Dick Zimmerman | 0 | 2 | 0 | 0 | 55 (12) | LAN:13=0 (≤2) | Tied after all tiebreakers |
| 58T | Frank Matthews | 0 | 0 | 0 | 0 | 59 (8) | HAM:13=0 | Tied after all tiebreakers |
| 58T | Jack Smith | 0 | 0 | 0 | 0 | 58 (12) | CLT:13=0 | Tied after all tiebreakers |
| 61 | Frank Smith | 0 | 0 | 0 | 0 | 61 (4) | CLT:21=0  OCC:14=0 | Best finishes countback (most 2nds, 3rds…) |
| 62T | Bob Cameron | 0 | 0 | 0 | 0 | 64 (4) | HAM:14=0 | Tied after all tiebreakers |
| 62T | H. F. Stikeleather | 0 | 0 | 0 | 0 | 66 (4) | NWS:14=0 | Tied after all tiebreakers |
| 62T | Marshall Teague | 0 | 0 | 0 | 0 | 62 (4) | DAB:14=0 | Tied after all tiebreakers |
| 62T | Nick Garin | 0 | 1 | 0 | 0 | 65 (4) | HEI:14=0 (≤1) | Tied after all tiebreakers |
| 66T | Billy Carden | 0 | 0 | 0 | 0 | 72 (2) | DAB:15=0 | Tied after all tiebreakers |
| 66T | Bob Appleton | 0 | 0 | 0 | 0 | 70 (3) | HAM:15=0 | Tied after all tiebreakers |
| 66T | Erwin Blatt | 0 | 2 | 0 | 0 | 60 (4) | LAN:15=0 (≤2) | Tied after all tiebreakers |
| 66T | John Barker | 0 | 0 | 0 | 0 | 67 (4) | CLT:15=0 | Tied after all tiebreakers |
| 70 | Louise Smith | 0 | 2 | 0 | 0 | 63 (4) | DAB:20=0  OCC:27=0  LAN:16=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 71 | Jimmie Lewallen | 0 | 2 | 0 | 0 | None (0) | CLT:16=0  OCC:25=0  LAN:30=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 72T | Bill Harrison | 0 | 0 | 0 | 0 | None (0) | OCC:16=0 | Tied after all tiebreakers |
| 72T | Chuck Mahoney | 0 | 0 | 0 | 0 | 71 (2.5) | HAM:16=0 | Tied after all tiebreakers |
| 72T | Howard Elder | 0 | 0 | 0 | 0 | None (0) | DAB:16=0 | Tied after all tiebreakers |
| 75 | B. E. Renfro | 0 | 0 | 0 | 0 | None (0) | CLT:24=0  OCC:17=0 | Best finishes countback (most 2nds, 3rds…) |
| 76 | Jack O'Brien | 0 | 3 | 0 | 0 | None (0) | LAN:38=0 (≤2)  HEI:17=0 (≤1) | Best finishes countback (most 2nds, 3rds…) |
| 77T | Don Cecchini | 0 | 2 | 0 | 0 | 68 (3.5) | LAN:17=0 (≤2) | Tied after all tiebreakers |
| 77T | Woodie Wilson | 0 | 0 | 0 | 0 | None (0) | DAB:17=0 | Tied after all tiebreakers |
| 79T | Bill Greever | 0 | 0 | 0 | 0 | 75 (1) | NWS:18=0 | Tied after all tiebreakers |
| 79T | Garland Smith | 0 | 0 | 0 | 0 | None (0) | OCC:18=0 | Tied after all tiebreakers |
| 79T | Lee Schmidt | 0 | 2 | 0 | 0 | 69 (3) | LAN:18=0 (≤2) | Tied after all tiebreakers |
| 79T | Skimp Hersey | 0 | 0 | 0 | 0 | None (0) | CLT:18=0 | Tied after all tiebreakers |
| 83 | Jim Carrusso | 0 | 1 | 0 | 0 | None (0) | OCC:19=0  HEI:20=0 (≤1) | Best finishes countback (most 2nds, 3rds…) |
| 84 | Bob Smith | 0 | 0 | 0 | 0 | None (0) | CLT:19=0  OCC:21=0 | Best finishes countback (most 2nds, 3rds…) |
| 85 | Curt Foss | 0 | 1 | 0 | 0 | None (0) | HEI:19=0 (≤1) | Best finishes countback (most 2nds, 3rds…) |
| 86 | Ken Marriott | 0 | 2 | 0 | 0 | 73 (2) | LAN:20=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 87 | Buckshot Morris | 0 | 2 | 0 | 0 | None (0) | DAB:21=0  LAN:35=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 88T | Ed Tyson | 0 | 2 | 0 | 0 | 74 (1.5) | LAN:21=0 (≤2) | Tied after all tiebreakers |
| 88T | Ralph Zrimsek | 0 | 1 | 0 | 0 | None (0) | HEI:21=0 (≤1) | Tied after all tiebreakers |
| 90T | John Riggi | 0 | 1 | 0 | 0 | None (0) | HEI:22=0 (≤1) | Tied after all tiebreakers |
| 90T | Ken Schroeder | 0 | 2 | 0 | 0 | 76 (1) | LAN:22=0 (≤2) | Tied after all tiebreakers |
| 92T | Jim Paschal | 0 | 0 | 0 | 0 | None (0) | CLT:23=0 | Tied after all tiebreakers |
| 92T | Tommy Coates | 0 | 2 | 0 | 0 | 77 (0.5) | LAN:23=0 (≤2) | Tied after all tiebreakers |
| 94 | Felix Wilkes | 0 | 2 | 0 | 0 | None (0) | CLT:27=0  OCC:24=0  LAN:41=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 95T | Sam Marshall | 0 | 0 | 0 | 0 | None (0) | DAB:24=0 | Tied after all tiebreakers |
| 95T | Wally Campbell | 0 | 2 | 0 | 0 | None (0) | LAN:24=0 (≤2) | Tied after all tiebreakers |
| 97 | Fred Johnson | 0 | 0 | 0 | 0 | None (0) | CLT:25=0  DAB:26=0 | Best finishes countback (most 2nds, 3rds…) |
| 98 | Harvey Hillgas | 0 | 2 | 0 | 0 | None (0) | LAN:25=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 99 | George Mantooth | 0 | 0 | 0 | 0 | None (0) | CLT:26=0 | Best finishes countback (most 2nds, 3rds…) |
| 100T | Ben Cannizzaro | 0 | 2 | 0 | 0 | None (0) | LAN:27=0 (≤2) | Tied after all tiebreakers |
| 100T | Benny Georgeson | 0 | 0 | 0 | 0 | None (0) | DAB:27=0 | Tied after all tiebreakers |
| 102T | Len Brown | 0 | 2 | 0 | 0 | None (0) | LAN:28=0 (≤2) | Tied after all tiebreakers |
| 102T | Pee Wee Martin | 0 | 0 | 0 | 0 | None (0) | CLT:28=0 | Tied after all tiebreakers |
| 104 | Pat Kirkwood | 0 | 2 | 0 | 0 | None (0) | LAN:29=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 105 | Clarence Benton | 0 | 0 | 0 | 0 | None (0) | CLT:31=0 | Best finishes countback (most 2nds, 3rds…) |
| 106 | Jim Rathmann | 0 | 2 | 0 | 0 | None (0) | LAN:32=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 107 | Pepper Cunningham | 0 | 2 | 0 | 0 | None (0) | LAN:33=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 108 | John Belgard | 0 | 2 | 0 | 0 | None (0) | LAN:34=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 109 | Johnny Rogers | 0 | 2 | 0 | 0 | None (0) | LAN:36=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 110 | Chick DiNatale | 0 | 2 | 0 | 0 | None (0) | LAN:37=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 111 | Tony Genove | 0 | 2 | 0 | 0 | None (0) | LAN:39=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 112 | Jim Delaney | 0 | 2 | 0 | 0 | None (0) | LAN:40=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |
| 113 | Walter Minx | 0 | 2 | 0 | 0 | None (0) | LAN:43=0 (≤2) | Best finishes countback (most 2nds, 3rds…) |

## Owners (per owner and car number, S6–S7)

Each owner + car number is scored separately; one owner's cars are never combined, and different owners using the same number are never combined. Only entries whose owner is documented are scored here. Owner names follow `results.md`; where a trade name is given, the documented owner behind it is used.

| Pos | Owner | Car | Pts | Possible max | Wins | Starts | Tiebreak |
|---|---|---|---|---|---|---|---|
| 1 | Raymond Parks | #22 | 368 | 370 | 2 | 6 |  |
| 2 | Frank Christian | #7 | 364 | 365 | 2 | 5 |  |
| 3 | Petty Enterprises | #42 | 342 | 344 | 1 | 5 |  |
| 4 | Ed Hastings | #5 | 210 | 211 | 0 | 4 |  |
| 5 | Sam Rice | #2 | 200 | 201 | 0 | 3 |  |
| 6 | Buddy Elliott | #90 | 190 | 192 | 0 | 5 |  |
| 7 | Leon Chester | #50 | 127 | 129 | 0 | 3 |  |
| 8T | Dailey Moyer | #25 | 101 | 101 | 1 | 1 | Tied after all tiebreakers |
| 8T | Hubert Westmoreland | #41 | 101 | 102 | 1 | 1 | Tied after all tiebreakers |
| 8T | R. B. McIntosh | #34 | 101 | 101 | 1 | 1 | Tied after all tiebreakers |
| 11 | Grady Cole / Bruce Griffin | #47 | 90 | 90 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 12 | Bill Snowden | #16 | 90 | 90 | 0 | 3 | Best finishes countback (most 2nds, 3rds…) |
| 13 | Ed Lawrence | #47 | 81 | 81 | 0 | 2 |  |
| 14T | Julian Buesink | #4 | 80 | 81 | 0 | 1 | Tied after all tiebreakers |
| 14T | Sam Rice | #5 | 80 | 80 | 0 | 1 | Tied after all tiebreakers |
| 16 | Clyde Minter | #19 | 70 | 70 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 17 | Ken Whitney | #43 | 70 | 71 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 18 | R. B. McIntosh | #44 | 62 | 62 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 19 | Glenn Dunaway | #55 | 62 | 63 | 0 | 3 | Best finishes countback (most 2nds, 3rds…) |
| 20T | Frank Christian | #1 | 60 | 61 | 0 | 1 | Tied after all tiebreakers |
| 20T | Herb Thomas | #92 | 60 | 60 | 0 | 1 | Tied after all tiebreakers |
| 20T | Julian Buesink | #59 | 60 | 60 | 0 | 1 | Tied after all tiebreakers |
| 23 | Frank Smith | #37 | 50 | 50 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 24 | Raymond Parks | #14 | 50 | 50 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 25T | Frank Christian | #37 | 50 | 50 | 0 | 1 | Tied after all tiebreakers |
| 25T | Julian Buesink | #21 | 50 | 51 | 0 | 1 | Tied after all tiebreakers |
| 27 | Frank Christian | #41 | 46 | 46 | 0 | 2 |  |
| 28 | Sterling Long | #31 | 40 | 40 | 0 | 1 |  |
| 29T | Al Wagoner | #3 | 30 | 30 | 0 | 1 | Tied after all tiebreakers |
| 29T | Robert Dixon | #9 | 30 | 30 | 0 | 1 | Tied after all tiebreakers |
| 29T | Slick Smith | #28 | 30 | 30 | 0 | 1 | Tied after all tiebreakers |
| 32 | Bruce Thompson | #36 | 30 | 30 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 33 | Curtis Turner | #41 | 20 | 20 | 0 | 2 |  |
| 34 | Sam Rice | #44 | 12 | 12 | 0 | 1 |  |
| 35T | Don Rogalla | #20 | 10 | 11 | 0 | 1 | Tied after all tiebreakers |
| 35T | Frank Smith | #36 | 10 | 10 | 0 | 1 | Tied after all tiebreakers |
| 35T | Jack Etheridge | #15 | 10 | 10 | 0 | 1 | Tied after all tiebreakers |
| 38 | Davis Brothers | #7 | 6 | 6 | 0 | 1 |  |
| 39 | Dailey Moyer | #15 | 5 | 6 | 0 | 3 | Best finishes countback (most 2nds, 3rds…) |
| 40 | Don Rogalla | #19 | 5 | 6 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 41T | Bob Apperson | #11 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 41T | Charles Mobley | #91 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 41T | Penny Mullis | #87 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 41T | Ted Chamberlain | #93 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 45 | Frank Christian | #71 | 0 | 0 | 0 | 3 | Best finishes countback (most 2nds, 3rds…) |
| 46 | Herb Thomas | #9 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 47 | Buddy Helms | #28 | 0 | 0 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 48T | Bishop Brothers | #52 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 48T | Buddy Helms | #29 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 48T | Ted Chamberlain | #14 | 0 | 1 | 0 | 1 | Tied after all tiebreakers |
| 51 | Bill Appleton | #6 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 52 | Raymond Lewis | #4 | 0 | 0 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 53 | David Chester | #8 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 54 | Jimmie Lewallen | #0 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 55T | Bobby Greene | #21 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 55T | Glimer Goode | #38 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 55T | Rocco Janette | #16 | 0 | 1 | 0 | 1 | Tied after all tiebreakers |
| 55T | Woodie Wilson | #12 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 59T | Ruby Flock | #17 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 59T | Skimp Hersey | #11 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 61 | Gene Horne | #47 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 62T | LaBelle Motors | #8 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 62T | Louise Smith | #94 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 62T | Pee Wee Martin | #19 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 65T | Buzzy Boehmen | #87 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 65T | Jim Paschal | #60 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 67T | B. E. Renfro | #1 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 67T | Sam Marshall | #34 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 69 | Fred Johnson | #10 | 0 | 0 | 0 | 2 | Best finishes countback (most 2nds, 3rds…) |
| 70 | George Mantooth | #88 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 71T | Benny Georgeson | #64 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 71T | Felix Wilkes | #5 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 73T | Glenn Dunaway | #35 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 73T | Pee Wee Martin | #9 | 0 | 0 | 0 | 1 | Tied after all tiebreakers |
| 75 | Herb Thomas | #93 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 76 | Sam Rice | #4 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 77 | Clarence Benton | #29 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |
| 78 | Hubert Westmoreland | #25 | 0 | 0 | 0 | 1 | Best finishes countback (most 2nds, 3rds…) |

**Not in the owners' table:** 1000 driver points were scored in cars whose owner (or number) is not documented. None of them can change either title: the leading owners' entries are fully documented, and no undocumented car shares an owner and number with them.
