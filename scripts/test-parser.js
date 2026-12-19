import { parseScorecardText } from "../server/parser.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const five = parseScorecardText(`
5-STAND SCORECARD
Date: 10/12/2025
Course: Oak Ridge Clays
City: Tulsa
Station 1: 5 birds
Station 2: 5 birds
Station 3: 5 birds
Station 4: 5 birds
Station 5: 5 birds
`);
assert(five.format === "five_stand", "5-stand format");
assert(five.stations.length === 5, "5 stations");
assert(five.total_birds === 25, "25 birds");
assert(five.date === "2025-10-12", "date");
assert(/Oak Ridge/i.test(five.course_name || ""), "course");

const sporting = parseScorecardText(`
SPORTING CLAYS
DATE 2024-09-14
COURSE: Redbud Range
CITY: Edmond
STA BIRDS HITS
1 4 3
2 6 5
3 5 4
4 8 6
5 4 4
6 7 5
7 6 6
8 5 3
9 8 7
10 7 5
11 6 4
12 8 6
13 5 5
14 6 4
15 15 12
TOTAL 100 79
`, { completed: true });
assert(sporting.stations.length === 15, `15 stations, got ${sporting.stations.length}`);
assert(sporting.total_birds === 100, `100 birds, got ${sporting.total_birds}`);
assert(sporting.shooter_hits[0][0] === 3, "station 1 hits");
assert(sporting.date === "2024-09-14", "sporting date");

console.log("parser tests passed");
console.log(JSON.stringify({ five: five.stations, sportingCount: sporting.stations.length, birds: sporting.total_birds }, null, 2));
