import fs from "node:fs";
import { dayIndex, lastParts, trailingSpan } from "../js/bubble-timeline.js";

const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/timeline-one-day.json", import.meta.url)));
const fixtureDay = dayIndex(fixture.series[0].days[0].date);
if (fixtureDay == null || fixture.total !== 635) throw new Error("single-day fixture");
const fixtureKept = lastParts(fixture.series, 99);
if (fixtureKept[0].days[0].date !== "2026-11-12" || fixtureKept[0].days[0].count !== 99) {
  throw new Error(JSON.stringify(fixtureKept));
}

const day = dayIndex("2026-11-12");
const stamped = dayIndex("2026-11-12T08:15:00Z");
if (day == null || day !== stamped) throw new Error(`timestamp not parsed ${day} ${stamped}`);
if (dayIndex("12.11.2026") != null) throw new Error("German date should not parse");
if (dayIndex("") != null) throw new Error("empty date");

const oneDay = lastParts([
  { name: "A", color: "#2f6fdf", days: [{ date: "2026-11-12T00:00:00", count: 635 }] },
], 99);
const count = oneDay[0].days.reduce((sum, item) => sum + item.count, 0);
if (count !== 99 || oneDay[0].days[0].date !== "2026-11-12") throw new Error(JSON.stringify(oneDay));

const none = lastParts([{ name: "A", color: "#000", days: [] }], 10);
if (none[0].days.length) throw new Error("empty series");

const single = lastParts([{ name: "A", color: "#000", days: [{ date: "2026-11-12", count: 1 }] }], 25);
if (single[0].days[0].count !== 1) throw new Error("single part");
const pairs = Array.from({ length: 400 }, (_, index) => [index, 1]);
const wide = trailingSpan(pairs, 200);
const tight = trailingSpan(pairs, 50);
if (wide.parts !== 200 || wide.days !== 200) throw new Error(JSON.stringify(wide));
if (tight.parts !== 50 || tight.days !== 50) throw new Error(JSON.stringify(tight));
const few = trailingSpan([[0, 4], [1, 4]], 50);
if (few.parts !== 8 || few.days < 1) throw new Error(JSON.stringify(few));
console.log("bubble-days ok", day);
