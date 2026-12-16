import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from threading import Event
from unittest.mock import Mock

import httpx
import modal
import pytest
from anthropic import Anthropic
from fastapi.testclient import TestClient

from . import agents, main, modal_app, models
from .engine import find_groups, rank_activities
from .inventory import DURATION, seed
from .scoring import balanced


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AGENT_MODE", "fixture")
    monkeypatch.setenv("SCORING_MODE", "local")
    with TestClient(main.create_app()) as api:
        yield api


def match(client, mode="wingman", city="New York", seeds=("u01", "u02")):
    response = client.post("/api/match", json={
        "mode": mode, "city": city, "seed_user_ids": seeds,
    })
    assert response.status_code == 200, response.text
    return response.json()


def negotiate(client, group):
    response = client.post("/api/negotiate", json={"group_id": group["id"]})
    assert response.status_code == 200, response.text
    return response.json()


def key(plan):
    return {"plan_id": plan["id"], "version": plan["version"]}


def approve_all(client, plan):
    for uid in plan["member_ids"]:
        response = client.post("/api/approve", json={**key(plan), "user_id": uid, "approved": True})
        assert response.status_code == 200


def test_synthetic_users_and_cors(client):
    origin = "http://localhost:3000"
    response = client.get("/api/users", headers={"Origin": origin})
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["x-wingman-agents"] == "fixture"
    assert response.headers["x-wingman-data"] == "synthetic"
    users = response.json()["users"]
    assert len({user["id"] for user in users}) == len(users) == 30
    assert all(user["age"] >= 18 and "opted_in" not in user for user in users)


@pytest.mark.parametrize("mode, city", [("wingman", "New York"), ("layover", "San Francisco")])
def test_matching_and_negotiation(client, mode, city):
    result = match(client, mode, city)
    groups = result["groups"]
    assert result["modal_metrics"]["execution_mode"] == "local"
    assert result["modal_metrics"]["tasks_completed"] >= len(groups) > 0
    assert groups == sorted(groups, key=lambda g: g["compatibility_score"], reverse=True)
    group = groups[0]
    ids = group["member_ids"]
    assert len(set(ids)) == 4 and {"u01", "u02"} <= set(ids)
    assert len(group["pairing_scores"]) == 6
    if mode == "wingman":
        pairs = group["pairing_scores"]
        assert sum(pair["connection_type"] == "friend" for pair in pairs) >= 2
        assert pairs[0]["connection_type"] == "match"

    result = negotiate(client, group)
    plan = result["plan"]
    assert result["modal_metrics"]["tasks_completed"] >= 2
    assert plan["approvals"] == dict.fromkeys(ids, False)
    assert 0 <= plan["group_score"] == balanced(list(plan["individual_scores"].values())) <= 1
    log = result["negotiation_log"]
    assert any(vote["decision"] == "counteroffer" for vote in log)
    assert all("[Fixture]" in vote["reason"] for vote in log)
    assert {vote["agent_id"] for vote in log[-4:]} == set(ids)
    assert all(v["decision"] == "accept" and v["proposal"] == plan["activity"] for v in log[-4:])
    activity = plan["activity"]
    assert "capacity" not in activity and "tags" not in activity
    for user in client.get("/api/users").json()["users"]:
        if user["id"] not in ids:
            continue
        assert activity["city"] == city
        assert activity["cost_per_person"] <= user["budget"]
        assert activity["start_time"] in user["availability"]
        if mode == "layover":
            trip = user["travel_plans"][0]
            start = datetime.fromisoformat(activity["start_time"])
            assert trip["city"] == city
            assert datetime.fromisoformat(trip["arrival"]) <= start
            assert start + DURATION <= datetime.fromisoformat(trip["departure"])


def test_hard_constraints():
    users, venues = seed(date.today())
    venue = venues[0]
    seeds = ["u01", "u02", "u03", "u04"]

    def feasible():
        return find_groups(users, [venue], "wingman", venue.city, seeds, set(), set())[0]

    assert feasible()
    venue.capacity = 3
    assert not feasible()
    venue.capacity = 4
    for field, value in [("opted_in", False), ("budget", 1), ("availability", []), ("city", "London")]:
        original = users["u03"]
        users["u03"] = original.model_copy(update={field: value})
        assert not feasible()
        users["u03"] = original

    trip = users["u01"].travel_plans[0]
    trip.departure = trip.arrival + timedelta(minutes=30)
    assert not find_groups(users, venues, "layover", trip.city, seeds, set(), set())[0]


