import { useState } from "react";
import {
  ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Expand, Heart, LoaderCircle,
  Plane, Sparkles, UsersRound, Wallet, type LucideIcon,
} from "lucide-react";
import type { Group, Mode, User } from "./api";
import { day, Modal, percent, Portrait, price, time } from "./shared";
import { sharedArtists } from "./preferences";
import { duration } from "./calendar";

const relations: Record<string, { icon: LucideIcon; label: string }> = {
  match: { icon: Heart, label: "Match" },
  friend: { icon: UsersRound, label: "Friends" },
  introduction: { icon: Sparkles, label: "New intro" },
};

function Connection({ type, position }: { type: string; position: string }) {
  const { icon: Icon, label } = relations[type] || relations.introduction;
  return (
    <div className={`edge ${position} ${type}`}>
      <span><Icon size={15} fill={type === "match" ? "currentColor" : "none"} />{label}</span>
    </div>
  );
}

function GroupMap({ members, group, showScores }: { members: User[]; group: Group; showScores: () => void }) {
  const [selected, setSelected] = useState<User | null>(null);
  const [first, second, a, b] = members;
  const ordered = first.friends.includes(a.id) ? members : [first, second, b, a];
  const relation = (i: number, j: number) => group.pairing_scores.find(pair =>
    [pair.user_a, pair.user_b].includes(ordered[i].id) &&
    [pair.user_a, pair.user_b].includes(ordered[j].id)
  )?.connection_type ?? "introduction";

  return (
    <section className="map" aria-label="Group connections">
      <button className="expand circle" aria-label="View all pair scores" title="View all pair scores"
        onClick={showScores}><Expand size={17} /></button>
      <div className="constellation">
        <Connection type={relation(0, 1)} position="top" />
        <Connection type={relation(2, 3)} position="bottom" />
        <Connection type={relation(0, 2)} position="left" />
        <Connection type={relation(1, 3)} position="right" />
        <div className="doodle" aria-hidden="true">
          <Heart size={54} strokeWidth={1.7} fill="currentColor" />
          <i /><i /><i />
        </div>
        {ordered.map((user, i) =>
          <button key={user.id} className={`photo photo-${i}`} onClick={() => setSelected(user)}>
            <Portrait user={user} />
            {i === 0 && <span className="you">You</span>}
            <span className="caption">{user.name}<span>, {user.age}</span></span>
          </button>
        )}
      </div>
      {selected && (
        <Modal title={`${selected.name}, ${selected.age}`} close={() => setSelected(null)}>
          <div className="profile">
            <Portrait user={selected} />
            <div>
              <b>{selected.city}</b>
              <p>Budget up to {price(selected.budget, selected.city === "London" ? "GBP" : "USD")}</p>
              <div className="chips">{selected.interests.map(interest => <span key={interest}>{interest}</span>)}</div>
              {selected.favorite_artists.length > 0 && <p className="mt-2">Listens to {selected.favorite_artists.join(", ")}</p>}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Timeline({ members, city }: { members: User[]; city: string }) {
  const trips = members.map(user => user.travel_plans.find(trip => trip.city === city)!);
  const arrivals = trips.map(t => Date.parse(t.arrival));
  const departures = trips.map(t => Date.parse(t.departure));
  const start = Math.min(...arrivals);
  const end = Math.max(...departures);
  const latest = Math.max(...arrivals);
  const earliest = Math.min(...departures);
  const position = (at: number) => (at - start) / (end - start) * 100 + "%";
  const overlapStart = trips[arrivals.indexOf(latest)].arrival;
  const overlapEnd = trips[departures.indexOf(earliest)].departure;

  return (
    <section className="timeline panel">
      <div className="flex justify-between items-center">
        <h2>Travel windows</h2><Plane size={24} />
      </div>
      <p>{city} · {day(overlapStart)} · Local time</p>
      <div className="tracks">
        <div className="overlap" style={{ left: position(latest), right: `calc(100% - ${position(earliest)})` }} />
        {members.map((user, i) =>
          <div className="track" key={user.id}>
            <div className="traveler"><span className="avatar"><Portrait user={user} /></span>{user.name}</div>
            <span className="track-time">{time(trips[i].arrival)} – {time(trips[i].departure)}</span>
            <div className="bar" style={{ left: position(arrivals[i]), right: `calc(100% - ${position(departures[i])})` }} />
          </div>
        )}
      </div>
      <div className="overlap-key"><span />Everyone in town · {time(overlapStart)} – {time(overlapEnd)}</div>
    </section>
  );
}

function Availability({ members, mode, city }: { members: User[]; mode: Mode; city: string }) {
  const slots = members[0].availability.filter(slot => {
    const start = Date.parse(slot);
    const end = start + duration;
    if (start <= Date.now()) return false;
    return members.every(user => {
      if (!user.availability.includes(slot)) return false;
      if (mode === "wingman") {
        // The demo inventory lists local dates and travel dates in one calendar.
        return !user.travel_plans.some(trip =>
          trip.arrival.slice(0, 10) <= slot.slice(0, 10) && slot.slice(0, 10) <= trip.departure.slice(0, 10)
        );
      }
      return user.travel_plans.some(trip =>
        trip.city === city && Date.parse(trip.arrival) <= start && end <= Date.parse(trip.departure)
      );
    });
  });
  if (!slots.length) return <>Shared availability confirmed</>;
  return <>{day(slots[0])} · {slots.map(time).join(", ")}</>;
}

type GroupProps = {
  members: User[];
  groups: Group[];
  index: number;
  city: string;
  mode: Mode;
  busy: boolean;
  choose: (index: number) => void;
  negotiate: () => void;
  changePair: () => void;
};

export function GroupView({ members, groups, index, city, mode, busy, choose, negotiate, changePair }: GroupProps) {
  const [scores, setScores] = useState(false);
  const group = groups[index];
  const artists = members.slice(1).flatMap(other => sharedArtists(members[0], other).map(artist =>
    `${other.name} also listens to ${artist}`
  ));
  const interests = [...new Set(members.flatMap(user => user.interests))];
  const count = (interest: string) => members.filter(user => user.interests.includes(interest)).length;
  const shared = interests.filter(i => count(i) > 1).sort((a, b) => count(b) - count(a)).slice(0, 4);
  const compatibility = percent(group.compatibility_score);

  return (
    <div className="workspace">
      {mode === "wingman" ? <GroupMap key={group.id} members={members} group={group} showScores={() => setScores(true)} /> :
        <Timeline members={members} city={city} />}
      <section className="summary panel">
        <div className="pager">
          <div>Group {index + 1} <span>of {groups.length}</span></div>
          <div className="flex gap-2">
            {[-1, 1].map(move =>
              <button key={move} className="circle" aria-label={move === -1 ? "Previous group" : "Next group"}
                disabled={busy || groups.length < 2}
                onClick={() => choose((index + move + groups.length) % groups.length)}>
                {move === -1 ? <ChevronLeft size={19} /> : <ChevronRight size={19} />}
              </button>
            )}
          </div>
        </div>
        <div className="fit">
          <div className="fit-ring" style={{ background: `conic-gradient(var(--red) ${compatibility}, #f8e9e6 0)` }}>
            <span>{compatibility}</span>
          </div>
          <div>
            <h2>Group compatibility</h2>
            <p>{mode === "wingman" ? `${members[0].name} and ${members[1].name} matched. Each brings a friend.` : group.explanation}</p>
            <button className="score-link" onClick={() => setScores(true)}>How we scored this group</button>
          </div>
        </div>
        <div className="facts">
          <div>
            <span className="fact-icon violet"><Sparkles size={20} /></span>
            <div><b>Shared interests</b>
              <div className="chips">{shared.map(i => <span key={i}>{i}</span>)}</div>
              {artists.length > 0 && <p>{artists[0]}.</p>}
            </div>
          </div>
          <div>
            <span className="fact-icon orange"><CalendarDays size={20} /></span>
            <div><b>Mutual availability</b><p><Availability members={members} mode={mode} city={city} /></p></div>
          </div>
          <div>
            <span className="fact-icon green"><Wallet size={20} /></span>
            <div><b>Group budget</b><p>Up to {price(Math.min(...members.map(u => u.budget)), city === "London" ? "GBP" : "USD")} per person</p></div>
          </div>
        </div>
        <button className="primary" disabled={busy} onClick={negotiate}>
          {busy ? <><LoaderCircle className="animate-spin" size={19} />Agents negotiating…</> :
            <>Let agents plan <ArrowRight size={19} /></>}
        </button>
        <button className="text-btn" onClick={changePair} disabled={busy}>{mode === "wingman" ? "Change match" : "Change travelers"}</button>
      </section>
      {scores && <Modal title="Group compatibility" close={() => setScores(false)}>
        <p>Each pair gets 45% for their connection, 40% for overlapping interests and 15% for similar budgets. A shared artist adds up to 10 points.</p>
        <div className="my-4">
          {group.pairing_scores.map(pair => {
            const a = members.find(user => user.id === pair.user_a)!;
            const b = members.find(user => user.id === pair.user_b)!;
            const shared = a.interests.filter(item => b.interests.includes(item));
            const artists = sharedArtists(a, b);
            return <div className="score-row" key={a.id + b.id}>
              <div>
                <b>{a.name} &amp; {b.name}</b>
                <p>{pair.connection_type} · {shared.join(", ") || "No shared interests"}</p>
                {artists.length > 0 && <p>Both listen to {artists.join(", ")}</p>}
              </div>
              <strong>{percent(pair.score)}</strong>
            </div>;
          })}
        </div>
        <p>We average each person’s three pair scores. The group score combines 60% of the average across people with 40% of the lowest personal average.</p>
      </Modal>}
    </div>
  );
}
