import { useState } from "react";
import {
  ArrowRight, CalendarDays, Check, CircleCheck, LoaderCircle, MapPin, Play, RefreshCcw, Wallet,
} from "lucide-react";
import type { Booking, Disruption, Plan, Proposal, User } from "./api";
import { day, Modal, percent, Portrait, price, time, venuePhoto } from "./shared";
import { downloadBooking } from "./calendar";

type PlanProps = {
  members: User[];
  users: User[];
  proposal: Proposal;
  previousPlan?: Plan;
  booking?: Booking;
  disruption?: Disruption;
  busy: boolean;
  approve: (id: string) => void;
  book: () => void;
  replan: (change: Disruption) => void;
  restart: () => void;
  replay: () => void;
};

function Changes({ before, after, users }: { before: Plan; after: Plan; users: User[] }) {
  function changedParticipants(from: Plan, to: Plan) {
    return from.member_ids.filter(id => !to.member_ids.includes(id))
      .map(id => users.find(user => user.id === id)?.name ?? id).join(", ");
  }
  const departing = changedParticipants(before, after);
  const joining = changedParticipants(after, before);
  const rows = [
    ["Activity", (plan: Plan) => plan.activity.name],
    ["Local time", (plan: Plan) => day(plan.activity.start_time) + " · " + time(plan.activity.start_time)],
    ["Per person", (plan: Plan) => price(plan.activity.cost_per_person, plan.activity.currency)],
    ["Group fit", (plan: Plan) => percent(plan.group_score)],
    ["Approvals", (plan: Plan) => plan.member_ids.filter(id => plan.approvals[id]).length + "/" + plan.member_ids.length],
  ] as const;
  return (
    <section className="panel changes">
      <table>
        <caption>What changed</caption>
        <thead>
          <tr><th scope="col">Plan</th><th scope="col">Before · v{before.version}</th><th scope="col">After · v{after.version}</th></tr>
        </thead>
        <tbody>
          {(departing || joining) && (
            <tr><th scope="row">Participant</th><td>{departing || "—"}</td><td className="changed">{joining || "—"}</td></tr>
          )}
          {rows.map(([label, value]) => (
            <tr key={label}><th scope="row">{label}</th><td>{value(before)}</td>
              <td className={value(before) !== value(after) ? "changed" : ""}>{value(after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Confirmations({ plan, booking, members }: { plan: Plan; booking: Booking; members: User[] }) {
  const { activity } = plan;
  return (
    <section className="confirmed" aria-label="Sandbox confirmations">
      <div className="panel confirmation-banner" role="status">
        <img src={venuePhoto(activity)} alt="" />
        <div>
          <h2><CircleCheck size={23} /> Sandbox booking confirmed</h2>
          <p>All {members.length} participants approved plan v{plan.version}. Invitations are ready to download.</p>
        </div>
      </div>
      <div className="tickets">
        {members.map(user => (
          <article className="panel ticket" key={user.id}>
            <div className="flex items-center gap-3">
              <span className="avatar"><Portrait user={user} /></span>
              <div><h3>{user.name}, you’re booked!</h3><p>Sandbox confirmation</p></div>
            </div>
            <b>{activity.name} · {activity.city}</b>
            <p>{activity.description}</p>
            <p>{day(activity.start_time)} · {time(activity.start_time)} local · {price(activity.cost_per_person, activity.currency)} per person</p>
            <p className="reference">Reservation <code>{booking.reservation_id}</code></p>
            <button className="export-booking" onClick={() => downloadBooking(plan)}
              aria-label={`Download calendar invitation for ${user.name} (.ics)`}>
              <CalendarDays size={16} /> Calendar invitation (.ics)
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

export function PlanView({ members, users, proposal, previousPlan, booking, disruption, busy, approve, book, replan, restart, replay }: PlanProps) {
  const [editing, setEditing] = useState(false);
  const { plan, negotiation_log: votes } = proposal;
  const { activity, approvals } = plan;
  const count = members.filter(member => approvals[member.id]).length;
  const rounds = Math.ceil(votes.length / members.length);
  const change = (request: Disruption) => {
    setEditing(false);
    replan(request);
  };

  const editor = editing && (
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
  );

  if (booking) {
    return (
      <>
        <Confirmations booking={booking} plan={plan} members={members} />
        <div className="booking-actions">
          {rounds > 0 && <button className="text-btn" onClick={replay}><Play size={15} /> Replay negotiation</button>}
          <button className="text-btn" onClick={() => setEditing(true)}>Replan</button>
          <button className="text-btn" onClick={restart}>Start over</button>
        </div>
        {editor}
      </>
    );
  }

  return (
    <div className="workspace plan">
      {previousPlan && !disruption && <Changes before={previousPlan} after={plan} users={users} />}
      <div>
        <section className="panel venue">
          <img src={venuePhoto(activity)} alt={activity.name} />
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
            {rounds > 0 && !disruption && (
              <button className="replay-link" disabled={busy} onClick={replay}>
                <Play size={15} /> Replay negotiation · {rounds} {rounds === 1 ? "round" : "rounds"}
              </button>
            )}
          </div>
        </section>
      </div>
      <section className="panel approvals">
        <div className="flex justify-between items-center">
          <h2>Group approvals</h2>
          <span className="version">Plan v{plan.version}</span>
        </div>
        <p>{disruption ? "This plan is no longer valid." : previousPlan ?
          "The new plan needs four fresh approvals." : "All four agents agreed. Approve as each participant to book."}</p>
        {members.map(user => (
          <div key={user.id} className="agent">
            <span className="avatar"><Portrait user={user} /></span>
            <div>
              <b>{user.name}</b>
              <p>{percent(plan.individual_scores[user.id])} activity fit</p>
            </div>
            <button disabled={busy || !!disruption} aria-pressed={approvals[user.id]}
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
        ) : (
          <button className="primary" disabled={busy || count !== members.length} onClick={book}>
            {count === members.length ? <>Book in sandbox <ArrowRight size={17} /></> :
              `Book in sandbox · ${count}/${members.length} approved`}
            {busy && <LoaderCircle size={17} className="animate-spin" />}
          </button>
        )}
        <div className="flex items-center justify-center gap-6">
          {!disruption && <button className="text-btn" disabled={busy} onClick={() => setEditing(true)}>Replan</button>}
          <button className="text-btn" disabled={busy} onClick={restart}>Back to groups</button>
        </div>
      </section>
      {editor}
    </div>
  );
}
