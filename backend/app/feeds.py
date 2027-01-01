"""Live conditions for a drive, from free Korean public data services.

Each source fails on its own. A feed that is down, or that has no key, comes back as ``None``
so the view can say "unavailable" for that one thing, instead of losing the map or inventing
a number. ``services()`` says which ones are waiting for a key.
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
import time
import xml.etree.ElementTree as ET
from collections.abc import Awaitable
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, unquote

import httpx
import numpy as np

from visionsr.core.config import get_settings
from visionsr.driving.geo import LocalFrame, tm_to_lonlat

log = logging.getLogger(__name__)
# httpx logs every request URL at INFO, and Seoul's API carries the key in the path.
logging.getLogger("httpx").setLevel(logging.WARNING)

SEOUL_URL = "http://openapi.seoul.go.kr:8088"
WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
# http only: this host has no https endpoint.
BUS_URL = "http://ws.bus.go.kr/api/rest"
KMA_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0"
SIGNAL_URL = "https://apis.data.go.kr/B551982/rti"
ITS_URL = "https://openapi.its.go.kr:9443"
TTL_S = 60.0
DAY_S = 86_400.0

KST = timezone(timedelta(hours=9))
SEOUL_CODE = "1100000000"
# Seoul's parking and air lists carry no coordinates, only the district: (air zone, district).
DISTRICTS = {"teheran-ro": ("동남권", "강남구"), "sapyeong-daero": ("동남권", "서초구")}
BAD_ANSWER = (
    httpx.HTTPError,
    ET.ParseError,
    AttributeError,
    IndexError,
    KeyError,
    TypeError,
    ValueError,
)

_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_daily: dict[str, tuple[float, Any]] = {}  # intersections and bus routes hardly change


async def live_feeds(
    drive: dict[str, Any], transport: httpx.AsyncBaseTransport | None = None
) -> dict[str, Any]:
    cached = _cache.get(drive["id"])
    if cached and time.monotonic() - cached[0] < TTL_S:
        return cached[1]

    frame = LocalFrame(*drive["origin"])
    route = np.array(drive.get("route") or [[0.0, 0.0]], dtype=float)
    district = DISTRICTS.get(drive["id"])
    settings = get_settings()
    async with httpx.AsyncClient(timeout=6, transport=transport) as client:
        requests: dict[str, Awaitable[Any]] = {
            "traffic_speed_kmh": _link_speed(client, drive["links"]),
            "weather": _weather(client, frame),
        }
        # Only drives in Seoul have a district, and these services cover only the city.
        if district:
            requests["incidents"] = _incidents(client, frame)
            requests["parking"] = _parking(client, district[1])
            requests["air_quality"] = _air_quality(client, *district)
        if district and settings.data_go_kr_key:
            requests["signals"] = _signals(client, frame, route)
            requests["buses"] = _buses(client, frame)
        if settings.its_api_key:
            requests["its_traffic"] = _its_traffic(client, frame, route)
            requests["road_events"] = _road_events(client, frame, route)
            requests["cctv"] = _cctv(client, frame, route)
        answers = await asyncio.gather(
            *(_or_none(n.removesuffix("_speed_kmh"), r) for n, r in requests.items())
        )
    feeds: dict[str, Any] = dict.fromkeys(
        (
            "incidents",
            "parking",
            "air_quality",
            "signals",
            "buses",
            "its_traffic",
            "road_events",
            "cctv",
        )
    )
    feeds |= dict(zip(requests, answers, strict=True))
    feeds["sample_key"] = _sample_key()
    _cache[drive["id"]] = (time.monotonic(), feeds)
    return feeds


def services() -> list[dict[str, str | None]]:
    """What can be connected. "connected" means a key is set, not that it has been checked."""
    settings = get_settings()

    def entry(
        id: str, name: str, purpose: str, env: str | None, url: str, quota: str, status: str
    ) -> dict[str, str | None]:
        return {
            "id": id,
            "name": name,
            "purpose": purpose,
            "env": env,
            "signup_url": url,
            "quota": quota,
            "status": status,
        }

    def keyed(key: str) -> str:
        return "connected" if key.strip() else "needs_key"

    data_go = "VISIONSR_DATA_GO_KR_KEY"
    return [
        entry(
            "kma",
            "KMA village forecast",
            "Current weather and the next hours (Open-Meteo stands in without a key)",
            data_go,
            "https://www.data.go.kr/data/15084084/openapi.do",
            "10,000 calls a day (development account)",
            keyed(settings.data_go_kr_key),
        ),
        entry(
            "signals",
            "Nationwide live traffic signals",
            "Signal phases and remaining time near the drive",
            data_go,
            "https://www.data.go.kr/data/15157604/openapi.do",
            "5,000 calls a day (development account)",
            keyed(settings.data_go_kr_key),
        ),
        entry(
            "bus",
            "Seoul bus positions",
            "Live buses on routes stopping near the drive (also apply for stationinfo, 15000303)",
            data_go,
            "https://www.data.go.kr/data/15000332/openapi.do",
            "1,000 calls a day (development account)",
            keyed(settings.data_go_kr_key),
        ),
        entry(
            "seoul",
            "Seoul Open Data",
            "Link speeds, incidents, city parking and air quality",
            "VISIONSR_SEOUL_API_KEY",
            "https://data.seoul.go.kr/together/guide/useGuide.do",
            "Sample key: 5 rows a list. Free key: 1,000 rows a request",
            "sample" if _sample_key() else keyed(settings.seoul_api_key),
        ),
        entry(
            "its",
            "ITS national traffic",
            "Highway and national road speeds, events and CCTV",
            "VISIONSR_ITS_API_KEY",
            "https://www.its.go.kr/opendata/opendataList?service=traffic",
            "Free, limit not published",
            keyed(settings.its_api_key),
        ),
        entry(
            "open_meteo",
            "Open-Meteo",
            "Weather without a key",
            None,
            "https://open-meteo.com/en/terms",
            "Under 10,000 calls a day, non-commercial",
            "connected",
        ),
        entry(
            "nvidia",
            "NVIDIA NIM",
            "Hosted AI models for driving perception",
            "VISIONSR_NVIDIA_API_KEY",
            "https://build.nvidia.com",
            "Free developer tier, rate limited",
            keyed(settings.nvidia_api_key),
        ),
    ]


async def _or_none(name: str, request: Awaitable[Any]) -> Any:
    try:
        return await request
    except BAD_ANSWER as exc:
        # The type only: an httpx message quotes the URL, and the URL contains the key.
        log.warning("%s feed unavailable: %s", name, type(exc).__name__)
        return None


def _sample_key() -> bool:
    return get_settings().seoul_api_key == "sample"


async def _seoul(client: httpx.AsyncClient, path: str) -> list[dict[str, str]]:
    response = await client.get(f"{SEOUL_URL}/{get_settings().seoul_api_key}/xml/{path}")
    response.raise_for_status()
    root = ET.fromstring(response.content)
    code = root.findtext(".//CODE", "")
    if code not in ("INFO-000", "INFO-200"):  # 200 is "no rows", a valid answer
        raise ValueError(code)
    return [{field.tag: field.text or "" for field in row} for row in root.iter("row")]


async def _link_speed(client: httpx.AsyncClient, links: list[str]) -> float | None:
    """Mean current speed over the drive's links, or None where none are published."""
    answers = await asyncio.gather(*(_seoul(client, f"TrafficInfo/1/1/{link}") for link in links))
    speeds = [float(row["prcs_spd"]) for rows in answers for row in rows]
    return round(sum(speeds) / len(speeds), 1) if speeds else None


