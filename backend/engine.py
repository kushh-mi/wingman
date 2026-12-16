import os
from itertools import combinations
from time import perf_counter
from typing import Callable, Iterator, TypeVar

from fastapi import HTTPException

from .inventory import DURATION
from .models import Group, ModalMetrics, Mode, Profile, Venue
from .scoring import balanced, connected, score_activity, score_group

T = TypeVar("T")


def run_batch(function: Callable[..., T], inputs: list, **kwargs) -> tuple[list[T], ModalMetrics]:
    mode = os.getenv("SCORING_MODE", "local")
    start = perf_counter()
    if not inputs or mode == "local":
        results = [function(item, **kwargs) for item in inputs]
        mode = "local"
    elif mode == "modal":
        import modal

        try:
            worker = modal.Function.from_name("wingman-scoring", function.__name__)
            results = list(worker.map(inputs, kwargs=kwargs))
            if len(results) != len(inputs):
                raise RuntimeError("Incomplete Modal batch")
        except Exception as exc:
            raise HTTPException(503, "Modal scoring failed. Check the deployment or use SCORING_MODE=local.") from exc
    else:
        raise HTTPException(503, "SCORING_MODE must be local or modal")
    return results, ModalMetrics(
        tasks_completed=len(results), execution_ms=round((perf_counter() - start) * 1000),
        execution_mode=mode,
    )


def available(user: Profile, venue: Venue, mode: Mode) -> bool:
    if not user.opted_in or venue.cost_per_person > user.budget or venue.start_time not in user.availability:
        return False
    if mode == "wingman":
        return user.city == venue.city
    return any(
        trip.city == venue.city and trip.arrival <= venue.start_time
        and venue.start_time + DURATION <= trip.departure
        for trip in user.travel_plans
    )


def double_date(members: list[Profile], seeds: list[str]) -> bool:
    # With two seeds, they are the existing match. Each brings a different friend.
    for a, b in combinations(members, 2):
        if len(seeds) == 2 and {a.id, b.id} != set(seeds):
            continue
        if connected(a, b) != "match":
            continue
        c, d = [u for u in members if u.id not in (a.id, b.id)]
        if (connected(a, c) == connected(b, d) == "friend"
                or connected(a, d) == connected(b, c) == "friend"):
            return True
    return False


def eligible_slots(
    venues: list[Venue], city: str, cancelled: set[str],
) -> Iterator[Venue]:
    for venue in venues:
        if venue.city.casefold() != city.casefold() or venue.id in cancelled:
            continue
        if venue.capacity >= 4 and not venue.has_started():
            yield venue


def find_groups(
    users: dict[str, Profile], venues: list[Venue], mode: Mode, city: str,
    seeds: list[str], withdrawn: set[str], cancelled: set[str],
) -> tuple[list[Group], ModalMetrics]:
    if any(uid not in users for uid in seeds):
        raise HTTPException(404, "Unknown seed user")
    # Build groups only from people who can attend the same complete slot.
    candidates = {}
    for venue in eligible_slots(venues, city, cancelled):
        eligible = [u.id for u in users.values() if u.id not in withdrawn and available(u, venue, mode)]
        if not set(seeds).issubset(eligible):
            continue
        others = [uid for uid in eligible if uid not in seeds]
        for extra in combinations(others, 4 - len(seeds)):
            ids = (*seeds, *extra)
            if ids in candidates:
                continue
            members = [users[uid] for uid in ids]
            if mode == "layover" or double_date(members, seeds):
                candidates[ids] = members
    groups, metrics = run_batch(score_group, list(candidates.values()))
    groups.sort(key=lambda g: g.compatibility_score, reverse=True)
    return groups[:5], metrics


def rank_activities(
    members: list[Profile], venues: list[Venue], mode: Mode, city: str, cancelled: set[str],
) -> tuple[list[Venue], dict[str, dict[str, float]], ModalMetrics]:
    options = [
        venue for venue in eligible_slots(venues, city, cancelled)
        if all(available(u, venue, mode) for u in members)
    ]
    if not options:
        raise HTTPException(409, "No remaining activity fits all four participants")
    scores, metrics = run_batch(score_activity, options, members=members)
    by_id = {v.id: score for v, score in zip(options, scores)}
    options.sort(key=lambda v: balanced(list(by_id[v.id].values())), reverse=True)
    return options, by_id, metrics
