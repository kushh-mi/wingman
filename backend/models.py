from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator

Mode = Literal["wingman", "layover"]


class TravelPlan(BaseModel):
    city: str
    arrival: datetime
    departure: datetime


class User(BaseModel):
    id: str
    name: str
    age: int = Field(ge=18)
    city: str
    interests: list[str]
    favorite_artists: list[str] = Field(default_factory=list)
    friends: list[str]
    matches: list[str]
    budget: int
    availability: list[datetime]
    travel_plans: list[TravelPlan]


class Profile(User):
    opted_in: bool
    music_priority: bool = False


class PairScore(BaseModel):
    user_a: str
    user_b: str
    score: float
    connection_type: str


class Group(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    member_ids: list[str]
    compatibility_score: float
    pairing_scores: list[PairScore]
    explanation: str


class Activity(BaseModel):
    id: str
    name: str
    city: str
    description: str
    start_time: datetime
    cost_per_person: int
    currency: str

    def has_started(self) -> bool:
        return self.start_time <= datetime.now(timezone.utc)


class Venue(Activity):
    capacity: int
    tags: set[str]


class Plan(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    version: int = 1
    group_id: str
    member_ids: list[str]
    activity: Activity
    group_score: float
    individual_scores: dict[str, float]
    approvals: dict[str, bool]


class AgentDecision(BaseModel):
    agent_id: str
    decision: Literal["accept", "reject", "counteroffer"]
    reason: str
    proposal: Activity | None = None
    responds_to: str | None = None


class ModalMetrics(BaseModel):
    tasks_completed: int
    execution_ms: int
    execution_mode: Literal["modal", "local"]


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Preferences(Request):
    interests: list[Annotated[str, Field(min_length=1, max_length=40)]] = Field(min_length=1, max_length=12)
    artists: list[Annotated[str, Field(min_length=1, max_length=120)]] = Field(default_factory=list, max_length=5)
    blocked_slots: list[AwareDatetime] = Field(default_factory=list, max_length=24)
    arrival: AwareDatetime | None = None
    departure: AwareDatetime | None = None

    @field_validator("interests")
    @classmethod
    def normalize(cls, values: list[str]) -> list[str]:
        return list(dict.fromkeys(value.lower() for value in values))


class MatchRequest(Request):
    mode: Mode
    city: str = Field(min_length=1)
    seed_user_ids: list[str] = Field(max_length=4)
    preferences: Preferences | None = None

    @field_validator("seed_user_ids")
    @classmethod
    def unique_seeds(cls, ids: list[str]) -> list[str]:
        if len(set(ids)) != len(ids):
            raise ValueError("Seed users must be distinct")
        return ids


class NegotiateRequest(Request):
    group_id: str


class BookRequest(Request):
    plan_id: str
    version: StrictInt = Field(ge=1)


class ApproveRequest(BookRequest):
    user_id: str
    approved: StrictBool


class ReplanRequest(Request):
    plan_id: str
    disruption: Literal["venue_cancelled", "participant_withdrawn"]
    user_id: str | None = None


class Users(BaseModel):
    users: list[User]


class Matches(BaseModel):
    groups: list[Group]
    modal_metrics: ModalMetrics


class PlanResponse(BaseModel):
    plan: Plan


class Replanned(PlanResponse):
    negotiation_log: list[AgentDecision]


class Negotiated(Replanned):
    modal_metrics: ModalMetrics


class Reservation(BaseModel):
    reservation_id: str = Field(default_factory=lambda: f"sandbox-{uuid4().hex}")
    status: str = "confirmed"
    booking_mode: Literal["sandbox"] = "sandbox"