async def _incidents(client: httpx.AsyncClient, frame: LocalFrame) -> list[dict[str, Any]]:
    """The five published incidents nearest the drive."""
    incidents: list[dict[str, Any]] = []
    for row in await _seoul(client, f"AccInfo/1/{5 if _sample_key() else 1000}/"):
        lonlat = tm_to_lonlat(float(row["grs80tm_x"]), float(row["grs80tm_y"]))
        distance = float(np.linalg.norm(frame.to_xy(np.array(lonlat)))) / 1000
        text = " ".join(row["acc_info"].split())
        incidents.append({"text": text, "distance_km": round(distance, 1)})
    return sorted(incidents, key=lambda i: i["distance_km"])[:5]


async def _parking(client: httpx.AsyncClient, district: str) -> list[dict[str, Any]]:
    """City-run car parks of the drive's district that report a live count."""
    rows = await _seoul(
        client, f"GetParkingInfo/1/{5 if _sample_key() else 1000}/{quote(district)}"
    )
    lots = []
    for row in rows:
        if row.get("PRK_STTS_YN") != "1":  # no live link: the count would be a stale zero
            continue
        capacity, parked = int(float(row["TPKCT"])), int(float(row["NOW_PRK_VHCL_CNT"]))
        lots.append(
            {
                "name": row["PKLT_NM"],
                "address": row["ADDR"],
                "capacity": capacity,
                "free": max(capacity - parked, 0),
                "updated_at": row["NOW_PRK_VHCL_UPDT_TM"],
            }
        )
    return lots


