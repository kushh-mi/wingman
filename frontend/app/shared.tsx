import { useEffect, useRef, type ReactNode } from "react";
import { Check, ChevronDown, Cpu, Heart, MapPin, Plane, UsersRound, X } from "lucide-react";
import type { Activity, Metrics, Mode, User } from "./api";

export function venuePhoto(activity: Activity) {
  return "/" + activity.name.toLowerCase().replaceAll(" ", "-") + ".webp";
}

export const percent = (value: number) => Math.round(value * 100) + "%";

export function price(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

// Display the venue's wall time, irrespective of the viewer's time zone.
export function day(iso: string) {
  return new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
  });
}

export function time(iso: string) {
  const hour = Number(iso.slice(11, 13));
  const minutes = iso.slice(14, 16);
  return `${hour % 12 || 12}${minutes === "00" ? "" : ":" + minutes} ${hour < 12 ? "AM" : "PM"}`;
}

export function Portrait({ user }: { user: User }) {
  if (!/^u(0|1|2)[1-9]$/.test(user.id)) return <span className="initial">{user.name[0]}</span>;
  return <img src={`/${user.id}.webp`} alt="" draggable={false} />;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}
      onClick={e => { if (e.target === ref.current) close(); }}>
      <div className="modal-inner">
        <div className="flex items-center justify-between gap-4 mb-5">
          <h2>{title}</h2>
          <button className="circle" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type HeaderProps = {
  mode: Mode;
  city: string;
  cities: string[];
  user?: User;
  busy: boolean;
  switchMode: (mode: Mode) => void;
  setCity: (city: string) => void;
  changePair: () => void;
};

export function Header({ mode, city, cities, user, busy, switchMode, setCity, changePair }: HeaderProps) {
  return (
    <header>
      <div className="wrap topbar">
        <div className="brand">
          <span className="wing"><Heart fill="currentColor" strokeWidth={1} size={30} /></span>
          wingman
        </div>
        <nav aria-label="Mode">
          {(["wingman", "layover"] as const).map(value =>
            <button key={value} aria-pressed={mode === value} disabled={busy} onClick={() => switchMode(value)}>
              {value === "wingman" ? <UsersRound size={18} /> : <Plane size={18} />}{value}
            </button>
          )}
        </nav>
        <div className="account flex items-center">
          <label className="city">
            <MapPin size={17} /> {city} <ChevronDown size={15} />
            <select aria-label="City" disabled={busy} value={city} onChange={e => setCity(e.target.value)}>
              {cities.map(place => <option key={place}>{place}</option>)}
            </select>
          </label>
          <button className="avatar" aria-label="Change pairing" disabled={busy} onClick={changePair}>
            {user && <Portrait user={user} />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function Progress({ step }: { step: number }) {
  return (
    <ol className="steps" aria-label="Progress">
      {["Group", "Plan", "Booking"].map((name, i) =>
        <li key={name} className={step >= i ? "reached" : ""} aria-current={i === step ? "step" : undefined}>
          <span>{i < step ? <Check size={14} strokeWidth={3} /> : i + 1}</span>{name}
        </li>
      )}
    </ol>
  );
}

export function Source({ metrics, agents, unit }: { metrics?: Metrics; agents: string | null; unit: string }) {
  return (
    <footer>
      {agents && <span className="source">{agents === "fixture" ? "Fixture mode" : agents === "claude" ? "Claude agents" : agents}</span>}
      {metrics && <span className="flex items-center gap-1.5">
        <Cpu size={14} /> {metrics.execution_mode === "modal" ? "Modal" : "Local"} scoring
        <span>·</span>{metrics.tasks_completed} {unit}<span>·</span>{metrics.execution_ms} ms
      </span>}
    </footer>
  );
}
