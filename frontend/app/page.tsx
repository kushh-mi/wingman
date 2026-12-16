"use client";

import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { api, type Booking, type Disruption, type Matches, type Mode, type Proposal, type User } from "./api";
import { GroupView } from "./group";
import { Negotiation } from "./negotiation";
import { Personalize } from "./personalize";
import { currentPreferences, personalize, searchPreferences, type Preferences } from "./preferences";
import { PlanView } from "./plan";
import { Header, Modal, Portrait, Progress, Source } from "./shared";

function pairsFor(users: User[], city: string, mode: Mode) {
  const eligible = users.filter(u => mode === "wingman" ? u.city === city : u.travel_plans.some(t => t.city === city));
  return eligible.flatMap((a, i) => eligible.slice(i + 1)
    .filter(b => mode === "layover" || (a.matches.includes(b.id) && b.matches.includes(a.id)))
    .map(b => [a, b]));
}

function loadPreferences(): Record<string, Preferences> {
  try {
    return JSON.parse(sessionStorage.getItem("wingman.preferences") || "{}");
  } catch {
    return {};
  }
}

export default function Home() {
  const [users, setUsers] = useState<User[]>([]);
  const [preferences, setPreferences] = useState<Record<string, Preferences>>();
  const [mode, setMode] = useState<Mode>("wingman");
  const [city, setCity] = useState("New York");
  const [pairIndex, setPairIndex] = useState(0);
  const [pairing, setPairing] = useState(false);
  const [matches, setMatches] = useState<Matches>();
  const [index, setIndex] = useState(0);
  const [agents, setAgents] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal>();
  const [previousPlan, setPreviousPlan] = useState<Proposal["plan"]>();
  const [replaying, setReplaying] = useState(false);
  const [booking, setBooking] = useState<Booking>();
  const [disruption, setDisruption] = useState<Disruption>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  const cities = [...new Set(users.flatMap(u => mode === "wingman" ? [u.city] : u.travel_plans.map(t => t.city)))];
  const pairs = pairsFor(users, city, mode);
  const pair = pairs[pairIndex];
  const viewer = pair?.[0];
  const prefs = viewer ? currentPreferences(viewer, preferences, mode) : {};
  const active = viewer && personalize(viewer, prefs, mode);
  const group = matches?.groups[index];
  const members = (proposal?.plan.member_ids ?? group?.member_ids ?? []).map(id =>
    id === active?.id ? active : users.find(user => user.id === id)!);

  useEffect(() => { setPreferences(loadPreferences()); }, []);

  useEffect(() => {
    if (!preferences) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const { users, agents } = await api.participants(signal);
      if (signal.aborted) return;
      setUsers(users);
      setAgents(agents);
      const selected = pairsFor(users, city, mode)[pairIndex];
      if (!selected) throw new Error("No pair is available in this city.");
      const prefs = currentPreferences(selected[0], preferences, mode);
      const active = personalize(selected[0], prefs, mode);
      const result = await api.match(mode, city, selected.map(user => user.id), searchPreferences(active, prefs, mode), signal);
      if (!signal.aborted) setMatches(result.data);
    }
    load().catch(reason => { if (!signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [mode, city, pairIndex, reload, preferences]);

  function save(updated: Preferences) {
    const next = { ...preferences, [viewer.id]: updated };
    setPreferences(next);
    try {
      sessionStorage.setItem("wingman.preferences", JSON.stringify(next));
    } catch {
      // In private browsing the in-memory selection still works.
    }
    search();
  }

  function reset() {
    setProposal(undefined);
    setPreviousPlan(undefined);
    setReplaying(false);
    setBooking(undefined);
    setDisruption(undefined);
    setError("");
  }

  function search(nextMode = mode, nextCity = city, nextPair = pairIndex) {
    reset();
    setMatches(undefined);
    setIndex(0);
    setMode(nextMode);
    setCity(nextCity);
    setPairIndex(nextPair);
    setReload(current => current + 1);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function showProposal(result: { data: Proposal; agents: string | null }) {
    setProposal(result.data);
    setAgents(result.agents);
    setDisruption(undefined);
    showReplay(result.data.negotiation_log.length > 0);
  }

  function showReplay(open: boolean) {
    setReplaying(open);
    window.scrollTo({ top: 0 });
  }

  const step = booking ? 2 : proposal ? 1 : 0;
  const showPairing = () => setPairing(true);

  return (
    <>
      <Header mode={mode} city={city} cities={cities} user={pair?.[0]} busy={busy}
        setCity={value => search(mode, value, 0)}
        switchMode={value => {
          if (value === mode) return;
          const destination = value === "layover" ? pair?.[0].travel_plans[0]?.city : pair?.[0].city;
          const nextCity = destination ?? (value === "layover" ? "San Francisco" : "New York");
          const options = pairsFor(users, nextCity, value);
          const samePair = options.findIndex(([a, b]) => a.id === viewer?.id && b.id === pair?.[1].id);
          const sameUser = options.findIndex(([a]) => a.id === viewer?.id);
          search(value, nextCity, samePair >= 0 ? samePair : Math.max(0, sameUser));
        }}
        changePair={showPairing} />
      <main className="wrap">
        <div className="intro">
          <h1>{replaying ? <>Agent <em>negotiation</em></> : booking ? <>You’re <em>booked</em></> : proposal ? <>Your <em>plan</em></> :
            mode === "wingman" ? <>Meet your <em>group</em></> : <>Find your <em>overlap</em></>}</h1>
          <Progress step={step} />
        </div>
        {!proposal && active && <Personalize key={viewer.id + mode} user={viewer} active={active}
          preferences={prefs} mode={mode} busy={busy} save={save} />}
        {error && <div className="error" role="alert">{error}
          <button disabled={busy} onClick={() => search()}>Refresh groups</button></div>}
        {!matches ? (!error && <div className="loading" role="status">
          <LoaderCircle className="animate-spin" size={22} />Finding compatible groups…
        </div>) : !group ? <div className="loading">
          {prefs[mode] ? "No shared 90-minute slot. Adjust your calendar or try another pair." :
            "No shared plans for this pair in " + city + "."}
          <button className="text-btn" onClick={showPairing}>Choose another pair</button>
        </div> : proposal && replaying ?
          <Negotiation members={members} proposal={proposal} agents={agents}
            booked={!!booking} close={() => showReplay(false)} /> : proposal ?
          <PlanView members={members} proposal={proposal} busy={busy} booking={booking} disruption={disruption}
            previousPlan={previousPlan} users={users} replay={() => showReplay(true)}
            approve={id => run(async () => {
              const { data } = await api.approve(proposal.plan, id);
              setProposal({ ...proposal, plan: data.plan });
            })}
            book={() => run(async () => {
              const { data } = await api.book(proposal.plan);
              if (data.status !== "confirmed" || data.booking_mode !== "sandbox" || !data.reservation_id?.trim()) {
                throw new Error("The sandbox has not confirmed this reservation.");
              }
              setBooking(data);
              window.scrollTo({ top: 0 });
            })}
            replan={change => run(async () => {
              setDisruption(change);
              setBooking(undefined);
              const result = await api.replan(proposal.plan, change);
              setPreviousPlan(proposal.plan);
              showProposal(result);
            })}
            restart={() => {
              if (booking || disruption) search();
              else reset();
              window.scrollTo({ top: 0 });
            }} /> :
          <GroupView members={members} groups={matches.groups} index={index} mode={mode} city={city} busy={busy}
            choose={i => { setIndex(i); setError(""); }}
            negotiate={() => run(async () => showProposal(await api.negotiate(group.id)))}
            changePair={showPairing} />}
        {matches && <Source metrics={proposal ? proposal.modal_metrics : matches.modal_metrics}
          agents={agents} unit={proposal ? "activities" : "groups"} />}
      </main>
      {pairing && <Modal title={mode === "wingman" ? "Choose a match" : "Choose travelers"} close={() => setPairing(false)}>
        <p className="mb-4">{mode === "wingman" ? "Start with an existing match" : "Traveling through"} in {city}.</p>
        {pairs.map(([a, b], i) => <button className="choice" key={a.id + b.id} onClick={() => {
          setPairing(false);
          if (i !== pairIndex) search(mode, city, i);
        }}>
          <span className="pair"><span className="avatar"><Portrait user={a} /></span>
            <span className="avatar"><Portrait user={b} /></span>{a.name} &amp; {b.name}</span>
          {i === pairIndex && <Check size={18} />}
        </button>)}
      </Modal>}
    </>
  );
}
