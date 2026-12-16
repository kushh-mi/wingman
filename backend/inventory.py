"""Synthetic profiles and 90-minute venue slots for the next two weekends."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .models import Profile, TravelPlan, Venue

CITIES = {
    "New York": ("America/New_York", "USD"),
    "San Francisco": ("America/Los_Angeles", "USD"),
    "London": ("Europe/London", "GBP"),
}
NAMES = [
    "Maya", "Leo", "Priya", "Noah", "Amara", "Eli", "Zoe", "Kai", "Nina", "Theo",
    "Jules", "Asha", "Omar", "Ivy", "Ravi", "Luna", "Sam", "Mei", "Ben", "Ada",
    "Isla", "Arun", "Cleo", "Alex", "Iris", "Rio", "Tara", "Max", "Esme", "Jo",
]
INTERESTS = [
    ["music", "food", "art"], ["food", "games", "music"],
    ["art", "crafts", "food"], ["music", "games", "outdoors"],
    ["outdoors", "art", "music"], ["crafts", "art", "games"],
    ["food", "outdoors", "games"], ["music", "crafts", "food"],
    ["art", "games", "food"], ["games", "music", "crafts"],
]
# Synthetic favorites for the music fans in each circle.
ARTISTS = {
    0: ["Lorde", "Clairo", "Hozier"],
    1: ["Frank Ocean", "SZA", "Radiohead"],
    3: ["Kendrick Lamar", "Tyler, The Creator", "The Weeknd"],
    4: ["Taylor Swift", "Billie Eilish", "Chappell Roan"],
    7: ["Daft Punk", "Charli xcx", "Tame Impala"],
    9: ["Beyoncé", "Rihanna", "Adele"],
}

# Name, description, start hour, price, capacity, interest tags
SLOTS = [
    ("Lantern Market", "A guided tasting at the night market", 18, 22, 8, {"food", "outdoors"}),
    ("Side B", "Vinyl listening party with small plates", 19, 29, 6, {"music", "food"}),
    ("Color Wheel", "Paint pottery in a shared studio", 18, 32, 4, {"art", "crafts"}),
    ("Your Turn", "Cooperative board games and snacks", 19, 16, 8, {"games", "food"}),
    ("River Stage", "Open-air acoustic set by the river", 20, 24, 6, {"outdoors", "music"}),
    ("Open Studio", "A sketch walk through a sculpture garden", 18, 12, 8, {"art", "outdoors"}),
    ("Chef's Table", "Seasonal tasting menu", 19, 85, 6, {"food"}),
    ("Duet", "Private karaoke booth", 18, 12, 2, {"music"}),
]
DURATION = timedelta(minutes=90)


def seed(today: date) -> tuple[dict[str, Profile], list[Venue]]:
    saturday = today + timedelta(days=(5 - today.weekday()) % 7 or 7)
    cities = list(CITIES)
    users = {}
    venues = []

    def local(city: str, day: date, hour: int) -> datetime:
        return datetime.combine(day, time(hour), ZoneInfo(CITIES[city][0]))

    for i, city in enumerate(cities):
        for week in (0, 1):
            day = saturday + timedelta(weeks=week)
            for index, (name, description, hour, price, capacity, tags) in enumerate(SLOTS):
                venues.append(Venue(
                    id=f"v{i}-{week}-{index}", name=name, description=description,
                    city=city, start_time=local(city, day, hour), cost_per_person=price,
                    currency=CITIES[city][1], capacity=capacity, tags=tags,
                ))

        ids = [f"u{i * 10 + j + 1:02}" for j in range(10)]
        for j, user_id in enumerate(ids):
            # Two circles of friends linked by reciprocal matches.
            friends = [other for k, other in enumerate(ids) if k != j and k % 2 == j % 2]
            matches = [ids[j ^ 1], ids[(j + (3 if j % 2 == 0 else -3)) % 10]]
            destination = cities[(i + (1 if j < 6 else 2)) % len(cities)]
            trip = saturday + timedelta(weeks=1)
            hours = [18, 19, 20] if j < 6 else [18, 19]
            users[user_id] = Profile(
                id=user_id, name=NAMES[i * 10 + j], age=24 + (i * 3 + j * 7) % 13,
                city=city, friends=friends, matches=matches, interests=INTERESTS[j],
                favorite_artists=ARTISTS.get(j, []),
                budget=[45, 38, 33, 40, 28, 50, 34, 26, 35, 42][j],
                availability=[local(city, saturday, hour) for hour in hours]
                + [local(destination, trip, hour) for hour in hours],
                travel_plans=[TravelPlan(
                    city=destination, arrival=local(destination, trip, 14 + j % 5),
                    departure=local(destination, trip, 20 + j % 4),
                )],
                opted_in=j != 9,
            )
    return users, venues
