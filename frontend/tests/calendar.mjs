import assert from "node:assert/strict";
import test from "node:test";
import { calendarConflicts } from "../app/calendar.ts";

const slot = "2026-12-26T18:00:00Z";

function check(...events) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0"];
  for (const event of events) lines.push("BEGIN:VEVENT", "UID:series", ...event, "END:VEVENT");
  lines.push("END:VCALENDAR");
  return calendarConflicts(new File([lines.join("\r\n")], "events.ics"), [slot]);
}

test("a future occurrence rescheduled into the requested window blocks the slot", async () => {
  const series = ["DTSTART:20261219T180000Z", "DTEND:20261219T190000Z", "RRULE:FREQ=WEEKLY;INTERVAL=2"];
  const moved = ["RECURRENCE-ID:20270102T180000Z", "DTSTART:20261226T180000Z", "DTEND:20261226T190000Z"];
  assert.deepEqual(await check(series, moved), [slot]);
  assert.deepEqual(await check(series, [...moved, "STATUS:CANCELLED"]), []);
});

test("a date list includes the first event unless explicitly excluded", async () => {
  const series = ["DTSTART:20261226T180000Z", "DTEND:20261226T190000Z", "RDATE:20270102T180000Z"];
  assert.deepEqual(await check(series), [slot]);
  assert.deepEqual(await check([...series, "EXDATE:20261226T180000Z"]), []);
  assert.deepEqual(await check([...series, "RDATE:20261226T180000Z", "EXDATE:20261226T180000Z"]), []);
});
