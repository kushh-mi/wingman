import type { Mode, User } from "./api";

export type Calendar = {
  date: string;
  arrival?: string;
  departure?: string;
  blocked: string[];
  imported: boolean;
};

export type Preferences = {
  interests?: string[];
  music?: { source: string; artists: string[] };
  wingman?: Calendar;
  layover?: Calendar;
};

export function slotsFor(user: User, mode: Mode) {
  const trip = user.travel_plans[0];
  return user.availability.filter(slot => (slot.slice(0, 10) === trip?.arrival.slice(0, 10)) === (mode === "layover"));
}

export function currentPreferences(user: User, all: Record<string, Preferences> | undefined, mode: Mode) {
  const prefs = all?.[user.id] ?? {};
  if (prefs[mode] && !slotsFor(user, mode)[0]?.startsWith(prefs[mode].date)) {
    return { ...prefs, [mode]: undefined };
  }
  return prefs;
}

export function personalize(user: User, prefs: Preferences, mode: Mode): User {
  const interests = new Set(prefs.interests ?? user.interests);
  if (prefs.music) interests.add("music");
  const artists = prefs.music?.artists ?? (interests.has("music") ? user.favorite_artists : []);
  const calendar = prefs[mode];
  const trip = user.travel_plans[0];
  return {
    ...user, interests: [...interests], favorite_artists: artists,
    availability: user.availability.filter(slot => !calendar?.blocked.includes(slot)),
    travel_plans: calendar?.arrival && calendar.departure && trip?.arrival.startsWith(calendar.date)
      ? [{ ...trip, arrival: calendar.arrival, departure: calendar.departure }] : user.travel_plans,
  };
}

export function searchPreferences(user: User, prefs: Preferences, mode: Mode) {
  const calendar = prefs[mode];
  if (!prefs.interests && !prefs.music && !calendar) return;
  const trip = mode === "layover" && calendar?.arrival ? user.travel_plans[0] : undefined;
  return {
    // The API adds the linked music interest separately from the twelve manual choices.
    interests: prefs.interests ?? user.interests,
    artists: prefs.music?.artists,
    blocked_slots: calendar?.blocked,
    arrival: trip?.arrival,
    departure: trip?.departure,
  };
}

export function sharedArtists(a: User, b: User) {
  const known = new Set(b.favorite_artists.map(name => name.toLowerCase()));
  return a.favorite_artists.filter(name => known.has(name.toLowerCase()));
}

export async function readArtists(file: File) {
  if (file.size > 20_000_000) throw new Error("Choose a CSV smaller than 20 MB.");
  const { default: Papa } = await import("papaparse");
  const { data, errors } = Papa.parse<string[]>(await file.text(), { skipEmptyLines: "greedy", delimiter: "," });
  if (!data.length || errors.length) throw new Error("Choose a valid Last.fm CSV.");
  let index = data[0].findIndex(value => /^(artist|artist[ _-]?name)$/i.test(value.trim()));
  if (index >= 0) data.shift();
  else if (data[0].length >= 4 && Number.isFinite(Date.parse(data[0][3]))) index = 0;
  else throw new Error("Use a CSV with an Artist column or an artist, album, track and date per row.");
  const counts = new Map<string, { name: string; count: number }>();
  for (const row of data) {
    const name = row[index]?.trim();
    if (!name || name.length > 120) continue;
    const key = name.toLowerCase();
    const artist = counts.get(key) ?? { name, count: 0 };
    artist.count++;
    counts.set(key, artist);
  }
  if (!counts.size) throw new Error("This CSV has no artist names.");
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 5).map(a => a.name);
}