async def _air_quality(client: httpx.AsyncClient, zone: str, district: str) -> dict[str, Any]:
    path = f"RealtimeCityAir/1/1/{quote(zone)}/{quote(district)}"
    row = (await _seoul(client, path))[0]
    return {
        "station": row["MSRSTN_NM"],
        "pm10": float(row["PM"]),
        "pm2_5": float(row["FPM"]),
        "grade": row.get("CAI_GRD") or None,
        "measured_at": row["MSRMT_DT"],
    }


def kma_grid(lat: float, lon: float) -> tuple[int, int]:
    """KMA's 5 km forecast grid: its published Lambert conformal conic projection."""
    re_grid = 6371.00877 / 5.0
    slat1, slat2, olat, olon = np.radians([30.0, 60.0, 38.0, 126.0])
    sn = np.log(np.cos(slat1) / np.cos(slat2)) / np.log(
        np.tan(np.pi / 4 + slat2 / 2) / np.tan(np.pi / 4 + slat1 / 2)
    )
    sf = np.tan(np.pi / 4 + slat1 / 2) ** sn * np.cos(slat1) / sn
    ro = re_grid * sf / np.tan(np.pi / 4 + olat / 2) ** sn
    ra = re_grid * sf / np.tan(np.pi / 4 + np.radians(lat) / 2) ** sn
    theta = sn * (np.radians(lon) - olon)
    return int(ra * np.sin(theta) + 43 + 0.5), int(ro - ra * np.cos(theta) + 136 + 0.5)


def kma_base(now: datetime, forecast: bool) -> tuple[str, str]:
    """base_date and base_time of the newest published run.

    Observations are stamped HH00 and published from HH:10, forecasts HH30 from HH:45.
    """
    run = now.astimezone(KST) - timedelta(minutes=45 if forecast else 10)
    return run.strftime("%Y%m%d"), run.strftime("%H30" if forecast else "%H00")


def kma_rain_mm(value: str) -> float:
    """RN1 is a number, or text: "강수없음", "1.0mm", "1mm 미만", "30.0~50.0mm"."""
    if value in ("강수없음", "-", ""):
        return 0.0
    # A range or "under 1 mm" is reported as the first number in it.
    number = re.search(r"-?\d+(\.\d+)?", value)
    if number is None or not 0 <= float(number[0]) < 900:  # 900 and up mean "missing"
        raise ValueError("RN1")
    return float(number[0])


KMA_PRECIPITATION = {0: "none", 1: "rain", 2: "sleet", 3: "snow", 5: "rain", 6: "sleet", 7: "snow"}


def _kma_values(values: dict[str, str]) -> dict[str, Any]:
    def number(name: str) -> float:
        value = float(values[name])
        if not math.isfinite(value) or abs(value) >= 900:
            raise ValueError(name)
        return value

    return {
        "temperature_c": number("T1H"),
        "precipitation_mm": kma_rain_mm(values["RN1"]),
        "precipitation_type": KMA_PRECIPITATION[int(values["PTY"])],
        "wind_mps": number("WSD"),
        "wind_from_deg": number("VEC"),
        "humidity": number("REH"),
    }


def _data_go_key() -> str:
    """data.go.kr issues an encoded and a decoded key. httpx encodes, so send the decoded one."""
    key = get_settings().data_go_kr_key
    return unquote(key) if "%" in key else key