def test_invalid_seeds_and_requests(client):
    assert not match(client, seeds=["u01", "u03"])["groups"]
    assert not match(client, seeds=["u10"])["groups"]
    assert not match(client, city="London")["groups"]
    for ids, status in [(["u01", "u01"], 422), (["missing"], 404)]:
        response = client.post("/api/match", json={"mode": "wingman", "city": "London", "seed_user_ids": ids})
        assert response.status_code == status
    assert client.post("/api/negotiate", json={"group_id": "missing"}).status_code == 404
    assert client.post("/api/book", json={"plan_id": "missing", "version": 1}).status_code == 404


def test_personalized_search_is_isolated(client):
    original = client.get("/api/users").json()
    request = {
        "mode": "wingman", "city": "New York", "seed_user_ids": ["u01", "u02"],
        "preferences": {"interests": ["Music", "food", "art"], "artists": ["sza"]},
    }
    group = client.post("/api/match", json=request).json()["groups"][0]
    baseline = match(client)["groups"][0]
    assert group["pairing_scores"][0]["score"] == pytest.approx(baseline["pairing_scores"][0]["score"] + .1)
    request["preferences"] = {"interests": ["crafts", "pottery"]}
    changed = client.post("/api/match", json=request).json()["groups"][0]
    assert changed["pairing_scores"][0]["score"] < baseline["pairing_scores"][0]["score"]
    assert client.get("/api/users").json() == original
    request["preferences"]["budget"] = 999
    assert client.post("/api/match", json=request).status_code == 422


def test_calendar_filters_survive_negotiation_and_replanning(client):
    maya = client.get("/api/users").json()["users"][0]
    trip = maya["travel_plans"][0]
    early, late = maya["availability"][3:5]
    prefs = {"interests": ["music"], "artists": ["SZA"], "blocked_slots": [early]}
    request = {
        "mode": "layover", "city": trip["city"], "seed_user_ids": ["u01", "u02"],
        "preferences": prefs,
    }
    assert not client.post("/api/match", json=request).json()["groups"]
    prefs.update(arrival=trip["arrival"], departure=trip["departure"].replace("T20:", "T22:"))
    group = client.post("/api/match", json=request).json()["groups"][0]
    match(client)
    plan = negotiate(client, group)["plan"]
    assert plan["activity"]["start_time"] == late
    change = {"plan_id": plan["id"], "disruption": "venue_cancelled"}
    replacement = client.post("/api/replan", json=change).json()["plan"]
    assert replacement["activity"]["start_time"] == late
    music = next(p for p in (plan, replacement) if p["activity"]["name"] == "Side B")
    assert music["individual_scores"]["u01"] == pytest.approx(.3 + .25 + .2 * (1 - 29 / 45) + .1, abs=.0001)
    prefs["arrival"] = prefs["departure"]
    assert client.post("/api/match", json=request).status_code == 422


def test_past_slots_cannot_be_matched_negotiated_or_newly_booked(client, monkeypatch):
    group = match(client)["groups"][0]
    booked = negotiate(client, group)["plan"]
    unbooked = negotiate(client, group)["plan"]
    approve_all(client, booked)
    approve_all(client, unbooked)
    reservation = client.post("/api/book", json=key(booked)).json()

    clock = Mock()
    clock.now.return_value = datetime.now(timezone.utc) + timedelta(weeks=3)
    monkeypatch.setattr(models, "datetime", clock)
    assert client.post("/api/book", json=key(booked)).json() == reservation
    assert client.post("/api/book", json=key(unbooked)).status_code == 409
    assert client.post("/api/negotiate", json={"group_id": group["id"]}).status_code == 409
    assert not match(client)["groups"]


