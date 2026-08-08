import AsyncStorage from "@react-native-async-storage/async-storage";

import { SUPABASE_IS_CONFIGURED } from "../config";
import { supabase } from "../auth";
import type { IncidentImpact } from "./types";

export type HealthTag =
  | "child"
  | "older-adult"
  | "asthma"
  | "allergies"
  | "athlete"
  | "pregnancy"
  | "general";

export type SavedPlace = {
  id: string;
  name: string;
  type: "home" | "school" | "work" | "gym" | "park" | "custom";
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  radiusKm: number;
  alertThreshold: number;
  aqi: number;
  pm25: number;
  updatedAt: string;
};

export type SmartAlert = {
  id: string;
  placeId: string;
  label: string;
  threshold: number;
  kind:
    | "danger"
    | "forecast"
    | "incident"
    | "improvement"
    | "best-time"
    | "school";
  enabled: boolean;
};

export type CommunityReport = {
  id: string;
  category: string;
  note: string;
  city: string;
  latitude: number;
  longitude: number;
  anonymous: boolean;
  author: string;
  createdAt: string;
  confirmations: number;
  rejects: number;
  status:
    | "Unverified"
    | "Community Confirmed"
    | "AI Supported"
    | "Sensor Supported"
    | "Officially Verified";
  imageUri?: string;
  mediaPath?: string;
  impact?: IncidentImpact;
};

export type PlanTier = "Free" | "Plus" | "Schools" | "Cities";

export type ProductProfile = {
  name: string;
  healthTags: HealthTag[];
  language: "English" | "Русский" | "Қазақша";
  aqiStandard: "US AQI" | "European AQI" | "WHO Guidelines";
  personalization: boolean;
  plan: PlanTier;
};

export type ProductState = {
  profile: ProductProfile;
  places: SavedPlace[];
  alerts: SmartAlert[];
  reports: CommunityReport[];
  followedSchools: string[];
};

const PRODUCT_STATE_KEY = "airguardian:product-state:v1";

const initialReports: CommunityReport[] = [
  {
    id: "report-smoke-demo",
    category: "Smoke",
    note: "A light smoke plume is visible near the north side of the park.",
    city: "Almaty",
    latitude: 43.251,
    longitude: 76.91,
    anonymous: false,
    author: "Community Observer",
    createdAt: new Date(Date.now() - 38 * 60 * 1000).toISOString(),
    confirmations: 4,
    rejects: 0,
    status: "Community Confirmed",
  },
  {
    id: "report-dust-demo",
    category: "Construction Dust",
    note: "Dust increases when trucks leave the construction entrance.",
    city: "Almaty",
    latitude: 43.229,
    longitude: 76.882,
    anonymous: true,
    author: "Anonymous",
    createdAt: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    confirmations: 2,
    rejects: 1,
    status: "Unverified",
  },
];

export const defaultProductState: ProductState = {
  profile: {
    name: "Explorer",
    healthTags: ["general"],
    language: "English",
    aqiStandard: "US AQI",
    personalization: true,
    plan: "Free",
  },
  places: [],
  alerts: [],
  reports: initialReports,
  followedSchools: [],
};

async function loadLocalProductState(): Promise<ProductState> {
  try {
    const raw = await AsyncStorage.getItem(PRODUCT_STATE_KEY);
    if (!raw) return defaultProductState;
    const parsed = JSON.parse(raw) as Partial<ProductState>;
    return {
      profile: { ...defaultProductState.profile, ...(parsed.profile ?? {}) },
      places: Array.isArray(parsed.places) ? parsed.places : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      reports:
        Array.isArray(parsed.reports) && parsed.reports.length
          ? parsed.reports
          : initialReports,
      followedSchools: Array.isArray(parsed.followedSchools)
        ? parsed.followedSchools
        : [],
    };
  } catch {
    return defaultProductState;
  }
}

