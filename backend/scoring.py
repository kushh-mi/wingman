"""Shared scoring code for local runs and Modal workers."""

from itertools import combinations
from statistics import mean

from .models import Group, PairScore, Profile, Venue


def connected(a: Profile, b: Profile) -> str:
    if a.id in b.matches and b.id in a.matches:
        return "match"
    if a.id in b.friends and b.id in a.friends:
        return "friend"
    return "introduction"


def pair_score(a: Profile, b: Profile) -> PairScore:
    connection = connected(a, b)
    social = {"match": 1, "friend": 0.9, "introduction": 0.4}[connection]
    interests = len(set(a.interests) & set(b.interests)) / max(len(a.interests), len(b.interests), 1)
    budget = min(a.budget, b.budget) / max(a.budget, b.budget, 1)
    shared_artist = set(map(str.casefold, a.favorite_artists)) & set(map(str.casefold, b.favorite_artists))
    score = 0.45 * social + 0.4 * interests + 0.15 * budget
    if shared_artist:
        score = min(1, score + 0.1)
    return PairScore(
        user_a=a.id, user_b=b.id, connection_type=connection,
        score=round(score, 4),
    )


def balanced(scores: list[float]) -> float:
    # A good average should not mask a poor fit for one person.
    return round(0.6 * mean(scores) + 0.4 * min(scores), 4)


def score_group(members: list[Profile]) -> Group:
    pairs = [pair_score(a, b) for a, b in combinations(members, 2)]
    averages = [
        mean(p.score for p in pairs if user.id in (p.user_a, p.user_b))
        for user in members
    ]
    shared = sorted(set.intersection(*(set(user.interests) for user in members)))
    friends = sum(pair.connection_type == "friend" for pair in pairs)
    explanation = f"{friends} friend connections and a shared time within everyone's budget."
    if shared:
        explanation += f" Everyone likes {', '.join(shared)}."
    return Group(
        member_ids=[user.id for user in members], compatibility_score=balanced(averages),
        pairing_scores=pairs, explanation=explanation,
    )


def score_activity(venue: Venue, members: list[Profile]) -> dict[str, float]:
    scores = {}
    for user in members:
        affinity = len(venue.tags.intersection(user.interests)) / len(venue.tags)
        savings = 1 - venue.cost_per_person / max(user.budget, 1)
        score = 0.3 + 0.5 * affinity + 0.2 * savings
        if user.music_priority and "music" in venue.tags:
            score = min(1, score + 0.1)
        scores[user.id] = round(score, 4)
    return scores