async def _data_go(client: httpx.AsyncClient, url: str, **params: Any) -> dict[str, Any]:
    """The body of a data.go.kr JSON answer. Key errors arrive as XML, which fails to parse."""
    response = await client.get(url, params={"serviceKey": _data_go_key(), **params})
    response.raise_for_status()
    answer = response.json()
    answer = answer.get("response", answer)
    if answer["header"]["resultCode"] not in ("00", "0", "K0"):
        raise ValueError("resultCode")
    return answer["body"]


def _items(body: dict[str, Any]) -> list[dict[str, Any]]:
    items = body.get("items") or []
    if isinstance(items, dict):
        items = items.get("item") or []
    return [items] if isinstance(items, dict) else items


async def _kma(client: httpx.AsyncClient, frame: LocalFrame) -> dict[str, Any]:
    nx, ny = kma_grid(frame.lat0, frame.lon0)
    now = datetime.now(KST)

    async def run(operation: str, forecast: bool) -> list[dict[str, Any]]:
        date, hour = kma_base(now, forecast)
        body = await _data_go(
            client,
            f"{KMA_URL}/{operation}",
            dataType="JSON",
            numOfRows=100,
            base_date=date,
            base_time=hour,
            nx=nx,
            ny=ny,
        )
        return _items(body)

    async def next_hours() -> list[dict[str, Any]]:
        hours: dict[str, dict[str, str]] = {}
        for item in await run("getUltraSrtFcst", True):
            when = item["fcstDate"] + item["fcstTime"]
            hours.setdefault(when, {})[item["category"]] = str(item["fcstValue"])
        return [
            {"time": datetime.strptime(when, "%Y%m%d%H%M").replace(tzinfo=KST).isoformat()}
            | _kma_values(values)
            for when, values in sorted(hours.items())
        ]

    observed, forecast = await asyncio.gather(
        run("getUltraSrtNcst", False), _or_none("forecast", next_hours())
    )
    current = _kma_values({item["category"]: str(item["obsrValue"]) for item in observed})
    return current | {"visibility_m": None, "source": "KMA", "forecast": forecast}


async def _weather(client: httpx.AsyncClient, frame: LocalFrame) -> dict[str, Any]:
    if get_settings().data_go_kr_key:
        weather = await _or_none("KMA", _kma(client, frame))
        if weather:
            return weather
    return await _open_meteo(client, frame)


def _wmo_precipitation(code: int) -> str:
    if code in (71, 73, 75, 77, 85, 86):
        return "snow"
    if code in (56, 57, 66, 67):  # freezing drizzle and rain
        return "sleet"
    return "rain" if code >= 51 else "none"


async def _open_meteo(client: httpx.AsyncClient, frame: LocalFrame) -> dict[str, Any]:
    fields = {
        "temperature_c": "temperature_2m",
        "precipitation_mm": "precipitation",
        "visibility_m": "visibility",
        "wind_mps": "wind_speed_10m",
        "wind_from_deg": "wind_direction_10m",
        "humidity": "relative_humidity_2m",
    }
    response = await client.get(
        WEATHER_URL,
        params={
            "latitude": round(frame.lat0, 2),
            "longitude": round(frame.lon0, 2),
            "current": ",".join([*fields.values(), "weather_code"]),
            "wind_speed_unit": "ms",
        },
    )
    response.raise_for_status()
    current = response.json()["current"]
    weather = {name: current.get(source) for name, source in fields.items()}
    for name, value in weather.items():
        if type(value) not in (float, int) or not math.isfinite(value):
            weather[name] = None
    if weather["temperature_c"] is None or weather["precipitation_mm"] is None:
        raise ValueError("current")
    if weather["precipitation_mm"] < 0:
        raise ValueError("precipitation")
    code = current.get("weather_code")
    if type(code) is not int or not 0 <= code <= 99:
        code = None
    return weather | {
        "precipitation_type": None if code is None else _wmo_precipitation(code),
        "source": "Open-Meteo",
        "forecast": None,
    }


def _route_distance(frame: LocalFrame, route: np.ndarray, lon: Any, lat: Any) -> float:
    """Metres from a position to the nearest route point."""
    xy = frame.to_xy(np.array([float(lon), float(lat)]))
    return float(np.linalg.norm(route - xy, axis=-1).min())