// P1/P2 hydration: when signed in, the Supabase copy is the source of truth for
// synced entities (profile/places/alerts/reports/follows), merged over local so
// a fresh device shows the account's cloud data. Guests / offline keep local only.
// Conflict rule: remote wins by id; unsynced local rows and demo reports are kept.
async function hydrateFromSupabase(local: ProductState): Promise<ProductState> {
  if (!SUPABASE_IS_CONFIGURED) return local;
  try {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return local;

    const [profileRes, placesRes, alertsRes, reportsRes, followsRes] = await Promise.all([
      supabase.from("airguardian_profiles").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("airguardian_places").select("*").eq("user_id", user.id),
      supabase.from("airguardian_alerts").select("*").eq("user_id", user.id),
      supabase.from("airguardian_reports").select("*").eq("user_id", user.id),
      supabase.from("airguardian_school_follows").select("school_key").eq("user_id", user.id),
    ]);

    const profile: ProductProfile = profileRes.data
      ? {
          name: profileRes.data.display_name ?? local.profile.name,
          healthTags: Array.isArray(profileRes.data.health_tags)
            ? (profileRes.data.health_tags as HealthTag[])
            : local.profile.healthTags,
          language: (profileRes.data.language ?? local.profile.language) as ProductProfile["language"],
          aqiStandard: (profileRes.data.aqi_standard ?? local.profile.aqiStandard) as ProductProfile["aqiStandard"],
          personalization: profileRes.data.personalization_enabled ?? local.profile.personalization,
          plan: (profileRes.data.plan ?? local.profile.plan) as PlanTier,
        }
      : local.profile;

    const localPlaceById = new Map(local.places.map((place) => [place.id, place]));
    const places: SavedPlace[] = placesRes.data?.length
      ? placesRes.data.map((row) => {
          const cached = localPlaceById.get(row.id);
          return {
            id: row.id,
            name: row.name,
            type: row.place_type as SavedPlace["type"],
            city: row.city,
            country: row.country,
            latitude: row.latitude,
            longitude: row.longitude,
            radiusKm: row.radius_km,
            alertThreshold: row.alert_threshold,
            aqi: cached?.aqi ?? 0,
            pm25: cached?.pm25 ?? 0,
            updatedAt: cached?.updatedAt ?? row.created_at ?? new Date().toISOString(),
          };
        })
      : local.places;

    const alerts: SmartAlert[] = alertsRes.data?.length
      ? alertsRes.data.map((row) => ({
          id: row.id,
          placeId: row.place_id ?? "current",
          label: row.label,
          threshold: row.threshold,
          kind: row.alert_kind as SmartAlert["kind"],
          enabled: row.enabled,
        }))
      : local.alerts;

    const remoteReports: CommunityReport[] = (reportsRes.data ?? []).map((row) => ({
      id: row.id,
      category: row.category,
      note: row.note,
      city: row.city,
      latitude: row.latitude,
      longitude: row.longitude,
      anonymous: row.anonymous,
      author: row.anonymous ? "Anonymous" : profile.name,
      createdAt: row.created_at,
      confirmations: row.confirmations,
      rejects: row.rejects,
      status: row.status as CommunityReport["status"],
      mediaPath: row.media_path ?? undefined,
      impact: (row.impact ?? undefined) as IncidentImpact | undefined,
    }));
    // Remote wins by id; keep local demo + unsynced-local reports.
    const reportById = new Map(remoteReports.map((report) => [report.id, report]));
    for (const report of local.reports) {
      if (!reportById.has(report.id)) reportById.set(report.id, report);
    }
    const reports = Array.from(reportById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );

    const followedSchools = followsRes.data?.length
      ? Array.from(new Set(followsRes.data.map((row) => row.school_key as string)))
      : local.followedSchools;

    return { profile, places, alerts, reports, followedSchools };
  } catch {
    return local;
  }
}

