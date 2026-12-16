import { useState } from "react";
import {
  ArrowRight, CalendarDays, Check, ChevronDown, CircleCheck, LoaderCircle, MapPin, RefreshCcw, Wallet,
} from "lucide-react";
import type { Booking, Disruption, Proposal, User } from "./api";
import { day, Modal, percent, Portrait, price, time } from "./shared";
import { downloadBooking } from "./calendar";

type PlanProps = {
  members: User[];
  proposal: Proposal;
  booking?: Booking;
  disruption?: Disruption;
  busy: boolean;
  approve: (id: string) => void;
  book: () => void;
  replan: (change: Disruption) => void;
  restart: () => void;
};

function NegotiationLog({ members, votes }: { members: User[]; votes: Proposal["negotiation_log"] }) {
  const rounds = Math.ceil(votes.length / members.length);
  return (
    <details className="panel log" open>
      <summary>Negotiation log <span>{rounds} {rounds === 1 ? "round" : "rounds"}</span><ChevronDown size={18} /></summary>
      {Array.from({ length: rounds }, (_, round) => (
        <section key={round}>
          <h3>Round {round + 1}</h3>
          <div className="ballot">
            {votes.slice(round * members.length, (round + 1) * members.length).map(vote => {
              const user = members.find(u => u.id === vote.agent_id)!;
              return (
                <article key={user.id} className="vote">
                  <div className="flex items-center gap-2">
                    <span className="avatar"><Portrait user={user} /></span>
                    <b>{user.name}’s agent</b>
                  </div>
                  <div className="my-2">
                    <b className={vote.decision}>{vote.decision}</b>
                    {vote.proposal && <span> · {vote.proposal.name}</span>}
                  </div>
                  <p>{vote.reason}</p>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </details>
  );
}

export function PlanView({ members, proposal, booking, disruption, busy, approve, book, replan, restart }: PlanProps) {
  const [editing, setEditing] = useState(false);
  const { plan, negotiation_log: votes } = proposal;
  const { activity, approvals } = plan;
  const count = members.filter(member => approvals[member.id]).length;
  const photo = activity.name.toLowerCase().replaceAll(" ", "-");
  const change = (request: Disruption) => {
    setEditing(false);
    replan(request);
  };

  return (
    <div className="workspace plan">
      <div>
        <section className="panel venue">
          <img src={`/${photo}.webp`} alt={activity.name} />
          <div className="venue-body">
            <div className="flex items-center justify-between gap-3">
              <h2>{activity.name}</h2>
              <b className="fit-chip">{percent(plan.group_score)} group fit</b>
            </div>
            <p>{activity.description}</p>
            <ul>
              <li><CalendarDays />{day(activity.start_time)} · {time(activity.start_time)}</li>
              <li><MapPin />{activity.city}</li>
              <li><Wallet />{price(activity.cost_per_person, activity.currency)} per person</li>
            </ul>
          </div>
        </section>
      </div>
      <section className="panel approvals">
        <div className="flex justify-between items-center">
          <h2>Group approvals</h2>
          <span className="version">Plan v{plan.version}</span>
        </div>
        <p>{disruption ? "This plan has changed. A new vote is required." : booking ?
          "Everyone approved this version." : "All four agents agreed. Approve as each participant to book."}</p>
        {members.map(user => (
          <div key={user.id} className="agent">
            <span className="avatar"><Portrait user={user} /></span>
            <div>
              <b>{user.name}</b>
              <p>{percent(plan.individual_scores[user.id])} activity fit</p>
            </div>
            <button disabled={busy || !!booking || !!disruption} aria-pressed={approvals[user.id]}
              aria-label={`${approvals[user.id] ? "Revoke approval" : "Approve"} as ${user.name}`}
              onClick={() => approve(user.id)}>
              {approvals[user.id] ? <><Check size={15} />Approved</> : "Approve"}
            </button>
          </div>
        ))}
        {disruption ? (
          <button className="primary" disabled={busy} onClick={() => replan(disruption)}>
            {busy ? "Replanning…" : "Retry replanning"} <RefreshCcw size={17} className={busy ? "animate-spin" : ""} />
          </button>
        ) : booking ? (
          <div className="receipt" role="status">
            <b><CircleCheck size={19} />{booking.booking_mode} booking · {booking.status}</b>
            <code>{booking.reservation_id}</code>
            <button className="export-booking" onClick={() => downloadBooking(plan)}>
              <CalendarDays size={16} /> Add to calendar (.ics)
            </button>
          </div>
        ) : (
          <button className="primary" disabled={busy || count !== members.length} onClick={book}>
            {count === members.length ? <>Book in sandbox <ArrowRight size={17} /></> :
              `Book in sandbox · ${count}/${members.length} approved`}
            {busy && <LoaderCircle size={17} className="animate-spin" />}
          </button>
        )}
        <div className="flex items-center justify-center gap-6">
          {!disruption && <button className="text-btn" disabled={busy} onClick={() => setEditing(true)}>Replan</button>}
          <button className="text-btn" disabled={busy} onClick={restart}>{booking ? "Start over" : "Back to groups"}</button>
        </div>
      </section>
      <NegotiationLog key={plan.version} members={members} votes={votes} />
      {editing && (
        <Modal title="What changed?" close={() => setEditing(false)}>
          <p>A new plan will replace this version and require four fresh approvals.</p>
          <button className="choice mt-4" onClick={() => change({ disruption: "venue_cancelled" })}>
            The venue canceled <ArrowRight size={16} />
          </button>
          {members.map(user => <button className="choice" key={user.id}
            onClick={() => change({ disruption: "participant_withdrawn", user_id: user.id })}>
            {user.name} can’t make it <ArrowRight size={16} />
          </button>)}
        </Modal>
      )}
    </div>
  );
}
