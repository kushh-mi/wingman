import os
from dataclasses import dataclass, field, replace
from datetime import date
from pathlib import Path
from threading import Lock

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .agents import negotiate
from .engine import find_groups, rank_activities
from .inventory import seed
from .models import (
    ApproveRequest, BookRequest, Group, Matches, MatchRequest, Mode, Negotiated,
    NegotiateRequest, Plan, PlanResponse, Profile, Replanned, ReplanRequest, Reservation, Users,
)
from .scoring import balanced

load_dotenv(Path(__file__).with_name(".env"))


@dataclass(frozen=True)
class Selection:
    group: Group
    mode: Mode
    city: str
    profiles: dict[str, Profile]


def personalize(users: dict[str, Profile], request: MatchRequest) -> dict[str, Profile]:
    """Snapshot the first seed for this search, including any subsequent replans."""
    prefs = request.preferences
    if prefs is None:
        return users
    if not request.seed_user_ids or request.seed_user_ids[0] not in users:
        raise HTTPException(422, "Choose a participant to personalize")
    user = users[request.seed_user_ids[0]].model_copy(deep=True)
    user.interests = prefs.interests.copy()
    if prefs.artists:
        user.favorite_artists = prefs.artists
        user.music_priority = True
        if "music" not in user.interests:
            user.interests.append("music")
    elif "music" not in user.interests:
        user.favorite_artists = []
    if prefs.arrival or prefs.departure:
        trip = next((t for t in user.travel_plans if t.city.casefold() == request.city.casefold()), None)
        if request.mode != "layover" or not trip or not prefs.arrival or not prefs.departure:
            raise HTTPException(422, "Supply both times for the selected layover")
        arrival = prefs.arrival.astimezone(trip.arrival.tzinfo)
        departure = prefs.departure.astimezone(trip.departure.tzinfo)
        if arrival >= departure or arrival.date() != trip.arrival.date() or departure.date() != trip.departure.date():
            raise HTTPException(422, "Choose an ordered window on the trip date")
        trip.arrival, trip.departure = arrival, departure
    user.availability = [slot for slot in user.availability if slot not in prefs.blocked_slots]
    return {**users, user.id: user}


@dataclass
class PlanState:
    selection: Selection
    plan: Plan
    cancelled: set[str] = field(default_factory=set)
    withdrawn: set[str] = field(default_factory=set)
    reservation: Reservation | None = None
    pending: ReplanRequest | None = None
    replanning: bool = False


def create_app() -> FastAPI:
    app = FastAPI(title="Wingman", version="1")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
        allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
        expose_headers=["X-Wingman-Agents", "X-Wingman-Data"],
    )
    users, venues = seed(date.today())
    selections: dict[str, Selection] = {}
    plans: dict[str, PlanState] = {}
    lock = Lock()

    @app.middleware("http")
    async def label_demo(request, call_next):
        response = await call_next(request)
        response.headers["X-Wingman-Data"] = "synthetic"
        response.headers["X-Wingman-Agents"] = os.getenv("AGENT_MODE", "fixture")
        return response

    @app.get("/api/users")
    def list_users() -> Users:
        return Users(users=list(users.values()))

    @app.post("/api/match")
    def match(request: MatchRequest) -> Matches:
        profiles = personalize(users, request)
        groups, metrics = find_groups(
            profiles, venues, request.mode, request.city, request.seed_user_ids, set(), set(),
        )
        with lock:
            for group in groups:
                selections[group.id] = Selection(group, request.mode, request.city, profiles)
        return Matches(groups=groups, modal_metrics=metrics)

    def draft(selection: Selection, cancelled: set[str]) -> Negotiated:
        group = selection.group
        members = [selection.profiles[uid] for uid in group.member_ids]
        options, scores, metrics = rank_activities(
            members, venues, selection.mode, selection.city, cancelled,
        )
        activity, decisions = negotiate(members, options, scores)
        individual = scores[activity.id]
        plan = Plan(
            group_id=group.id, member_ids=group.member_ids, activity=activity,
            group_score=balanced(list(individual.values())), individual_scores=individual,
            approvals=dict.fromkeys(group.member_ids, False),
        )
        return Negotiated(plan=plan, negotiation_log=decisions, modal_metrics=metrics)

    @app.post("/api/negotiate")
    def negotiate_group(request: NegotiateRequest) -> Negotiated:
        with lock:
            selection = selections.get(request.group_id)
        if not selection:
            raise HTTPException(404, "Unknown group. Run matching first.")
        result = draft(selection, set())
        with lock:
            plans[result.plan.id] = PlanState(selection, result.plan)
        return result

    def lookup(plan_id: str) -> PlanState:
        if plan_id not in plans:
            raise HTTPException(404, "Unknown plan")
        return plans[plan_id]

    def current(request: BookRequest) -> PlanState:
        state = lookup(request.plan_id)
        if state.pending:
            raise HTTPException(409, "This plan was disrupted and requires replanning")
        if request.version != state.plan.version:
            raise HTTPException(409, "Stale plan version")
        return state

    @app.post("/api/approve")
    def approve(request: ApproveRequest) -> PlanResponse:
        with lock:
            state = current(request)
            if request.user_id not in state.plan.member_ids:
                raise HTTPException(403, "Only participants can approve this plan")
            if state.reservation:
                raise HTTPException(409, "Already booked. Replan to change participants or venue.")
            approvals = {**state.plan.approvals, request.user_id: request.approved}
            state.plan = state.plan.model_copy(update={"approvals": approvals})
            return PlanResponse(plan=state.plan)

    @app.post("/api/book")
    def book(request: BookRequest) -> Reservation:
        with lock:
            state = current(request)
            if not all(state.plan.approvals.values()):
                raise HTTPException(409, "All four participants must approve this version")
            if not state.reservation:
                if state.plan.activity.has_started():
                    raise HTTPException(409, "The activity has already started")
                state.reservation = Reservation()
            return state.reservation

    @app.post("/api/replan")
    def replan(request: ReplanRequest) -> Replanned:
        with lock:
            state = lookup(request.plan_id)
            if state.replanning or (state.pending and state.pending != request):
                raise HTTPException(409, "Another disruption is pending")
            previous = state.plan
            selection = state.selection
            withdrawn = state.withdrawn.copy()
            cancelled = state.cancelled.copy()
            if request.disruption == "participant_withdrawn":
                if request.user_id not in previous.member_ids:
                    raise HTTPException(422, "Specify a current participant to withdraw")
                withdrawn.add(request.user_id)
            else:
                cancelled.add(previous.activity.id)
            # Block booking immediately, even if remote negotiation fails and needs a retry.
            state.pending = request
            state.replanning = True

        try:
            if request.disruption == "participant_withdrawn":
                remaining = [uid for uid in previous.member_ids if uid not in withdrawn]
                groups, _ = find_groups(
                    selection.profiles, venues, selection.mode, selection.city, remaining, withdrawn, cancelled,
                )
                if not groups:
                    raise HTTPException(409, "No eligible replacement for this participant")
                selection = replace(selection, group=groups[0])
            result = draft(selection, cancelled)
            plan = result.plan.model_copy(update={"id": previous.id, "version": previous.version + 1})
            with lock:
                plans[plan.id] = PlanState(selection, plan, cancelled, withdrawn)
            return Replanned(plan=plan, negotiation_log=result.negotiation_log)
        finally:
            with lock:
                state.replanning = False

    return app


app = create_app()
