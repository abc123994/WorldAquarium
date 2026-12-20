"""Read-only projection of the R2 authority for the native wallpaper."""
import argparse
import json
import math
import re
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root / "desktop_app")]
from world import DAY_SECONDS, SCHEMA, atomic_json, digest
from sync_client import SyncClient

MAX_FISH = 42
# Stable mesh order. Motion classes (surface, open, schooling, root, plant, bed)
# are independent of mesh indices. Ages and maturity are authoritative hours.
CODES = "PN CM TA CH SF RM MA MF AO HM OB".split()
MOTION = dict(zip(CODES, (5,4,0,2,4,5,4,3,3,5,0)))
def actor(a):
    code=a["species"]
    return dict(id=a["id"],species=code,kind=MOTION[code],visualKind=CODES.index(code),
                lengthCM=a["length_cm"],cell=a["zone"][0],stage=a["stage"],
                age=a["age"],maturity=a["maturity_hours"],count=a["count"],
                deep=a["zone"].startswith("P"),adult=a["stage"]=="A",member=0)


def lighting(elapsed, period=DAY_SECONDS):
    # Dawn 05–07, dusk 17–19. A smoothstep keeps both plateaus continuous.
    minute = int(elapsed * 1440 // period) % 1440
    u = max(0., min(1., (abs(elapsed * 24 / period - 12) - 5) / 2))
    return dict(minute=minute, night=not 360 <= minute < 1080,
                darkness=u*u*(3-2*u))


def water_level(day):
    phase = day % 365
    keys = [(0,0.),(35,.20),(120,.52),(215,1.),(275,.84),(340,.13),(365,0.)]
    for (x,y),(u,v) in zip(keys,keys[1:]):
        if phase<u:
            return y+(phase-x)/(u-x)*(v-y)


def valid_hunts(view):
    """Only confirmed, unique kills in the visible window; no inferred attacks."""
    seen, victims, events = set(), set(), []
    alive = {a['id'] for a in view['actors']}
    for e in view.get('predation_events') or []:
        if not isinstance(e, dict): continue
        try:
            i,t,a,b=e['event_id'],e['time'],e['pred_id'],e['prey_id']
            if not all(type(v) is str and v for v in (i,a,b)): continue
            death=view['deaths'].get(b)
            if (type(t) is not int or not 0<=t<view['day']*24 or not re.fullmatch(str(t)+r':\d+',i)
                or not re.fullmatch(r'[ABC]2?',e['layer']) or e['result']!='accepted'
                or a==b or b in alive or not death or death.get('cause')!='caught'
                or death.get('day')!=t//24 or i in seen or b in victims
                or e['pred_species'] not in CODES or e['prey_species'] not in CODES
                or not all(type(v) in (float,int) and math.isfinite(v) and 0<v<10000
                           for v in (e['pred_cm'],e['prey_cm']))): continue
            seen.add(i); victims.add(b);events.append(e)
        except (TypeError,KeyError,ValueError,OverflowError,AttributeError):
            continue
    return events[-32:]


def project(view, events=(), revision=0):
    day = view["day"]
    actors = sorted(view["actors"], key=lambda a: a["id"])
    # Tracking is keyed by identity, not by the finite mesh-instance list.
    trackable = [actor(a) for a in actors if a["stage"] != "E"]
    fish = []
    for member in range(12):
        for animal in trackable:
            # P is local and trackable, but outside the fixed W camera.
            if animal["deep"]:
                continue
            if member < animal["count"]:
                fish.append(dict(animal, member=member))
            if len(fish) == MAX_FISH:
                break
        if len(fish) == MAX_FISH:
            break
    pool = view["pools"]["window"]
    # Bounded visual proxies, not measured densities.
    water = view.get("water", water_level(day))
    food = min(1.,pool["moina"]/(2.0))
    film = min(1.,pool["biofilm"]/(360.))
    litter = min(1.,pool["detritus"]/1800.)
    sediment = min(1.,.16+.32*litter+.42*water+.09*math.sin(day*.061))
    return dict(water=water, food=food, film=film, litter=litter, sediment=sediment,
                deepFood=min(1.,view["pools"]["deep"]["moina"]/(2.0)),
                deepFilm=min(1.,view["pools"]["deep"]["biofilm"]/(360.)),
                schema="world-aquarium.wallpaper.v1", day=day,
                actors=[a["id"] for a in actors], fish=fish, revision=revision,
                trackable=trackable, deaths=view.get("deaths", {}),
                flood=120 <= day % 365 <= 260, **lighting(DAY_SECONDS // 2),
                predation_events=valid_hunts(view), digest=digest(view),
                population=view["population"], moina=view["pools"]["window"]["moina"],
                catalog=CODES)


def from_file(path):
    """Explicit file input accepts a projected scene or an R2 /state response."""
    data = json.loads(path.read_text())
    if data.get("schema") == "world-aquarium.wallpaper.v1":
        return data
    if data.get("schema") != SCHEMA or digest(data["ecology"]) != data["digest"]:
        raise ValueError("expected R2 state or wallpaper snapshot")
    return dict(project(data["ecology"], revision=data["revision"]),
                day_anchor_utc=data["day_anchor_utc"], day_seconds=data["day_seconds"],
                **lighting(data["elapsed_seconds"], data["day_seconds"]))


def offline_scene(directory, fallback, now):
    """Extrapolate the clock only. Never simulate visits or write an estimate."""
    cache = directory / "last-confirmed.json"
    if cache.exists():
        scene = json.loads(cache.read_text())
    else:
        try:
            scene = from_file(fallback)
        except (OSError, ValueError, KeyError, TypeError):
            # No confirmed R2 data yet: display the river without invented actors.
            scene = dict(schema="world-aquarium.wallpaper.v1", actors=[], fish=[],
                         trackable=[], deaths={}, catalog=CODES, population={},
                         day=0, water=0., food=0., film=0., litter=0., sediment=0.,
                         moina=0., digest="", revision=0, flood=False, **lighting(0))
    anchor = scene.get("day_anchor_utc")
    if anchor is not None:
        period = scene.get("day_seconds") or DAY_SECONDS
        days, elapsed = divmod(max(0, int(now) - anchor), period)
        day = scene["day"] + days
        scene.update(day=day, elapsed_seconds=elapsed, water=water_level(day),
                     flood=120 <= day % 365 <= 260, **lighting(elapsed, period))
    return dict(scene, online=False, estimated=True, pending=0)


def synchronize(base, directory, fallback):
    directory.mkdir(parents=True, exist_ok=True)
    cache = directory / "last-confirmed.json"
    try:
        state = SyncClient(base).pull()
        scene = project(state["ecology"], revision=state["revision"])
        if scene["day"] != state["world_day"] or state["day_seconds"] != DAY_SECONDS:
            raise ValueError("inconsistent R2 clock")
        scene.update(day_anchor_utc=state["day_anchor_utc"], day_seconds=state["day_seconds"])
    except (OSError, ValueError, KeyError, TypeError) as error:
        print("Authority unavailable:", error, file=sys.stderr)
        return offline_scene(directory, fallback, time.time())
    # Keep the stable projection separate from the continuously changing light.
    try:
        previous = json.loads(cache.read_text())
    except (OSError, ValueError):
        previous = None
    if previous != scene:
        atomic_json(cache, scene)
    elapsed = state["elapsed_seconds"]
    return dict(scene, online=True, estimated=False, pending=0,
                elapsed_seconds=elapsed, **lighting(elapsed, DAY_SECONDS))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shared_world", type=Path)
    parser.add_argument("--previous-day", type=int)
    parser.add_argument("--server")
    parser.add_argument("--directory", type=Path)
    args = parser.parse_args()
    if args.server:
        if not args.directory:
            parser.error("missing --directory")
        print(json.dumps(synchronize(args.server, args.directory, args.shared_world)))
    else:
        scene = from_file(args.shared_world)
        print(json.dumps(scene))


if __name__ == "__main__":
    main()
