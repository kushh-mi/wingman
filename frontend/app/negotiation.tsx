import { useEffect, useState } from "react";
import { ArrowRight, Check, CircleCheck, Network, Pause, Play, Repeat2, X } from "lucide-react";
import type { Activity, Decision, Proposal, User } from "./api";
import { Portrait, price, time, venuePhoto } from "./shared";

type Props = {
  members: User[];
  proposal: Proposal;
  agents: string | null;
  booked: boolean;
  close: () => void;
};

// The coordinator counts votes by activity ID. A rejection names the
// activity under discussion but contributes no vote to it.
function tally(votes: Decision[]) {
  const options = new Map<string, { activity: Activity; count: number }>();
  for (const vote of votes) {
    const activity = vote.proposal;
    if (!activity) continue;
    const option = options.get(activity.id) ?? { activity, count: 0 };
    if (vote.decision !== "reject") option.count++;
    options.set(activity.id, option);
  }
  return [...options.values()].sort((a, b) => b.count - a.count);
}

function messages(votes: Decision[], previous: Decision[], members: User[]) {
  const replies: { vote: Decision; speakers: User[]; changedFrom?: Activity }[] = [];
  for (const vote of votes) {
    const speaker = members.find(member => member.id === vote.agent_id)!;
    const prior = previous.find(item => item.agent_id === vote.agent_id);
    const changedFrom = prior && prior.decision !== "reject" && vote.decision !== "reject" &&
      vote.proposal && prior.proposal?.id !== vote.proposal.id ? prior.proposal : undefined;
    // Fixture agents often return identical replies. Keep every speaker visible.
    const same = replies.find(reply => reply.vote.reason === vote.reason &&
      reply.vote.decision === vote.decision && reply.vote.proposal?.id === vote.proposal?.id &&
      reply.changedFrom?.id === changedFrom?.id);
    if (same) same.speakers.push(speaker);
    else replies.push({ vote, speakers: [speaker], changedFrom });
  }
  return replies;
}

const names = new Intl.ListFormat("en", { type: "conjunction" });
const decisions = {
  accept: { Icon: Check, label: "Accept" },
  counteroffer: { Icon: Repeat2, label: "Counteroffer" },
  reject: { Icon: X, label: "Reject" },
};

export function Negotiation({ members, proposal, agents, booked, close }: Props) {
  const { negotiation_log: log, plan } = proposal;
  const rounds = Math.ceil(log.length / members.length);
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const last = round === rounds - 1;
  const start = round * members.length;
  const votes = log.slice(start, start + members.length).map(vote =>
    last && vote.decision === "accept" && !vote.proposal ? { ...vote, proposal: plan.activity } : vote);
  const previous = log.slice(Math.max(0, start - members.length), start);
  const replies = messages(votes, previous, members);
  const options = tally(votes);
  const shared = tally(previous).filter(option => option.count > 0);
  const fixture = agents === "fixture" || log.some(vote => vote.reason.startsWith("[Fixture]"));
  const current = votes.find(vote => vote.decision !== "counteroffer" && vote.proposal)?.proposal;

  useEffect(() => {
    if (last || !playing) return;
    const timer = window.setTimeout(() => setRound(index => index + 1), 6500);
    return () => window.clearTimeout(timer);
  }, [round, playing, last]);

  return (
    <section className="panel negotiation" aria-label="Agent negotiation replay">
      <div className="playback">
        <div className="rounds" role="group" aria-label="Negotiation rounds">
          {Array.from({ length: rounds }, (_, index) => (
            <button key={index} aria-pressed={index === round} onClick={() => {
              setRound(index);
              setPlaying(false);
            }}>Round {index + 1}</button>
          ))}
        </div>
        {!last && <button className="circle" aria-label={playing ? "Pause replay" : "Play replay"}
          onClick={() => setPlaying(!playing)}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>}
        <span className="playback-label">
          {fixture ? "Fixture agents" : agents === "claude" ? "Claude agents" : "Agents"} · Replay
        </span>
        <button className="review-shortcut" onClick={close}>
          {booked ? "Booking" : "View plan"} <ArrowRight size={16} />
        </button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div key={round} className="round-body">
          <div className="thread">
            <div className="relay">
              <span className="relay-icon"><Network size={19} /></span>
              <div>
                <b>Coordinator</b>
                {previous.length > 0 && <p>Round {round} tally shared with all {members.length} agents
                  {" · "}{shared.length ? shared.map(({ activity, count }) =>
                    `${activity.name} (${count})`).join(", ") : "No votes in favor"}</p>}
                <p>{current ? <>Up for a vote · <strong>{current.name}</strong> at {time(current.start_time)}</> :
                  "The agents compare activity options."}</p>
              </div>
            </div>
            {replies.map(({ vote, speakers, changedFrom }) => {
              const { Icon, label } = decisions[vote.decision];
              return (
                <article className={`reply ${vote.decision}`} key={vote.agent_id}>
                  <div className="speakers">
                    {speakers.map(user => <span key={user.id} className="avatar"><Portrait user={user} /></span>)}
                  </div>
                  <div className="bubble">
                    <b>{names.format(speakers.map(user => user.name))}’s {speakers.length > 1 ? "agents" : "agent"}</b>
                    <div className="decision">
                      <Icon size={16} /> {label}{vote.proposal && <> · {vote.proposal.name}</>}
                      {changedFrom && <span>Switched from {changedFrom.name}</span>}
                    </div>
                    <p>{vote.reason.replace(/^\[Fixture\]\s*/, "")}</p>
                  </div>
                </article>
              );
            })}
          </div>
          <aside className="tally">
            <h2>{last ? "Agents agree" : "Round " + (round + 1) + " votes"}</h2>
            {options.map(({ activity, count }) => (
              <div key={activity.id} className="candidate">
                <img src={venuePhoto(activity)} alt="" />
                <div>
                  <div className="flex justify-between gap-2">
                    <b>{activity.name}</b><b>{count}/{members.length}</b>
                  </div>
                  <p>{time(activity.start_time)} · {price(activity.cost_per_person, activity.currency)} each</p>
                  <div className="vote-track"><div style={{ width: `${100 * count / members.length}%` }} /></div>
                </div>
              </div>
            ))}
            <div className="handoff">
              {last ? <><CircleCheck size={20} /><p>All {members.length} agents chose <b>{plan.activity.name}</b>.
                {booked ? " Everyone approved this plan." : " Each person decides whether to approve."}</p></> :
                <><Network size={20} /><p>All {members.length} agents get these vote totals before round {round + 2}.
                  {votes.some(v => v.decision === "reject") && " The coordinator removes the rejected activity."}</p></>}
            </div>
            <button className="primary" onClick={last ? close : () => {
              setPlaying(false);
              setRound(round + 1);
            }}>
              {last ? (booked ? "Back to booking" : "Review plan") : "See round " + (round + 2)} <ArrowRight size={18} />
            </button>
          </aside>
        </div>
      </div>
    </section>
  );
}