async def _pages(client: httpx.AsyncClient, operation: str, limit: int) -> Any:
    """Rows of a signal list, a page of 1000 at a time."""
    for page in range(1, limit + 1):
        body = await _data_go(
            client,
            f"{SIGNAL_URL}/{operation}",
            type="json",
            stdgCd=SEOUL_CODE,
            pageNo=page,
            numOfRows=1000,
        )
        rows = _items(body)
        yield rows
        if not rows or page * 1000 >= int(body["totalCount"]):
            return


APPROACHES = {
    "nt": "north",
    "ne": "northeast",
    "et": "east",
    "se": "southeast",
    "st": "south",
    "sw": "southwest",
    "wt": "west",
    "nw": "northwest",
}
MOVEMENTS = {
    "Stsg": "straight",
    "Ltsg": "left",
    "Utsg": "uturn",
    "Pdsg": "pedestrian",
    "Bssg": "bus",
    "Bcsg": "bicycle",
}


def _approaches(row: dict[str, Any]) -> dict[str, Any]:
    approaches: dict[str, Any] = {}
    for prefix, side in APPROACHES.items():
        for code, movement in MOVEMENTS.items():
            state = row.get(f"{prefix}{code}SttsNm")
            if not state:
                continue
            raw = row.get(f"{prefix}{code}RmndCs")
            # Not verified against a real answer (needs a key). The spec calls the unit
            # "centiseconds", but its example 36001 is SAE J2735's "unknown" in tenths of a
            # second, so tenths are assumed.
            left = float(raw) / 10 if raw not in (None, "") else None
            if left is not None and not 0 <= left < 3600:
                left = None
            approaches.setdefault(side, {})[movement] = {"state": state, "remaining_s": left}
    return approaches


async def _signals(
    client: httpx.AsyncClient, frame: LocalFrame, route: np.ndarray
) -> list[dict[str, Any]]:
    """Live phases of the intersections on the route (data.go.kr 15157604).

    Fields follow the published spec; no answer has been seen with a real key. A remaining
    time is as old as ``updated_at``, and the answer is cached for a minute.
    """
    key = f"signals:{frame.lat0},{frame.lon0}"
    cached = _daily.get(key)
    if cached and time.monotonic() - cached[0] < DAY_S:
        near = cached[1]
    else:
        near = {}
        async for rows in _pages(client, "crsrd_map_info", 20):
            for row in rows:
                lon, lat = row.get("mapCtptIntLot"), row.get("mapCtptIntLat")
                if lon and lat and (away := _route_distance(frame, route, lon, lat)) <= 60:
                    near[row["crsrdId"]] = {"name": row.get("crsrdNm") or "", "distance_m": away}
        _daily[key] = (time.monotonic(), near)
    if not near:
        return []
    latest: dict[str, dict[str, Any]] = {}
    # The signal list cannot be asked for one intersection, so it is paged until all are seen.
    async for rows in _pages(client, "tl_drct_info", 5):
        for row in rows:
            id = row["crsrdId"]
            if id in near and row["totDt"] >= latest.get(id, {}).get("totDt", ""):
                latest[id] = row
        if len(latest) == len(near):
            break
    return [
        {
            "id": id,
            "name": near[id]["name"],
            "distance_m": round(near[id]["distance_m"]),
            "updated_at": row["totDt"],
            "approaches": _approaches(row),
        }
        for id, row in latest.items()
    ]


async def _bus(client: httpx.AsyncClient, path: str, **params: Any) -> list[dict[str, str]]:
    response = await client.get(
        f"{BUS_URL}/{path}", params={"serviceKey": _data_go_key(), **params}
    )
    response.raise_for_status()
    root = ET.fromstring(response.content)
    code = root.findtext(".//headerCd", "")
    if code not in ("0", "4"):  # 4 is "no result"
        raise ValueError("headerCd")
    return [{field.tag: field.text or "" for field in item} for item in root.iter("itemList")]