def test_book_once_after_all_humans_approve(client):
    plan = negotiate(client, match(client)["groups"][0])["plan"]
    request = key(plan)
    assert client.post("/api/book", json=request).status_code == 409
    outsider = {**request, "user_id": "u30", "approved": True}
    assert client.post("/api/approve", json=outsider).status_code == 403
    approve_all(client, plan)
    vote = {**request, "user_id": "u01", "approved": False}
    assert client.post("/api/approve", json=vote).status_code == 200
    assert client.post("/api/book", json=request).status_code == 409
    assert client.post("/api/approve", json={**vote, "approved": True}).status_code == 200
    with ThreadPoolExecutor(max_workers=8) as pool:
        bookings = list(pool.map(lambda _: client.post("/api/book", json=request).json(), range(12)))
    assert all(booking == bookings[0] for booking in bookings)
    assert bookings[0]["booking_mode"] == "sandbox"
    assert bookings[0]["reservation_id"].startswith("sandbox-")
    assert client.post("/api/approve", json=vote).status_code == 409


@pytest.mark.parametrize("mode, city", [("wingman", "New York"), ("layover", "San Francisco")])
def test_disruptions_invalidate_booking_and_approvals(client, mode, city):
    first = negotiate(client, match(client, mode, city)["groups"][0])["plan"]
    approve_all(client, first)
    booking = client.post("/api/book", json=key(first)).json()
    change = {"plan_id": first["id"], "disruption": "venue_cancelled"}
    second = client.post("/api/replan", json=change).json()["plan"]
    assert second["version"] == 2 and first["id"] == second["id"]
    assert first["activity"]["id"] != second["activity"]["id"]
    assert second["approvals"] == first["approvals"]
    assert client.post("/api/book", json=key(first)).status_code == 409
    stale = {**key(first), "user_id": "u01", "approved": True}
    assert client.post("/api/approve", json=stale).status_code == 409
    assert client.post("/api/book", json=key(second)).status_code == 409
    approve_all(client, second)
    assert client.post("/api/book", json=key(second)).json()["reservation_id"] != booking["reservation_id"]

    change["disruption"] = "participant_withdrawn"
    assert client.post("/api/replan", json=change).status_code == 422
    third = client.post("/api/replan", json={**change, "user_id": "u01"}).json()["plan"]
    assert third["version"] == 3
    assert set(second["member_ids"]) - set(third["member_ids"]) == {"u01"}
    assert first["activity"]["id"] != third["activity"]["id"]
    assert third["approvals"] == dict.fromkeys(third["member_ids"], False)
    assert client.post("/api/book", json=key(third)).status_code == 409


def test_disrupted_plan_stays_blocked_during_failure_and_retry(client, monkeypatch):
    plan = negotiate(client, match(client)["groups"][0])["plan"]
    approve_all(client, plan)
    change = {"plan_id": plan["id"], "disruption": "venue_cancelled"}
    started, release = Event(), Event()

    def fail(*args):
        started.set()
        assert release.wait(5)
        raise main.HTTPException(502, "Provider failed")

    with monkeypatch.context() as patch, ThreadPoolExecutor() as pool:
        patch.setattr(main, "negotiate", fail)
        pending = pool.submit(client.post, "/api/replan", json=change)
        assert started.wait(5)
        assert client.post("/api/book", json=key(plan)).status_code == 409
        assert client.post("/api/replan", json=change).status_code == 409
        release.set()
        assert pending.result().status_code == 502
    assert client.post("/api/book", json=key(plan)).status_code == 409
    assert client.post("/api/replan", json=change).json()["plan"]["version"] == 2


def test_modal_batch_routing(client, monkeypatch):
    monkeypatch.setenv("SCORING_MODE", "modal")
    calls = []

    def lookup(app, name):
        assert app == "wingman-scoring"
        calls.append(name)
        worker = getattr(modal_app, name)
        return Mock(map=lambda inputs, kwargs: [worker.local(item, **kwargs) for item in inputs])

    monkeypatch.setattr(modal.Function, "from_name", lookup)
    matched = match(client)
    result = negotiate(client, matched["groups"][0])
    assert calls == ["score_group", "score_activity"]
    for response in (matched, result):
        assert response["modal_metrics"]["execution_mode"] == "modal"
        assert response["modal_metrics"]["tasks_completed"] > 1
    monkeypatch.setattr(modal.Function, "from_name", Mock(side_effect=RuntimeError))
    assert client.post("/api/negotiate", json={"group_id": matched["groups"][0]["id"]}).status_code == 503


