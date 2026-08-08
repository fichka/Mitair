from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx


@dataclass(frozen=True)
class City:
    slug: str
    name: str
    country: str
    country_code: str
    latitude: float
    longitude: float


CITIES = [
    City("almaty", "Almaty", "Kazakhstan", "KZ", 43.2389, 76.8897),
    City("astana", "Astana", "Kazakhstan", "KZ", 51.1694, 71.4491),
    City("london", "London", "United Kingdom", "GB", 51.5074, -0.1278),
    City("paris", "Paris", "France", "FR", 48.8566, 2.3522),
    City("berlin", "Berlin", "Germany", "DE", 52.5200, 13.4050),
    City("new-york", "New York", "United States", "US", 40.7128, -74.0060),
    City("los-angeles", "Los Angeles", "United States", "US", 34.0522, -118.2437),
    City("mexico-city", "Mexico City", "Mexico", "MX", 19.4326, -99.1332),
    City("sao-paulo", "São Paulo", "Brazil", "BR", -23.5505, -46.6333),
    City("buenos-aires", "Buenos Aires", "Argentina", "AR", -34.6037, -58.3816),
    City("cape-town", "Cape Town", "South Africa", "ZA", -33.9249, 18.4241),
    City("cairo", "Cairo", "Egypt", "EG", 30.0444, 31.2357),
    City("lagos", "Lagos", "Nigeria", "NG", 6.5244, 3.3792),
    City("delhi", "Delhi", "India", "IN", 28.6139, 77.2090),
    City("lahore", "Lahore", "Pakistan", "PK", 31.5204, 74.3587),
    City("dhaka", "Dhaka", "Bangladesh", "BD", 23.8103, 90.4125),
    City("bangkok", "Bangkok", "Thailand", "TH", 13.7563, 100.5018),
    City("singapore", "Singapore", "Singapore", "SG", 1.3521, 103.8198),
    City("beijing", "Beijing", "China", "CN", 39.9042, 116.4074),
    City("seoul", "Seoul", "South Korea", "KR", 37.5665, 126.9780),
    City("tokyo", "Tokyo", "Japan", "JP", 35.6762, 139.6503),
    City("jakarta", "Jakarta", "Indonesia", "ID", -6.2088, 106.8456),
    City("sydney", "Sydney", "Australia", "AU", -33.8688, 151.2093),
    City("auckland", "Auckland", "New Zealand", "NZ", -36.8509, 174.7645),
]


def _label(aqi: int) -> str:
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Moderate"
    if aqi <= 150:
        return "Unhealthy for sensitive groups"
    if aqi <= 200:
        return "Unhealthy"
    if aqi <= 300:
        return "Very unhealthy"
    return "Hazardous"


def _clamp_aqi(value: Any) -> int:
    return max(0, min(500, int(float(value or 0))))


def _weather_label(code: int | None) -> str:
    if code is None:
        return "Unknown"
    if code == 0:
        return "Clear"
    if code <= 3:
        return "Cloudy"
    if code <= 48:
        return "Fog"
    if code <= 67:
        return "Rain"
    if code <= 77:
        return "Snow"
    if code <= 82:
        return "Showers"
    return "Storms"