export async function loadProductState(): Promise<ProductState> {
  const local = await loadLocalProductState();
  const merged = await hydrateFromSupabase(local);
  // Cache the hydrated state so the next cold start has it immediately.
  if (merged !== local) {
    AsyncStorage.setItem(PRODUCT_STATE_KEY, JSON.stringify(merged)).catch(() => undefined);
  }
  return merged;
}

async function syncStateToSupabase(state: ProductState): Promise<void> {
  if (!SUPABASE_IS_CONFIGURED) return;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.from("airguardian_profiles").upsert({
    user_id: data.user.id,
    display_name: state.profile.name,
    health_tags: state.profile.healthTags,
    language: state.profile.language,
    aqi_standard: state.profile.aqiStandard,
    personalization_enabled: state.profile.personalization,
    plan: state.profile.plan,
    updated_at: new Date().toISOString(),
  });
  if (state.places.length) {
    await supabase.from("airguardian_places").upsert(
      state.places.map((place) => ({
        id: place.id,
        user_id: data.user.id,
        name: place.name,
        place_type: place.type,
        city: place.city,
        country: place.country,
        latitude: place.latitude,
        longitude: place.longitude,
        radius_km: place.radiusKm,
        alert_threshold: place.alertThreshold,
      })),
    );
  }
  if (state.alerts.length) {
    await supabase.from("airguardian_alerts").upsert(
      state.alerts.map((alert) => ({
        id: alert.id,
        user_id: data.user.id,
        place_id: alert.placeId === "current" ? null : alert.placeId,
        label: alert.label,
        alert_kind: alert.kind,
        threshold: alert.threshold,
        enabled: alert.enabled,
      })),
    );
  }
  const ownedReports = state.reports.filter(
    (report) => !report.id.endsWith("-demo"),
  );
  if (ownedReports.length) {
    await supabase.from("airguardian_reports").upsert(
      ownedReports.map((report) => ({
        id: report.id,
        user_id: data.user.id,
        category: report.category,
        note: report.note,
        city: report.city,
        latitude: report.latitude,
        longitude: report.longitude,
        anonymous: report.anonymous,
        status: report.status,
        confirmations: report.confirmations,
        rejects: report.rejects,
        created_at: report.createdAt,
        updated_at: new Date().toISOString(),
        media_path: report.mediaPath ?? null,
        // P1: persist the incident impact prediction with the report.
        impact: report.impact ?? null,
      })),
    );
  }
  // P2: sync followed schools so follows survive reload / cross-device.
  if (state.followedSchools.length) {
    await supabase.from("airguardian_school_follows").upsert(
      state.followedSchools.map((schoolKey) => ({
        user_id: data.user.id,
        school_key: schoolKey,
        parent_alerts: true,
      })),
    );
  }
}

// P4: persist an exposure score so AnalyticsScreen (Plus) has real multi-day history.
export async function writeExposureSnapshot(snapshot: {
  score: number;
  level: string;
  sources: unknown[];
  suggestions: unknown[];
  total_estimated_reduction_pct: number | null;
}): Promise<void> {
  if (!SUPABASE_IS_CONFIGURED) return;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.from("airguardian_exposure_snapshots").insert({
    id: createId("exposure"),
    user_id: data.user.id,
    score: snapshot.score,
    level: snapshot.level,
    sources: snapshot.sources,
    suggestions: snapshot.suggestions,
    total_estimated_reduction_pct: snapshot.total_estimated_reduction_pct,
  });
}

// P3: durable one-vote-per-user corroboration.
export async function writeReportVote(
  reportId: string,
  verdict: "confirm" | "reject",
): Promise<void> {
  if (!SUPABASE_IS_CONFIGURED) return;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.from("airguardian_report_votes").upsert({
    report_id: reportId,
    user_id: data.user.id,
    verdict,
  });
}

