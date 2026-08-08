import { authHeaders, optionalAuthHeaders } from "../api";
import { supabase } from "../auth";
import { SUPABASE_IS_CONFIGURED } from "../config";
import type {
  AirQualityOverview,
  CityDetail,
  ExposureReductionResponse,
  ExposureRequest,
  ExposureScore,
  GeocodeResponse,
  HistoryResponse,
  IncidentImpact,
  IncidentImpactPayload,
  IncidentZone,
  ModelEvaluation,
  PointDetail,
  RoutesResponse,
  School,
  SchoolNotification,
  SchoolStatus,
  WorldOverview,
} from "./types";

export async function fetchAirQualityOverview(
  apiBaseUrl: string,
): Promise<AirQualityOverview> {
  const response = await fetch(`${apiBaseUrl}/air-quality/overview`);
  if (!response.ok) throw new Error("Live air data is unavailable");
  return (await response.json()) as AirQualityOverview;
}

export async function askAirAssistant(
  apiBaseUrl: string,
  message: string,
  currentAqi: number,
  locale: "en" | "ru" | "kk" = "en",
): Promise<string> {
  const response = await fetch(`${apiBaseUrl}/air-quality/assistant`, {
    method: "POST",
    headers: await optionalAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ message, current_aqi: currentAqi, locale }),
  });
  if (!response.ok) throw new Error("Air guide is unavailable");
  const payload = (await response.json()) as { answer: string };
  return payload.answer;
}

export async function fetchWorldOverview(
  apiBaseUrl: string,
): Promise<WorldOverview> {
  const response = await fetch(`${apiBaseUrl}/air-quality/world`);
  if (!response.ok) throw new Error("Global air data is unavailable");
  return (await response.json()) as WorldOverview;
}

export async function fetchCityDetail(
  apiBaseUrl: string,
  slug: string,
): Promise<CityDetail> {
  const response = await fetch(
    `${apiBaseUrl}/air-quality/cities/${encodeURIComponent(slug)}`,
  );
  if (!response.ok) throw new Error("City details are unavailable");
  return (await response.json()) as CityDetail;
}

export async function fetchPointDetail(
  apiBaseUrl: string,
  latitude: number,
  longitude: number,
): Promise<PointDetail> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
  });
  const response = await fetch(`${apiBaseUrl}/air-quality/point?${params}`);
  if (!response.ok) throw new Error("Local air estimate is unavailable");
  return (await response.json()) as PointDetail;
}

export async function fetchHistory(
  apiBaseUrl: string,
  latitude: number,
  longitude: number,
  days = 7,
): Promise<HistoryResponse> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    days: String(days),
  });
  const response = await fetch(`${apiBaseUrl}/air-quality/history?${params}`);
  if (!response.ok) throw new Error("Historical air data is unavailable");
  return (await response.json()) as HistoryResponse;
}

export async function fetchSafeRoutes(
  apiBaseUrl: string,
  start: { latitude: number; longitude: number },
  end: { latitude: number; longitude: number },
  mode: "walking" | "running" | "cycling" | "school",
): Promise<RoutesResponse> {
  const params = new URLSearchParams({
    start_latitude: String(start.latitude),
    start_longitude: String(start.longitude),
    end_latitude: String(end.latitude),
    end_longitude: String(end.longitude),
    mode,
  });
  const response = await fetch(`${apiBaseUrl}/air-quality/routes?${params}`);
  if (!response.ok) throw new Error("Safe routes are unavailable");
  return (await response.json()) as RoutesResponse;
}

export async function fetchGeocodedPlaces(
  apiBaseUrl: string,
  query: string,
): Promise<GeocodeResponse> {
  const params = new URLSearchParams({ query, limit: "6" });
  const response = await fetch(`${apiBaseUrl}/air-quality/geocode?${params}`);
  if (!response.ok) throw new Error("Place search is unavailable");
  return (await response.json()) as GeocodeResponse;
}

