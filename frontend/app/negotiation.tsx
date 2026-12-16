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

function publicReason(vote: Decision) {
  return vote.reason.replace(/^\[Fixture\]\s*/, "");
}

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
  const sharesArguments = "responds_to" in log[0];
  const options = tally(votes);
  const shared = tally(previous).filter(option => option.count > 0);
  const fixture = agents === "fixture" || log.some(vote => vote.reason.startsWith("[Fixture]"));
  const current = votes.find(vote => vote.decision !== "counteroffer" && vote.proposal)?.proposal;

  useEffect(() => {
    if (last || !playing) return;
    const timer = window.setTimeout(() => setRound(index => index + 1), 12000);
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
                {previous.length > 0 && <p>Shared round {round} {sharesArguments ? "public arguments and " : ""}vote totals with all {members.length} agents
                  {" · "}{shared.length ? shared.map(({ activity, count }) =>
                    `${activity.name} (${count})`).join(", ") : "No votes in favor"}</p>}
                <p>{current ? <>Up for a vote · <strong>{current.name}</strong> at {time(current.start_time)}</> :
                  "The agents compare activity options."}</p>
              </div>
            </div>
            {votes.map(vote => {
              const speaker = members.find(member => member.id === vote.agent_id)!;
              const prior = previous.find(item => item.agent_id === vote.agent_id);
              const reply = previous.find(item => item.agent_id === vote.responds_to);
              const peer = members.find(member => member.id === vote.responds_to);
              const switched = prior?.proposal && vote.proposal && prior.proposal.id !== vote.proposal.id &&
                prior.decision !== "reject" && vote.decision !== "reject";
              const forced = switched && previous.some(item =>
                item.decision === "reject" && item.proposal?.id === prior.proposal?.id);
              const { Icon, label } = decisions[vote.decision];
              return (
                <article className={`reply ${vote.decision}`} key={vote.agent_id}>
                  <span className="avatar"><Portrait user={speaker} /></span>
                  <div className="bubble">
                    <div className="decision">
                      <b>{speaker.name}’s agent</b>
                      <Icon size={16} /> {label}{vote.proposal && <> · {vote.proposal.name}</>}
                      {switched && <span>Switched from {prior.proposal?.name}{forced && " after a veto"}</span>}
                      {prior?.decision === "reject" && vote.decision !== "reject" && <span>Previously rejected {prior.proposal?.name}</span>}
                    </div>
                    {peer && reply && <details className="argument" open={!!switched} onToggle={event => {
                      if (event.currentTarget.open && !switched) setPlaying(false);
                    }}>
                      <summary>{switched && !forced ? "Persuaded by" : "In reply to"} {peer.name}’s agent · Round {round}</summary>
                      <blockquote>{publicReason(reply)}</blockquote>
                    </details>}
                    <p>{publicReason(vote)}</p>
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
                <><Network size={20} /><p>The coordinator shares {sharesArguments ? "each public argument, proposal and " : ""}vote totals with all {members.length} agents before round {round + 2}.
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