def test_second_round_tie_restores_balanced_ranking(monkeypatch):
    users, venues = seed(date.today())
    members = [users[uid] for uid in ("u01", "u02", "u03", "u04")]
    options, scores, _ = rank_activities(members, venues, "wingman", "New York", set())
    best, second = options[:2]

    def vote(user, choices, scores, tally, previous):
        if not tally:
            return agents.Vote(decision="counteroffer", alternative_id=second.id, reason="Try second")
        if tally.get(second.id) == 4 and user.id in ("u01", "u02"):
            return agents.Vote(decision="counteroffer", alternative_id=best.id, reason="Prefer first")
        return agents.Vote(decision="accept", reason="Agreed")

    monkeypatch.setattr(agents, "fixture_vote", vote)
    selected, log = agents.ballot(members, options, scores, None)
    assert len(log) == 12
    assert selected == best


def test_fixture_counteroffer_compromise_and_public_replies(client):
    group = match(client)["groups"][0]
    log = negotiate(client, group)["negotiation_log"]
    assert log == negotiate(client, group)["negotiation_log"]
    assert len(log) == 8
    assert len({v["reason"] for v in log}) == len(log)
    first = {v["agent_id"]: v for v in log[:4]}
    assert first["u01"]["decision"] == "counteroffer"
    assert "music" in first["u01"]["reason"]
    compromise = next(v for v in log[4:] if v["agent_id"] == "u01")
    assert compromise["decision"] == "accept"
    assert compromise["proposal"] != first["u01"]["proposal"]
    peer = first[compromise["responds_to"]]
    assert peer["agent_id"] != "u01"
    assert "food" in peer["reason"].lower() and "food" in compromise["reason"]


def test_fixture_persuasion_depends_on_peer_argument():
    users, venues = seed(date.today())
    current, favorite = venues[3], venues[1]
    scores = {current.id: 0.5, favorite.id: 0.9}
    previous = [
        agents.PublicDecision(agent_id="u01", name="Maya", decision="counteroffer",
                              proposal=favorite, reason="I prefer music."),
        agents.PublicDecision(agent_id="u02", name="Leo", decision="accept",
                              proposal=current, reason="I like games."),
    ]

    def decide():
        return agents.fixture_vote(users["u01"], [current, favorite], scores,
                                   {current.id: 1, favorite.id: 1}, previous)

    assert decide().decision == "counteroffer"
    previous[1].reason = "I like the food and games."
    assert decide().decision == "accept"
    assert decide().responds_to == "u02"


def test_vote_reason_matches_complete_venue_names():
    _, venues = seed(date.today())
    options = [venues[3], venues[1]]  # Your Turn, Side B
    vote = agents.Vote(decision="accept", reason="We can play side by side.")
    assert not agents.mismatched_reason(vote, options)
    vote.reason = "I prefer ‘SIDE B’ for the music."
    assert agents.mismatched_reason(vote, options)


def test_veto_forces_switch_without_persuasion(monkeypatch):
    users, venues = seed(date.today())
    members = [users[uid] for uid in ("u01", "u02", "u03", "u04")]
    options, scores, _ = rank_activities(members, venues, "wingman", "New York", set())

    def vote(client, user, choices, tally, previous, round_number):
        if not previous and user.id == "u01":
            return agents.Vote(decision="reject", reason="I want another option.")
        return agents.Vote(decision="accept", reason="This available option works.")

    monkeypatch.setattr(agents, "claude_vote", vote)
    selected, log = agents.ballot(members, options[:2], scores, Mock())
    assert selected == options[1]
    assert len(log) == 8


