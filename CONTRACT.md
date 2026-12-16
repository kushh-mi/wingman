# Shared API contract (v1)
JSON, UTF-8. IDs strings; scores 0–1; ISO 8601 dates/times; money in major currency units. Backend is authoritative. Return meaningful HTTP errors. Fixture mode must be visibly labelled.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | /api/users | none | {users: User[]} |
| POST | /api/match | {mode: "wingman" or "layover", city: string, seed_user_ids: string[]} | {groups: Group[], modal_metrics: ModalMetrics} |
| POST | /api/negotiate | {group_id: string} | {plan: Plan, negotiation_log: AgentDecision[], modal_metrics: ModalMetrics} |
| POST | /api/approve | {plan_id: string, version: number, user_id: string, approved: boolean} | {plan: Plan} |
| POST | /api/book | {plan_id: string, version: number} | {reservation_id: string, status: string, booking_mode: "sandbox" or "live"} |
| POST | /api/replan | {plan_id: string, disruption: "venue_cancelled" or "participant_withdrawn", user_id?: string} | {plan: Plan, negotiation_log: AgentDecision[]} |

## Type shapes
```typescript
type TravelPlan = {city:string; arrival:string; departure:string};
type User = {id:string; name:string; age:number; city:string; interests:string[]; friends:string[]; matches:string[]; budget:number; availability:string[]; travel_plans:TravelPlan[]};
type PairScore = {user_a:string; user_b:string; score:number; connection_type:string};
type Group = {id:string; member_ids:string[]; compatibility_score:number; pairing_scores:PairScore[]; explanation:string};
type Activity = {id:string; name:string; city:string; description:string; start_time:string; cost_per_person:number; currency:string};
type Plan = {id:string; version:number; group_id:string; member_ids:string[]; activity:Activity; group_score:number; individual_scores:Record<string,number>; approvals:Record<string,boolean>};
type AgentDecision = {agent_id:string; decision:"accept"|"reject"|"counteroffer"; reason:string; proposal?:Activity};
type ModalMetrics = {tasks_completed:number; execution_ms:number; execution_mode:"modal"|"local"};
```
Approval must be tied to a plan version; changes reset approvals. Book only after all participants approve, and prevent duplicate bookings. Agents may suggest but cannot self-approve for users. Users must opt into proposed introductions, with any private fields excluded from agent-to-agent messages. Synthetic user profiles may include additional internal fields without changing the public shapes above.