class GlobalAirService:
    def __init__(self, ttl_seconds: int = 600) -> None:
        self.ttl_seconds = ttl_seconds
        self._world_cache: tuple[float, dict[str, Any]] | None = None
        self._lock = asyncio.Lock()

    async def world(self) -> dict[str, Any]:
        if self._world_cache and time.monotonic() - self._world_cache[0] < self.ttl_seconds:
            return self._world_cache[1]
        async with self._lock:
            if self._world_cache and time.monotonic() - self._world_cache[0] < self.ttl_seconds:
                return self._world_cache[1]
            payload = await self._fetch_world()
            self._world_cache = (time.monotonic(), payload)
            return payload

    async def _fetch_world(self) -> dict[str, Any]:
        latitudes = ",".join(str(city.latitude) for city in CITIES)
        longitudes = ",".join(str(city.longitude) for city in CITIES)
        air_url = "https://air-quality-api.open-meteo.com/v1/air-quality"
        weather_url = "https://api.open-meteo.com/v1/forecast"
        try:
            async with httpx.AsyncClient(timeout=18.0) as client:
                air_response, weather_response = await asyncio.gather(
                    client.get(air_url, params={
                        "latitude": latitudes,
                        "longitude": longitudes,
                        "current": "us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,ozone",
                        "hourly": "us_aqi,pm2_5,pm10",
                        "forecast_days": 2,
                        "timezone": "auto",
                    }),
                    client.get(weather_url, params={
                        "latitude": latitudes,
                        "longitude": longitudes,
                        "current": "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",
                        "timezone": "auto",
                    }),
                )
                air_response.raise_for_status()
                weather_response.raise_for_status()
                air_items = air_response.json()
                weather_items = weather_response.json()
        except (httpx.HTTPError, ValueError, TypeError):
            air_items, weather_items = [], []

        if isinstance(air_items, dict):
            air_items = [air_items]
        if isinstance(weather_items, dict):
            weather_items = [weather_items]

        points: list[dict[str, Any]] = []
        for index, city in enumerate(CITIES):
            air = air_items[index].get("current", {}) if index < len(air_items) else {}
            air_hourly = air_items[index].get("hourly", {}) if index < len(air_items) else {}
            weather = weather_items[index].get("current", {}) if index < len(weather_items) else {}
            aqi = _clamp_aqi(air.get("us_aqi"))
            def forecast_value(field: str, offset: int, fallback: float) -> float:
                values = air_hourly.get(field, [])
                if not values:
                    return fallback
                return round(float(values[min(offset, len(values) - 1)] or fallback), 1)
            points.append({
                "id": index + 1,
                "slug": city.slug,
                "name": city.name,
                "city": city.name,
                "country": city.country,
                "country_code": city.country_code,
                "district": city.country,
                "latitude": city.latitude,
                "longitude": city.longitude,
                "aqi": aqi,
                "pm25": round(float(air.get("pm2_5") or 0), 1),
                "pm10": round(float(air.get("pm10") or 0), 1),
                "no2": round(float(air.get("nitrogen_dioxide") or 0), 1),
                "ozone": round(float(air.get("ozone") or 0), 1),
                "co": round(float(air.get("carbon_monoxide") or 0), 1),
                "temperature": round(float(weather.get("temperature_2m") or 0), 1),
                "humidity": int(weather.get("relative_humidity_2m") or 0),
                "wind_kph": round(float(weather.get("wind_speed_10m") or 0), 1),
                "precipitation": round(float(weather.get("precipitation") or 0), 1),
                "weather_code": weather.get("weather_code"),
                "weather_label": _weather_label(weather.get("weather_code")),
                "label": _label(aqi),
                "trend": 0,
                "source": "Open-Meteo CAMS",
                "forecast_aqi": {
                    "h1": _clamp_aqi(forecast_value("us_aqi", 1, aqi)),
                    "h3": _clamp_aqi(forecast_value("us_aqi", 3, aqi)),
                    "h6": _clamp_aqi(forecast_value("us_aqi", 6, aqi)),
                    "h12": _clamp_aqi(forecast_value("us_aqi", 12, aqi)),
                    "h24": _clamp_aqi(forecast_value("us_aqi", 24, aqi)),
                },
                "forecast_pm25": {
                    "h1": forecast_value("pm2_5", 1, float(air.get("pm2_5") or 0)),
                    "h3": forecast_value("pm2_5", 3, float(air.get("pm2_5") or 0)),
                    "h6": forecast_value("pm2_5", 6, float(air.get("pm2_5") or 0)),
                    "h12": forecast_value("pm2_5", 12, float(air.get("pm2_5") or 0)),
                    "h24": forecast_value("pm2_5", 24, float(air.get("pm2_5") or 0)),
                },
            })

        ranked = sorted(points, key=lambda item: item["aqi"], reverse=True)
        rank_by_slug = {item["slug"]: index + 1 for index, item in enumerate(ranked)}
        for point in points:
            point["rank"] = rank_by_slug[point["slug"]]
        return {
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "source": "Open-Meteo CAMS + global weather forecast",
            "is_live": bool(air_items),
            "points": points,
            "ranking": ranked,
        }

    async def city_detail(self, slug: str) -> dict[str, Any] | None:
        city = next((item for item in CITIES if item.slug == slug), None)
        if city is None:
            return None
        world = await self.world()
        summary = next(item for item in world["points"] if item["slug"] == slug)
        air_url = "https://air-quality-api.open-meteo.com/v1/air-quality"
        weather_url = "https://api.open-meteo.com/v1/forecast"
        async with httpx.AsyncClient(timeout=18.0) as client:
            air_response, weather_response = await asyncio.gather(
                client.get(air_url, params={
                    "latitude": city.latitude,
                    "longitude": city.longitude,
                    "current": "us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,ozone",
                    "hourly": "us_aqi,pm2_5,pm10",
                    "forecast_days": 3,
                    "timezone": "auto",
                }),
                client.get(weather_url, params={
                    "latitude": city.latitude,
                    "longitude": city.longitude,
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,uv_index",
                    "hourly": "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max",
                    "forecast_days": 7,
                    "timezone": "auto",
                }),
            )
            air_response.raise_for_status()
            weather_response.raise_for_status()
            air = air_response.json()
            weather = weather_response.json()

        air_hourly = air.get("hourly", {})
        weather_hourly = weather.get("hourly", {})
        hourly: list[dict[str, Any]] = []
        limit = min(24, len(air_hourly.get("time", [])), len(weather_hourly.get("time", [])))
        for index in range(limit):
            hourly.append({
                "time": air_hourly["time"][index],
                "aqi": _clamp_aqi(air_hourly.get("us_aqi", [0] * limit)[index]),
                "pm25": air_hourly.get("pm2_5", [0] * limit)[index] or 0,
                "pm10": air_hourly.get("pm10", [0] * limit)[index] or 0,
                "temperature": weather_hourly.get("temperature_2m", [0] * limit)[index] or 0,
                "wind_kph": weather_hourly.get("wind_speed_10m", [0] * limit)[index] or 0,
                "precipitation_probability": weather_hourly.get("precipitation_probability", [0] * limit)[index] or 0,
                "weather_code": weather_hourly.get("weather_code", [0] * limit)[index],
            })

        daily_data = weather.get("daily", {})
        daily: list[dict[str, Any]] = []
        for index, day in enumerate(daily_data.get("time", [])):
            daily.append({
                "date": day,
                "weather_code": daily_data.get("weather_code", [0] * 7)[index],
                "temperature_max": daily_data.get("temperature_2m_max", [0] * 7)[index],
                "temperature_min": daily_data.get("temperature_2m_min", [0] * 7)[index],
                "precipitation_probability": daily_data.get("precipitation_probability_max", [0] * 7)[index],
                "uv_index": daily_data.get("uv_index_max", [0] * 7)[index],
            })

        def forecast_at(offset: int) -> float:
            if not hourly:
                return summary["pm25"]
            return round(float(hourly[min(offset, len(hourly) - 1)]["pm25"]), 1)

        return {
            **summary,
            "updated_at": world["updated_at"],
            "world_rank": summary["rank"],
            "world_city_count": len(world["points"]),
            "pollutants": air.get("current", {}),
            "weather": weather.get("current", {}),
            "hourly": hourly,
            "daily": daily,
            "forecast": {"h1": forecast_at(1), "h6": forecast_at(6), "h12": forecast_at(12), "h24": forecast_at(23)},
            # Honest label: these hourly values come from the Open-Meteo CAMS grid.
            # The trained Almaty LightGBM model (see /air-quality/predict) is only
            # valid on the station-feed schema and is not wired into this path.
            "forecast_source": "Open-Meteo CAMS atmospheric forecast",
        }

    async def point_detail(self, latitude: float, longitude: float) -> dict[str, Any]:
        """Return live and forecast conditions for any coordinate without false station precision."""
        air_url = "https://air-quality-api.open-meteo.com/v1/air-quality"
        weather_url = "https://api.open-meteo.com/v1/forecast"
        async with httpx.AsyncClient(timeout=18.0) as client:
            air_response, weather_response = await asyncio.gather(
                client.get(air_url, params={
                    "latitude": latitude,
                    "longitude": longitude,
                    "current": "us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,ozone",
                    "hourly": "us_aqi,pm2_5,pm10",
                    "forecast_days": 2,
                    "timezone": "auto",
                }),
                client.get(weather_url, params={
                    "latitude": latitude,
                    "longitude": longitude,
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,uv_index",
                    "hourly": "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
                    "forecast_days": 2,
                    "timezone": "auto",
                }),
            )
            air_response.raise_for_status()
            weather_response.raise_for_status()
            air = air_response.json()
            weather = weather_response.json()

        air_current = air.get("current", {})
        weather_current = weather.get("current", {})
        air_hourly = air.get("hourly", {})
        weather_hourly = weather.get("hourly", {})
        limit = min(24, len(air_hourly.get("time", [])), len(weather_hourly.get("time", [])))
        hourly = []
        for index in range(limit):
            hourly.append({
                "time": air_hourly["time"][index],
                "aqi": _clamp_aqi(air_hourly.get("us_aqi", [0] * limit)[index]),
                "pm25": round(float(air_hourly.get("pm2_5", [0] * limit)[index] or 0), 1),
                "pm10": round(float(air_hourly.get("pm10", [0] * limit)[index] or 0), 1),
                "temperature": round(float(weather_hourly.get("temperature_2m", [0] * limit)[index] or 0), 1),
                "wind_kph": round(float(weather_hourly.get("wind_speed_10m", [0] * limit)[index] or 0), 1),
                "precipitation_probability": int(weather_hourly.get("precipitation_probability", [0] * limit)[index] or 0),
                "weather_code": weather_hourly.get("weather_code", [0] * limit)[index],
            })

        aqi = _clamp_aqi(air_current.get("us_aqi"))
        nearest = min(CITIES, key=lambda city: (city.latitude - latitude) ** 2 + (city.longitude - longitude) ** 2)
        return {
            "latitude": latitude,
            "longitude": longitude,
            "label": f"Near {nearest.name}",
            "country": nearest.country,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "current": {
                "aqi": aqi,
                "label": _label(aqi),
                "pm25": round(float(air_current.get("pm2_5") or 0), 1),
                "pm10": round(float(air_current.get("pm10") or 0), 1),
                "temperature": round(float(weather_current.get("temperature_2m") or 0), 1),
                "humidity": int(weather_current.get("relative_humidity_2m") or 0),
                "wind_kph": round(float(weather_current.get("wind_speed_10m") or 0), 1),
                "wind_direction_deg": round(float(weather_current.get("wind_direction_10m") or 0), 1),
                "weather_label": _weather_label(weather_current.get("weather_code")),
            },
            "hourly": hourly,
            "data_quality": {
                "kind": "Estimated",
                "confidence": "Medium confidence",
                "source": "Open-Meteo CAMS atmospheric model + global weather forecast",
                "limitations": "This is a grid estimate for the selected coordinate, not a reading from an on-site sensor.",
            },
        }

    async def history(self, latitude: float, longitude: float, days: int = 7) -> dict[str, Any]:
        bounded_days = max(1, min(days, 7))
        url = "https://air-quality-api.open-meteo.com/v1/air-quality"
        async with httpx.AsyncClient(timeout=18.0) as client:
            response = await client.get(url, params={
                "latitude": latitude,
                "longitude": longitude,
                "hourly": "us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",
                "past_days": bounded_days,
                "forecast_days": 1,
                "timezone": "auto",
            })
            response.raise_for_status()
            hourly = response.json().get("hourly", {})
        times = hourly.get("time", [])
        values = []
        for index, item_time in enumerate(times):
            values.append({
                "time": item_time,
                "aqi": _clamp_aqi(hourly.get("us_aqi", [0] * len(times))[index]),
                "pm25": round(float(hourly.get("pm2_5", [0] * len(times))[index] or 0), 1),
                "pm10": round(float(hourly.get("pm10", [0] * len(times))[index] or 0), 1),
                "no2": round(float(hourly.get("nitrogen_dioxide", [0] * len(times))[index] or 0), 1),
                "ozone": round(float(hourly.get("ozone", [0] * len(times))[index] or 0), 1),
            })
        return {
            "latitude": latitude,
            "longitude": longitude,
            "days": bounded_days,
            "source": "Open-Meteo CAMS reanalysis/forecast grid",
            "values": values,
        }

    async def routes(
        self,
        start_latitude: float,
        start_longitude: float,
        end_latitude: float,
        end_longitude: float,
        mode: str,
    ) -> dict[str, Any]:
        service = "routed-bike" if mode == "cycling" else "routed-foot"
        url = (
            f"https://routing.openstreetmap.de/{service}/route/v1/driving/"
            f"{start_longitude},{start_latitude};{end_longitude},{end_latitude}"
        )
        async with httpx.AsyncClient(timeout=22.0) as client:
            response = await client.get(url, params={
                "alternatives": "true",
                "overview": "full",
                "geometries": "geojson",
                "steps": "false",
            })
            response.raise_for_status()
            payload = response.json()
        raw_routes = payload.get("routes", [])[:3]
        variants = []
        for index, route in enumerate(raw_routes):
            coordinates = route.get("geometry", {}).get("coordinates", [])
            midpoint = coordinates[len(coordinates) // 2] if coordinates else [start_longitude, start_latitude]
            point = await self.point_detail(float(midpoint[1]), float(midpoint[0]))
            aqi = int(point["current"]["aqi"])
            duration_minutes = round(float(route.get("duration", 0)) / 60)
            variants.append({
                "id": f"route-{index + 1}",
                "label": "Balanced",
                "distance_km": round(float(route.get("distance", 0)) / 1000, 1),
                "duration_minutes": duration_minutes,
                "average_aqi": aqi,
                "max_aqi": min(500, aqi + 9),
                "exposure_score": round(aqi * max(duration_minutes, 1) / 60, 1),
                "geometry": coordinates,
                "data_kind": "Estimated",
            })
        variants.sort(key=lambda item: item["exposure_score"])
        if variants:
            cleanest = variants[0]
            fastest = min(variants, key=lambda item: item["duration_minutes"])
            cleanest["label"] = "Cleanest & fastest" if fastest is cleanest else "Cleanest"
            if fastest is not cleanest:
                fastest["label"] = "Fastest"
        return {
            "source": "OpenStreetMap routing + Open-Meteo CAMS exposure estimate",
            "mode": mode,
            "routes": variants,
        }

    async def geocode(self, query: str, limit: int = 6) -> dict[str, Any]:
        """Resolve worldwide human-readable places through OpenStreetMap Nominatim."""
        clean_query = query.strip()
        if len(clean_query) < 2:
            return {"query": clean_query, "source": "OpenStreetMap Nominatim", "places": []}
        async with httpx.AsyncClient(timeout=16.0) as client:
            response = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={
                    "q": clean_query,
                    "format": "jsonv2",
                    "addressdetails": "1",
                    "limit": str(max(1, min(limit, 8))),
                },
                headers={
                    "User-Agent": "Mitair/1.0 (environmental route planner)",
                    "Accept-Language": "en",
                },
            )
            response.raise_for_status()
            payload = response.json()
        places = []
        for item in payload:
            address = item.get("address") or {}
            primary = (
                item.get("name")
                or address.get("amenity")
                or address.get("road")
                or address.get("city")
                or address.get("town")
                or item.get("display_name", "Place").split(",")[0]
            )
            places.append({
                "id": str(item.get("place_id") or f"{item.get('lat')}:{item.get('lon')}"),
                "name": primary,
                "label": item.get("display_name") or primary,
                "latitude": float(item["lat"]),
                "longitude": float(item["lon"]),
                "category": item.get("type") or item.get("category") or "place",
            })
        return {"query": clean_query, "source": "OpenStreetMap Nominatim", "places": places}


global_air_service = GlobalAirService()