export async function fetchExposureScore(
  apiBaseUrl: string,
  request: ExposureRequest,
): Promise<ExposureScore> {
  const response = await fetch(`${apiBaseUrl}/air-quality/exposure`, {
    method: "POST",
    headers: await optionalAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error("Exposure estimate is unavailable");
  return (await response.json()) as ExposureScore;
}

export async function fetchExposureReductions(
  apiBaseUrl: string,
  request: ExposureRequest,
): Promise<ExposureReductionResponse> {
  const response = await fetch(`${apiBaseUrl}/air-quality/exposure/reduce`, {
    method: "POST",
    headers: await optionalAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error("Exposure suggestions are unavailable");
  return (await response.json()) as ExposureReductionResponse;
}

export async function fetchIncidentImpact(
  apiBaseUrl: string,
  reportId: string,
  payload: IncidentImpactPayload,
): Promise<IncidentImpact> {
  const response = await fetch(
    `${apiBaseUrl}/incidents/${encodeURIComponent(reportId)}/impact`,
    {
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw new Error("Incident impact analysis is unavailable");
  return (await response.json()) as IncidentImpact;
}

export async function fetchModelEvaluation(
  apiBaseUrl: string,
): Promise<ModelEvaluation> {
  const response = await fetch(`${apiBaseUrl}/air-quality/model-evaluation`);
  if (!response.ok) throw new Error("Model evaluation is unavailable");
  return (await response.json()) as ModelEvaluation;
}

export async function fetchSchools(apiBaseUrl: string): Promise<School[]> {
  // B2: prefer the real airguardian_schools table (public-read); the backend
  // GET /schools (DEMO_SCHOOLS) is only an offline fallback.
  if (SUPABASE_IS_CONFIGURED) {
    const { data, error } = await supabase
      .from("airguardian_schools")
      .select("school_key,name,city,latitude,longitude,student_count,is_demo_seed");
    if (!error && data && data.length) return data as School[];
  }
  const response = await fetch(`${apiBaseUrl}/schools`);
  if (!response.ok) throw new Error("Schools are unavailable");
  const payload = (await response.json()) as { schools: School[] };
  return payload.schools;
}

export async function fetchSchoolStatus(
  apiBaseUrl: string,
  school: School,
  activeZones: IncidentZone[],
): Promise<SchoolStatus> {
  const response = await fetch(
    `${apiBaseUrl}/schools/${encodeURIComponent(school.school_key)}/status`,
    {
      method: "POST",
      headers: await optionalAuthHeaders({ "Content-Type": "application/json" }),
      // B2: send the real school's coords so status is computed for it, not a demo row.
      body: JSON.stringify({
        active_zones: activeZones,
        name: school.name,
        latitude: school.latitude,
        longitude: school.longitude,
      }),
    },
  );
  if (!response.ok) throw new Error("School status is unavailable");
  return (await response.json()) as SchoolStatus;
}

export async function fetchSchoolNotifications(
  schoolKeys: string[],
): Promise<SchoolNotification[]> {
  // B3: durable notification feed from Supabase (falls back to empty off-config).
  if (!SUPABASE_IS_CONFIGURED || !schoolKeys.length) return [];
  const { data, error } = await supabase
    .from("airguardian_school_notifications")
    .select("*")
    .in("school_key", schoolKeys)
    .order("sent_at", { ascending: false })
    .limit(50);
  if (error || !data) return [];
  return data as SchoolNotification[];
}

export async function notifySchoolParents(
  apiBaseUrl: string,
  schoolKey: string,
  payload: { message: string; triggered_by_report_id?: string | null },
): Promise<SchoolNotification> {
  const response = await fetch(
    `${apiBaseUrl}/schools/${encodeURIComponent(schoolKey)}/notify-parents`,
    {
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw new Error("Parent notification could not be sent");
  return (await response.json()) as SchoolNotification;
}
