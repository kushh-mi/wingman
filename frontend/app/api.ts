import type { searchPreferences } from "./preferences";

export type Mode = "wingman" | "layover";

export type Traveler = {
  city: string;
  arrival: string;
  departure: string;
};

export type User = {
  id: string;
  name: string;
  age: number;
  city: string;
  interests: string[];
  favorite_artists: string[];
  friends: string[];
  matches: string[];
  budget: number;
  availability: string[];
  travel_plans: Traveler[];
};

export type Group = {
  id: string;
  member_ids: string[];
  compatibility_score: number;
  pairing_scores: {
    user_a: string;
    user_b: string;
    score: number;
    connection_type: string;
  }[];
  explanation: string;
};

export type Activity = {
  id: string;
  name: string;
  city: string;
  description: string;
  start_time: string;
  cost_per_person: number;
  currency: string;
};

export type Decision = {
  agent_id: string;
  decision: "accept" | "reject" | "counteroffer";
  reason: string;
  proposal?: Activity;
};

export type Plan = {
  id: string;
  version: number;
  group_id: string;
  member_ids: string[];
  activity: Activity;
  group_score: number;
  individual_scores: Record<string, number>;
  approvals: Record<string, boolean>;
};

export type Metrics = {
  tasks_completed: number;
  execution_ms: number;
  execution_mode: "modal" | "local";
};

export type Booking = {
  reservation_id: string;
  booking_mode: "sandbox" | "live";
  status: string;
};

export type Disruption = { disruption: "venue_cancelled" }
  | { disruption: "participant_withdrawn"; user_id: string };

export type Proposal = {
  plan: Plan;
  negotiation_log: Decision[];
  modal_metrics?: Metrics;
};

export type Matches = { groups: Group[]; modal_metrics: Metrics };

async function request<T>(path: string, body?: object, signal?: AbortSignal) {
  const response = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Couldn’t reach Wingman. Check the API and retry.");
  }
  return {
    data: data as T,
    agents: response.headers.get("X-Wingman-Agents"),
    synthetic: response.headers.get("X-Wingman-Data") === "synthetic",
  };
}

// The v1 directory includes all 30 demo profiles but keeps opt-in flags private.
// These seeded profiles opted out of introductions in both modes.
const demoOptOuts = new Set(["u10", "u20", "u30"]);

export const api = {
  async participants(signal: AbortSignal) {
    const { data, agents, synthetic } = await request<{ users: User[] }>("users", undefined, signal);
    const users = data.users.filter(user => !synthetic || !demoOptOuts.has(user.id))
      .map(user => ({ ...user, favorite_artists: user.favorite_artists ?? [] }));
    return { users, agents };
  },
  match: (mode: Mode, city: string, seed_user_ids: string[], preferences: ReturnType<typeof searchPreferences>, signal: AbortSignal) =>
    request<Matches>("match", { mode, city, seed_user_ids, preferences }, signal),
  lastfm: (username: string) => request<{ artists: string[] }>("lastfm", { username }),
  lastfmStatus: (signal: AbortSignal) => request<{ enabled: boolean }>("lastfm", undefined, signal),
  negotiate: (group_id: string) => request<Proposal>("negotiate", { group_id }),
  approve: (plan: Plan, user_id: string) => request<{ plan: Plan }>("approve", {
    plan_id: plan.id, version: plan.version, user_id, approved: !plan.approvals[user_id],
  }),
  book: (plan: Plan) => request<Booking>("book", { plan_id: plan.id, version: plan.version }),
  replan: (plan: Plan, change: Disruption) =>
    request<Proposal>("replan", { plan_id: plan.id, ...change }),
};