async def _buses(client: httpx.AsyncClient, frame: LocalFrame) -> list[dict[str, Any]]:
    """Buses now running on two of the routes that stop near the drive's start."""
    key = f"routes:{frame.lat0},{frame.lon0}"
    cached = _daily.get(key)
    if cached and time.monotonic() - cached[0] < DAY_S:
        routes = cached[1]
    else:
        stops = await _bus(
            client, "stationinfo/getStationByPos", tmX=frame.lon0, tmY=frame.lat0, radius=500
        )
        routes = {}
        for stop in [s for s in stops if s.get("arsId", "0") != "0"][:2]:
            for row in await _bus(client, "stationinfo/getRouteByStation", arsId=stop["arsId"]):
                routes[row["busRouteId"]] = row["busRouteNm"]
        # Two routes only: every route costs one of the day's 1,000 calls each minute.
        routes = dict(list(routes.items())[:2])
        _daily[key] = (time.monotonic(), routes)
    answers = await asyncio.gather(
        *(_bus(client, "buspos/getBusPosByRtid", busRouteId=id) for id in routes)
    )
    buses = []
    for name, rows in zip(routes.values(), answers, strict=True):
        for row in rows:
            x, y = frame.to_xy(np.array([float(row["gpsX"]), float(row["gpsY"])]))
            if np.hypot(x, y) <= 2000:
                buses.append(
                    {
                        "route": name,
                        "plate": row.get("plainNo", ""),
                        "x": round(float(x), 1),
                        "y": round(float(y), 1),
                    }
                )
    return buses


async def _its(
    client: httpx.AsyncClient,
    operation: str,
    frame: LocalFrame,
    route: np.ndarray,
    **params: Any,
) -> dict[str, Any]:
    """An ITS answer for the box around the route, widened by about 500 m."""
    degrees = np.array([1 / (111_320 * np.cos(np.radians(frame.lat0))), 1 / 110_900])
    low = np.array([frame.lon0, frame.lat0]) + (route.min(axis=0) - 500) * degrees
    high = np.array([frame.lon0, frame.lat0]) + (route.max(axis=0) + 500) * degrees
    response = await client.get(
        f"{ITS_URL}/{operation}",
        params={
            "apiKey": get_settings().its_api_key,
            "getType": "json",
            "minX": f"{low[0]:.6f}",
            "maxX": f"{high[0]:.6f}",
            "minY": f"{low[1]:.6f}",
            "maxY": f"{high[1]:.6f}",
            **params,
        },
    )
    response.raise_for_status()
    return response.json()


# The ITS fields are the ones its pages list; the JSON wrapping around them is not verified
# without a key.
async def _its_traffic(
    client: httpx.AsyncClient, frame: LocalFrame, route: np.ndarray
) -> dict[str, Any] | None:
    """Mean speed of the national-network links around the route."""
    answer = await _its(
        client, "trafficInfo", frame, route, type="all", routeNo="all", drcType="all"
    )
    speeds = [float(row["speed"]) for row in _items(answer["body"])]
    if not speeds:
        return None
    return {"speed_kmh": round(sum(speeds) / len(speeds), 1), "links": len(speeds)}


async def _road_events(
    client: httpx.AsyncClient, frame: LocalFrame, route: np.ndarray
) -> list[dict[str, Any]]:
    answer = await _its(client, "eventInfo", frame, route, type="all", eventType="all")
    events = [
        {
            "type": row["eventType"],
            "text": " ".join((row.get("message") or row["eventType"]).split()),
            "distance_km": round(
                _route_distance(frame, route, row["coordX"], row["coordY"]) / 1000, 1
            ),
        }
        for row in _items(answer["body"])
    ]
    return sorted(events, key=lambda e: e["distance_km"])[:5]


async def _cctv(
    client: httpx.AsyncClient, frame: LocalFrame, route: np.ndarray
) -> list[dict[str, Any]]:
    """Cameras of highways and national roads only; city streets have none here."""
    answers = await asyncio.gather(
        *(_its(client, "cctvInfo", frame, route, type=kind, cctvType=4) for kind in ("its", "ex"))
    )
    cameras = []
    for answer in answers:
        answer = answer["response"]
        rows = answer.get("data") or []
        for row in [rows] if isinstance(rows, dict) else rows:
            away = _route_distance(frame, route, row["coordx"], row["coordy"])
            url = row["cctvurl"]
            if url.startswith("https://"):
                cameras.append(
                    {"name": row["cctvname"], "url": url, "distance_km": round(away / 1000, 1)}
                )
    return sorted(cameras, key=lambda c: c["distance_km"])[:5]
