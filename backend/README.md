# Wingman backend

Run these commands from the repository root with Python 3.10+.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
python -m uvicorn backend.main:app --port 8000
```

Open [the interactive API](http://localhost:8000/docs) to try the demo. The frontend can call the API from localhost or 127.0.0.1 on port 3000. Run `python -m pytest -q backend` in the same environment for offline tests.

## Two-minute demo

1. `GET /api/users` lists 30 synthetic adults from New York, San Francisco and London. Availability entries are possible start times for 90-minute activities. The first Saturday is for local dates and the next is for travel.
2. `POST /api/match` with `{"mode":"wingman","city":"New York","seed_user_ids":["u01","u02"]}`. Maya and Leo are an existing match. Each brings an opted-in friend. For Layover use `{"mode":"layover","city":"San Francisco","seed_user_ids":["u01","u02"]}`. Every traveller must be in town for the entire activity. Both modes return up to five groups and measured scoring metrics.
3. `POST /api/negotiate` with `{"group_id":"<group id>"}`. Each round has one vote per participant. The server tallies votes for feasible activities and requires four accepts within three rounds. The group score combines the mean (60%) and lowest (40%) individual activity scores.
4. `POST /api/approve` with `{"plan_id":"<plan id>","version":1,"user_id":"u01","approved":true}` for each ID in `plan.member_ids`. Only this endpoint records demo-user approvals. A participant can revoke approval before booking.
5. `POST /api/book` with `{"plan_id":"<plan id>","version":1}`. Repeated calls return the same **sandbox** reservation for that version.
6. `POST /api/replan` with `{"plan_id":"<plan id>","disruption":"venue_cancelled"}` or `{"plan_id":"<plan id>","disruption":"participant_withdrawn","user_id":"u01"}`. The new version needs four fresh approvals. A disruption blocks the old version immediately. Retry the same request after a provider failure.

## Personalizing a search

`POST /api/match` optionally accepts `preferences` for the first seed. For example, `{"interests":["music","art"],"artists":["SZA"],"blocked_slots":[]}` replaces that participant’s demo interests and favorite artists for the search, negotiation and replans. Slot exclusions are ISO timestamps with offsets. Layover also accepts an `arrival` and `departure` pair on the seeded trip date. The calendar can exclude starts from inventory. It cannot add venue slots.

Pair scores weight relationships at 45%, shared interests at 40% and budget similarity at 15%. A shared favorite artist adds 10 percentage points. Imported artists also enable music as an interest and add 10 points to that participant’s fit at music venues. Both scores cap at 100%. The directory lists synthetic favorites only. Remote scoring sends the personalized profiles to Modal, and Claude receives interests when enabled.

## Provider settings

The API reads `backend/.env` on startup. Restart after changing modes. Local scoring and fixture votes work independently. Responses expose `X-Wingman-Data: synthetic` and `X-Wingman-Agents: fixture` or `claude`. Fixture reasons include `[Fixture]`. Each scoring batch reports its execution mode, completed tasks and elapsed milliseconds.

- **Claude** — Set `AGENT_MODE=claude` and `ANTHROPIC_API_KEY`. Override `ANTHROPIC_MODEL` if needed. Four concurrent Claude calls use separate participant contexts. Each receives its own relevant interests, feasible activities, the preceding round’s public decisions, proposals, reasons and vote counts. Budget limits stay in the matching engine. Strict tool choices bind votes to available activities. Follow-up votes cite a peer via `responds_to` unless a veto removed the prior choice. A reason over 250 characters or naming only another option gets one retry within the round. Fixture agents use the same public record.
- **Modal** — Authenticate the CLI with `modal setup` or export the Modal token variables in your shell. Run `modal deploy -m backend.modal_app` from the repository root and set `SCORING_MODE=modal` for the API in the same Modal environment. Redeploy after scoring changes. The API maps candidate groups and then activities across the deployed workers.
- **Local fallback** — Set `AGENT_MODE=fixture` and `SCORING_MODE=local`. Provider failures in remote modes surface as HTTP errors so the demo can report the source of each result accurately.

Use a single API worker. Each plan is an isolated sandbox scenario. Groups, approvals, disruptions and reservations live in process memory and reset on restart. The demo trusts the participant IDs the frontend submits.
