import type ICAL from "ical.js";
import type { Plan } from "./api";

export const duration = 90 * 60_000;

export async function calendarConflicts(file: File, slots: string[]) {
  if (file.size > 5_000_000) throw new Error("Choose a calendar smaller than 5 MB.");
  const [{ default: ical }, { TZDate }] = await Promise.all([import("ical.js"), import("@date-fns/tz")]);
  const calendar = new ical.Component(ical.parse(await file.text()));
  const components = calendar.getAllSubcomponents("vevent");
  if (calendar.name !== "vcalendar" || !components.length) throw new Error("No calendar events found.");

  const blocked = new Set<string>();
  const cutoff = Math.max(...slots.map(Date.parse)) + duration;
  const offset = slots[0].endsWith("Z") ? "UTC" : slots[0].slice(-6);

  function instant(value: ICAL.Time, property?: ICAL.Property | null) {
    if (value.zone !== ical.Timezone.localTimezone) return value.toUnixTime() * 1000;
    // Some exports reference an IANA zone without embedding VTIMEZONE.
    // Floating and all-day events use the destination's local clock.
    const zone = property?.getParameter("tzid") || offset;
    const result = new TZDate(value.year, value.month - 1, value.day, value.hour, value.minute, value.second, String(zone));
    if (!Number.isFinite(+result)) throw new Error("Unsupported event time zone.");
    return +result;
  }

  function check(event: ICAL.Event, from: ICAL.Time, to: ICAL.Time) {
    const component = event.component;
    if (component.getFirstPropertyValue("status") === "CANCELLED" ||
        component.getFirstPropertyValue("transp") === "TRANSPARENT") return;
    const start = component.getFirstProperty("dtstart");
    const begin = instant(from, start);
    const end = instant(to, component.getFirstProperty("dtend") ?? start);
    for (const slot of slots) {
      const at = Date.parse(slot);
      if (begin < end && begin < at + duration && end > at) blocked.add(slot);
    }
  }

  const exceptions = components.filter(component => component.hasProperty("recurrence-id"));
  let remaining = 50000;
  for (const component of components) {
    const event = new ical.Event(component, { exceptions: [] });
    // A moved event can start inside the window even if its original date falls after cutoff.
    if (event.isRecurrenceException() && !component.hasProperty("dtstart")) continue;
    if (event.isRecurrenceException() || !event.isRecurring()) {
      check(event, event.startDate, event.endDate);
      continue;
    }
    for (const exception of exceptions) {
      if (exception.getFirstPropertyValue("uid") === event.uid) event.relateException(exception);
    }
    // With only RDATE, ical.js expands the list without DTSTART. Include it
    // in the same iterator so EXDATE and rescheduled instances still apply.
    if (!component.hasProperty("rrule")) {
      const dates = component.getAllProperties("rdate").flatMap(property => property.getValues());
      if (!dates.some(date => date instanceof ical.Time && date.compare(event.startDate) === 0)) {
        component.addPropertyWithValue("rdate", event.startDate);
      }
    }
    const iterator = event.iterator();
    for (let date = iterator.next(); date; date = iterator.next()) {
      if (--remaining < 0) throw new Error("Export a shorter date range.");
      if (instant(date, component.getFirstProperty("dtstart")) >= cutoff) break;
      const occurrence = event.getOccurrenceDetails(date);
      check(occurrence.item, occurrence.startDate, occurrence.endDate);
    }
  }
  return [...blocked];
}

export async function downloadBooking(plan: Plan) {
  const { default: ical } = await import("ical.js");
  const calendar = new ical.Component("vcalendar");
  calendar.updatePropertyWithValue("version", "2.0");
  calendar.updatePropertyWithValue("prodid", "-//Wingman//Sandbox//EN");
  const event = new ical.Event();
  const start = Date.parse(plan.activity.start_time);
  event.uid = plan.id + "@wingman";
  event.summary = "[Sandbox] " + plan.activity.name;
  event.location = plan.activity.city;
  event.startDate = ical.Time.fromJSDate(new Date(start), true);
  event.endDate = ical.Time.fromJSDate(new Date(start + duration), true);
  event.component.updatePropertyWithValue("dtstamp", ical.Time.fromJSDate(new Date(), true));
  event.component.updatePropertyWithValue("sequence", plan.version);
  calendar.addSubcomponent(event.component);
  const link = document.createElement("a");
  link.download = "wingman.ics";
  link.href = URL.createObjectURL(new Blob([calendar.toString() + "\r\n"], { type: "text/calendar" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