def test_claude_structured_votes_and_invalid_proposals(client, monkeypatch):
    group = match(client)["groups"][0]
    monkeypatch.setenv("AGENT_MODE", "claude")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    request = {"group_id": group["id"]}
    assert client.post("/api/negotiate", json=request).status_code == 503
    contexts = []
    vote = {"choice": "accept Your Turn", "reason": "The activity fits my schedule."}
    debate = False
    long_reason = False
    omit_reply = False

    def respond(request):
        body = json.loads(request.content)
        assert body["tool_choice"]["name"] == "vote"
        context = json.loads(body["messages"][0]["content"])
        contexts.append(context)
        schema = body["tools"][0]["input_schema"]
        assert body["tools"][0]["strict"] is True
        current, *alternatives = context["feasible_activities"]
        accept = f"accept {current['name']}"
        assert schema["properties"]["choice"]["enum"] == [
            accept, "reject", *[f"counteroffer {a['name']} ({a['id']})" for a in alternatives],
        ]
        assert "maxLength" not in schema["properties"]["reason"]
        if context["previous_decisions"]:
            peers = {d["agent_id"] for d in context["previous_decisions"]} - {context["agent_id"]}
            assert set(schema["properties"]["responds_to"]["enum"]) == peers
            assert ("responds_to" in schema["required"]) == debate
        else:
            assert "responds_to" not in schema["properties"]
        reply = vote
        if long_reason and context["agent_id"] == "u01" and "feedback" not in context:
            reply = {"choice": accept, "reason": "a" * 280}
        if debate and context["agent_id"] == "u01":
            if not context["previous_decisions"]:
                reply = {"choice": schema["properties"]["choice"]["enum"][2], "reason": "I'd prefer a music venue."}
            else:
                reply = {"choice": accept, "reason": "Leo's timing works for me too.", "responds_to": "u02"}
        elif debate and context["previous_decisions"] and not omit_reply:
            reply = {"choice": accept, "reason": "Maya, the vinyl party costs more.", "responds_to": "u01"}
        return httpx.Response(200, json={
            "id": "test", "type": "message", "role": "assistant", "model": body["model"],
            "content": [{"type": "tool_use", "id": "test", "name": "vote", "input": reply}],
            "stop_reason": "tool_use", "usage": {"input_tokens": 10, "output_tokens": 5},
        })

    def offline_client(**kwargs):
        return Anthropic(http_client=httpx.Client(transport=httpx.MockTransport(respond)), **kwargs)

    monkeypatch.setenv("ANTHROPIC_API_KEY", "offline-test-only")
    monkeypatch.setattr(agents, "Anthropic", offline_client)
    result = negotiate(client, group)
    assert len(contexts) == len(result["negotiation_log"]) == 4
    assert len({context["agent_id"] for context in contexts}) == 4
    assert all(set(context) == {
        "agent_id", "round_number", "interests", "current_id", "feasible_activities",
        "previous_votes_by_activity", "previous_decisions",
    } for context in contexts)
    assert not any(result["plan"]["approvals"].values())
    contexts.clear()
    long_reason = True
    result = negotiate(client, group)
    assert len(contexts) == 5
    assert [c["agent_id"] for c in contexts if "feedback" in c] == ["u01"]
    assert len(result["negotiation_log"]) == 4
    assert all(v["reason"] == vote["reason"] for v in result["negotiation_log"])
    long_reason = False
    contexts.clear()
    debate = True
    result = negotiate(client, group)
    assert len(contexts) == 8
    for context in contexts[:4]:
        assert context["previous_decisions"] == []
        assert context["previous_votes_by_activity"] == {}
    for context in contexts[4:]:
        public = context["previous_decisions"]
        assert [{k: v for k, v in row.items() if k != "name"} for row in public] == result["negotiation_log"][:4]
        counter = next(row for row in public if row["agent_id"] == "u01")
        assert counter["reason"] == "I'd prefer a music venue."
        assert context["previous_votes_by_activity"] == {counter["proposal"]["id"]: 1, context["current_id"]: 3}
        assert not any(key in json.dumps(public) for key in ('"budget"', '"interests"', '"availability"', '"tags"'))
    # A participant staying with the original proposal must still link their reply.
    omit_reply = True
    assert client.post("/api/negotiate", json=request).status_code == 502
    debate = False
    vote.update(reason="I prefer Side B for the vinyl listening party.")
    assert client.post("/api/negotiate", json=request).status_code == 502
    vote.update(reason="I prefer the activity with snacks.")
    vote.update(responds_to="outsider")
    assert client.post("/api/negotiate", json=request).status_code == 502
    vote.pop("responds_to")
    vote.update(choice="counteroffer unknown")
    assert client.post("/api/negotiate", json=request).status_code == 502
    vote.clear()
    vote.update(choice="reject", reason="I would prefer something else.")
    contexts.clear()
    assert client.post("/api/negotiate", json=request).status_code == 409
    assert len(contexts) == 12
    assert [c["round_number"] for c in contexts] == [1] * 4 + [2] * 4 + [3] * 4
    assert all(c["previous_votes_by_activity"] == {} for c in contexts)
    assert all(len(c["previous_decisions"]) == 4 for c in contexts[4:])
