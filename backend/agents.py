"""Four independent ballots, with a shared tally and no private cross-agent messages."""

import json
import os
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from typing import Literal

from anthropic import Anthropic, AnthropicError
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .models import Activity, AgentDecision, Profile, Venue


class Vote(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    decision: Literal["accept", "reject", "counteroffer"]
    reason: str = Field(min_length=1, max_length=250)
    alternative_id: str | None = None


def fixture_vote(user: Profile, options: list[Venue], scores: dict, tally: dict) -> Vote:
    current = options[0]
    favorite = max(options, key=lambda item: scores[item.id][user.id])
    gain = scores[favorite.id][user.id] - scores[current.id][user.id]
    if not tally and gain > 0.15:
        return Vote(
            decision="counteroffer", alternative_id=favorite.id,
            reason=f"[Fixture] I prefer {favorite.name} for {favorite.description.lower()}.",
        )
    return Vote(
        decision="accept",
        reason=f"[Fixture] {current.name} fits my schedule and budget. "
        + ("I can go with the group." if tally else current.description + "."),
    )


def claude_vote(client: Anthropic, user: Profile, options: list[Venue], tally: dict) -> Vote:
    context = {
        "interests": user.interests,
        "budget": user.budget,
        "current_id": options[0].id,
        "feasible_activities": [Activity.model_validate(v.model_dump()).model_dump(mode="json") for v in options],
        "previous_votes_by_activity": tally,
    }
    response = client.messages.create(
        model=os.getenv("ANTHROPIC_MODEL", "claude-haiku-4-5"),
        max_tokens=300,
        system=(
            "Represent one participant. All listed activities fit everyone's schedule and budget. "
            "Accept the current activity if suitable, counteroffer a different listed ID only for "
            "a meaningful improvement, or reject the current activity. Consider the previous votes "
            "and compromise if possible. Give one short public reason without private details or "
            "budget limits. A vote is advisory only."
        ),
        messages=[{"role": "user", "content": json.dumps(context)}],
        tools=[{
            "name": "vote",
            "description": "Cast a vote. Provide alternative_id only for a counteroffer.",
            "input_schema": Vote.model_json_schema(),
        }],
        tool_choice={"type": "tool", "name": "vote", "disable_parallel_tool_use": True},
    )
    calls = [block for block in response.content if block.type == "tool_use" and block.name == "vote"]
    if len(calls) != 1:
        raise ValueError("Expected a single vote")
    return Vote.model_validate(calls[0].input)


def negotiate(
    members: list[Profile], options: list[Venue], scores: dict[str, dict[str, float]],
) -> tuple[Venue, list[AgentDecision]]:
    mode = os.getenv("AGENT_MODE", "fixture")
    if mode == "fixture":
        return ballot(members, options, scores, None)
    if mode != "claude" or not os.getenv("ANTHROPIC_API_KEY"):
        raise HTTPException(503, "Configure Claude with ANTHROPIC_API_KEY or set AGENT_MODE=fixture")
    try:
        with Anthropic(timeout=15, max_retries=1) as client:
            return ballot(members, options, scores, client)
    except (AnthropicError, ValueError) as exc:
        raise HTTPException(502, "Claude failed to return valid decisions for all participants") from exc


def ballot(
    members: list[Profile], options: list[Venue], scores: dict[str, dict[str, float]],
    client: Anthropic | None,
) -> tuple[Venue, list[AgentDecision]]:
    log = []
    tally = {}
    balance_rank = {venue.id: index for index, venue in enumerate(options)}

    def decide(user: Profile) -> AgentDecision:
        if client is None:
            vote = fixture_vote(user, options, scores, tally)
        else:
            vote = claude_vote(client, user, options, tally)
        proposal = options[0]
        if vote.decision == "counteroffer":
            proposal = next((v for v in options[1:] if v.id == vote.alternative_id), None)
            if proposal is None:
                raise ValueError("Invalid counteroffer")
        elif vote.alternative_id is not None:
            raise ValueError("Only counteroffers can specify an alternative")
        return AgentDecision(
            agent_id=user.id, decision=vote.decision, reason=vote.reason, proposal=proposal,
        )

    with ThreadPoolExecutor(max_workers=4) as pool:
        for _ in range(3):
            votes = list(pool.map(decide, members))
            log.extend(votes)
            if all(v.decision == "accept" for v in votes):
                return options[0], log

            tally = Counter(v.proposal.id for v in votes if v.decision != "reject")
            if any(v.decision == "reject" for v in votes):
                options = options[1:]
            if not options:
                break
            # In a tie, keep the more balanced option first.
            options = sorted(options, key=lambda v: (-tally[v.id], balance_rank[v.id]))
    raise HTTPException(409, "Agents could not agree on an activity. Try another group.")
