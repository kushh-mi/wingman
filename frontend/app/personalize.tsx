import { useEffect, useState } from "react";
import { CalendarDays, Check, ChevronRight, Disc3, Plus, SlidersHorizontal, Upload } from "lucide-react";
import { api, type Mode, type User } from "./api";
import { calendarConflicts, duration } from "./calendar";
import { readArtists, slotsFor, type Preferences } from "./preferences";
import { day, Modal, time } from "./shared";

type EditorProps = {
  user: User;
  preferences: Preferences;
  mode: Mode;
  save: (updated: Preferences) => void;
};

function Interests({ user, preferences, save }: EditorProps) {
  const [selected, setSelected] = useState(preferences.interests ?? user.interests);
  const [input, setInput] = useState("");
  const suggestions = ["music", "food", "art", "games", "outdoors", "crafts"];
  const choices = new Set([...suggestions, ...user.interests, ...selected]);
  const value = input.trim().toLowerCase();
  const locked = !!preferences.music;
  function toggle(name: string) {
    setSelected(selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name]);
  }
  const pending = value && !selected.includes(value) ? [...selected, value] : selected;
  const interests = locked && !pending.length ? ["music"] : pending;
  return (
    <>
      <p>Choose what you’d like to do as {user.name}. Shared interests account for 40% of each pair score. The six suggested interests also match venue tags.</p>
      <div className="interest-options">
        {[...choices].map(name => {
          const active = selected.includes(name);
          const pinned = name === "music" && locked;
          return <button key={name} aria-pressed={active || pinned} disabled={pinned || (!active && selected.length >= 12)}
            onClick={() => toggle(name)}>{active || pinned ? <Check size={14} /> : <Plus size={14} />}{name}</button>;
        })}
      </div>
      <form className="entry" onSubmit={event => {
        event.preventDefault();
        setSelected(pending);
        setInput("");
      }}>
        <input placeholder="Add an interest" aria-label="Custom interest" maxLength={40} value={input}
          onChange={event => setInput(event.target.value)} />
        <button disabled={!value || pending.length > 12}>Add</button>
      </form>
      {locked && <p>Last.fm includes music while your artists are linked.</p>}
      {pending.length > 12 && <p role="alert">Choose up to 12 interests.</p>}
      <button className="primary" disabled={!interests.length || interests.length > 12}
        onClick={() => save({ ...preferences, interests })}>Update groups</button>
      <button className="text-btn" onClick={() => save({ ...preferences, interests: undefined })}>Restore demo interests</button>
    </>
  );
}

function ImportFile({ accept, label, read, busy }: {
  accept: string; label: string; read: (file: File) => void; busy: boolean;
}) {
  return <label className="upload">
    <Upload size={16} />{label}
    <input type="file" disabled={busy} accept={accept} onChange={event => {
      const file = event.target.files?.[0];
      if (file) read(file);
      event.target.value = "";
    }} />
  </label>;
}

function Music({ preferences, save }: EditorProps) {
  const [enabled, setEnabled] = useState<boolean>();
  useEffect(() => {
    const controller = new AbortController();
    api.lastfmStatus(controller.signal).then(result => setEnabled(result.data.enabled))
      .catch(() => { if (!controller.signal.aborted) setEnabled(false); });
    return () => controller.abort();
  }, []);
  const [username, setUsername] = useState("");
  const [music, setMusic] = useState(preferences.music);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file) setMusic({ source: "Listening history CSV", artists: await readArtists(file) });
      else {
        const { data } = await api.lastfm(username.trim());
        setMusic({ source: "@" + username.trim() + " · 3 months", artists: data.artists });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t read the library.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>Compare your top five artists with the group’s demo favorites. A shared artist adds up to 10 points to a pair. Music venues also get up to 10 extra points for you.</p>
      {enabled && <form className="entry" onSubmit={event => { event.preventDefault(); load(); }}>
        <input aria-label="Last.fm username" placeholder="Last.fm username" value={username} maxLength={64}
          disabled={busy} onChange={event => setUsername(event.target.value)} />
        <button disabled={busy || !username.trim()}>Look up</button>
      </form>}
      <ImportFile accept=".csv,text/csv" label="Import Last.fm CSV" read={load} busy={busy} />
      <p>One row per play with an Artist column. Only the top names go to matching.</p>
      {enabled === false && <p>Username lookup needs a Last.fm API key on this server.</p>}
      {busy && <p role="status">Reading library…</p>}
      {error && <p role="alert">{error}</p>}
      {music && <div className="artists">
        <b>{music.source}</b>
        {music.artists.map(artist => <a key={artist} href={"https://www.last.fm/music/" + encodeURIComponent(artist)}
          target="_blank" rel="noreferrer"><Disc3 size={16} />{artist}<ChevronRight size={15} /></a>)}
      </div>}
      <button className="primary" disabled={busy || !music || !!error} onClick={() => save({ ...preferences, music })}>
        Use these artists
      </button>
      {preferences.music && <button className="text-btn" onClick={() => save({ ...preferences, music: undefined })}>Remove Last.fm</button>}
    </>
  );
}