// B3: persist a parent notification so the School-tab feed is durable/cross-device.
export async function persistSchoolNotification(record: {
  id: string;
  school_key: string;
  triggered_by_report_id?: string | null;
  message: string;
  sent_at: string;
}): Promise<void> {
  if (!SUPABASE_IS_CONFIGURED) return;
  await supabase.from("airguardian_school_notifications").insert({
    id: record.id,
    school_key: record.school_key,
    triggered_by_report_id: record.triggered_by_report_id ?? null,
    message: record.message,
    sent_at: record.sent_at,
  });
}

// P3: true cross-user corroboration count — nearby reports (~2km) in the last 60
// minutes across all users. Returns null when Supabase is unavailable so callers
// fall back to the device-local count.
export async function countSimilarReports(
  latitude: number,
  longitude: number,
): Promise<number | null> {
  if (!SUPABASE_IS_CONFIGURED) return null;
  const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await supabase
    .from("airguardian_reports")
    .select("id", { count: "exact", head: true })
    .gte("created_at", cutoff)
    .gte("latitude", latitude - 0.02)
    .lte("latitude", latitude + 0.02)
    .gte("longitude", longitude - 0.02)
    .lte("longitude", longitude + 0.02);
  if (error || count == null) return null;
  return count;
}

// P3: recompute a report's confirm/reject counts from the durable vote aggregate
// (one row per user), so counts reflect all users, not just optimistic local +1.
export async function fetchVoteTally(
  reportId: string,
): Promise<{ confirmations: number; rejects: number } | null> {
  if (!SUPABASE_IS_CONFIGURED) return null;
  const [confirmRes, rejectRes] = await Promise.all([
    supabase
      .from("airguardian_report_votes")
      .select("*", { count: "exact", head: true })
      .eq("report_id", reportId)
      .eq("verdict", "confirm"),
    supabase
      .from("airguardian_report_votes")
      .select("*", { count: "exact", head: true })
      .eq("report_id", reportId)
      .eq("verdict", "reject"),
  ]);
  if (confirmRes.error || rejectRes.error) return null;
  return {
    confirmations: confirmRes.count ?? 0,
    rejects: rejectRes.count ?? 0,
  };
}

export type ExposureSnapshotRow = {
  id: string;
  score: number;
  level: string;
  total_estimated_reduction_pct: number | null;
  created_at: string;
};

// P4: real multi-day exposure history for AnalyticsScreen (Plus tier).
export async function fetchExposureHistory(
  days = 14,
): Promise<ExposureSnapshotRow[]> {
  if (!SUPABASE_IS_CONFIGURED) return [];
  const { data } = await supabase.auth.getUser();
  if (!data.user) return [];
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabase
    .from("airguardian_exposure_snapshots")
    .select("id,score,level,total_estimated_reduction_pct,created_at")
    .eq("user_id", data.user.id)
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error || !rows) return [];
  return rows as ExposureSnapshotRow[];
}

export async function saveProductState(state: ProductState): Promise<void> {
  await AsyncStorage.setItem(PRODUCT_STATE_KEY, JSON.stringify(state));
  syncStateToSupabase(state).catch(() => undefined);
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function uploadReportImage(
  reportId: string,
  imageUri: string,
): Promise<string | null> {
  if (!SUPABASE_IS_CONFIGURED) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const response = await fetch(imageUri);
  const bytes = await response.arrayBuffer();
  const extension =
    imageUri.split(".").pop()?.split("?")[0]?.toLowerCase() || "jpg";
  const path = `${data.user.id}/${reportId}.${extension}`;
  const { error } = await supabase.storage
    .from("airguardian-report-media")
    .upload(path, bytes, {
      contentType: extension === "png" ? "image/png" : "image/jpeg",
      upsert: true,
    });
  if (error) throw error;
  await supabase
    .from("airguardian_reports")
    .update({ media_path: path, updated_at: new Date().toISOString() })
    .eq("id", reportId)
    .eq("user_id", data.user.id);
  return path;
}