function CalendarEditor({ user, preferences, mode, save }: EditorProps) {
  const slots = slotsFor(user, mode);
  const date = slots[0].slice(0, 10);
  const trip = mode === "layover" ? user.travel_plans[0] : undefined;
  const existing = preferences[mode];
  const current = existing?.date === date ? existing : undefined;
  const [arrival, setArrival] = useState((current?.arrival ?? trip?.arrival)?.slice(11, 16));
  const [departure, setDeparture] = useState((current?.departure ?? trip?.departure)?.slice(11, 16));
  const [blocked, setBlocked] = useState(current?.blocked ?? []);
  const [imported, setImported] = useState(current?.imported ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function read(file: File) {
    setBusy(true);
    setError("");
    try {
      setBlocked(await calendarConflicts(file, slots));
      setImported(true);
    } catch {
      setError("Couldn’t read that calendar. Try a smaller .ics export with events and a supported time zone.");
    } finally {
      setBusy(false);
    }
  }
  const from = trip && trip.arrival.replace(/T\d\d:\d\d/, "T" + arrival);
  const to = trip && trip.departure.replace(/T\d\d:\d\d/, "T" + departure);
  const invalid = !!trip && (!arrival || !departure || arrival >= departure);
  return (
    <>
      <p>{day(slots[0])} · {trip?.city ?? user.city} local time</p>
      {trip && <div className="window-inputs">
        <label>Arrival<input type="time" value={arrival} onChange={e => setArrival(e.target.value)} /></label>
        <label>Departure<input type="time" value={departure} onChange={e => setDeparture(e.target.value)} /></label>
      </div>}
      <ImportFile accept=".ics,text/calendar" label={imported ? "Replace calendar" : "Import calendar (.ics)"} read={read} busy={busy} />
      <p>Export from Google, Apple or Outlook. Events stay in your browser. Matching receives your time window and blocked starts.</p>
      {error && <p role="alert">{error}</p>}
      {invalid && <p role="alert">Departure must be later on the same day.</p>}
      <div className="slots">
        <b>{imported ? "Calendar checked" : "Available starts"} · 90 min each</b>
        {slots.map(slot => {
          const outside = from && to && (Date.parse(from) > Date.parse(slot) || Date.parse(slot) + duration > Date.parse(to));
          const conflict = blocked.includes(slot);
          return <div key={slot}>
            {time(slot)}<span className={conflict || outside ? "" : "free"}>
              {conflict ? "Calendar conflict" : outside ? "Outside trip" : "Free"}
            </span>
          </div>;
        })}
      </div>
      <button className="primary" disabled={invalid || busy || !!error || (!trip && !imported)}
        onClick={() => save({ ...preferences, [mode]: { date, arrival: from, departure: to, blocked, imported } })}>
        {busy ? "Checking calendar…" : "Update availability"}
      </button>
      {existing && <button className="text-btn" onClick={() => save({ ...preferences, [mode]: undefined })}>Restore demo availability</button>}
    </>
  );
}

export function Personalize(props: EditorProps & { active: User; busy: boolean }) {
  const { active, preferences, mode, busy } = props;
  const [open, setOpen] = useState<number>();
  const calendar = preferences[mode];
  const trip = active.travel_plans[0];
  const controls = [
    { title: "Your interests", info: active.interests.join(", "), icon: SlidersHorizontal, editor: Interests },
    { title: "Last.fm", info: preferences.music?.artists.join(", ") ?? "Add your music", icon: Disc3, editor: Music },
    { title: mode === "layover" ? "Layover calendar" : "Calendar",
      info: calendar?.imported ? (calendar.blocked.length === 1 ? "1 blocked start" : calendar.blocked.length + " blocked starts") :
        mode === "layover" ? time(trip.arrival) + " – " + time(trip.departure) : "Check for conflicts",
      icon: CalendarDays, editor: CalendarEditor },
  ];
  const control = open === undefined ? null : controls[open];
  return (
    <section className="personalize" aria-label={"Personalize " + active.name + "’s search"}>
      {controls.map(({ title, info, icon: Icon }, i) =>
        <button key={title} disabled={busy} onClick={() => setOpen(i)}>
          <Icon size={21} /><span><b>{title}</b><small>{info}</small></span><ChevronRight size={16} />
        </button>)}
      {control && <Modal title={control.title} close={() => setOpen(undefined)}>
        <div className="editor">
          <control.editor {...props} save={prefs => { setOpen(undefined); props.save(prefs); }} />
        </div>
      </Modal>}
    </section>
  );
}
