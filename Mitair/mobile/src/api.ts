import {
  DashboardOut,
  FeedItemOut,
  HeatPointOut,
  MapConfigOut,
  ScanDetail,
  ScanSummary,
  TimelineBucketOut,
} from "./types";

import { MITAIR_API_KEY, SUPABASE_IS_CONFIGURED } from "./config";
import { supabase } from "./auth";

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function parseError(response: Response, fallback: string): Promise<Error> {
  try {
    const payload = (await response.json()) as { detail?: string };
    if (payload?.detail) {
      return new Error(payload.detail);
    }
  } catch {
    // Ignore invalid json payloads and fall back to generic message.
  }
  return new Error(fallback);
}

export async function authHeaders(extraHeaders?: Record<string, string>): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    if (!SUPABASE_IS_CONFIGURED) {
      return {
        ...(MITAIR_API_KEY ? { "X-Mitair-Api-Key": MITAIR_API_KEY } : {}),
        ...(extraHeaders ?? {}),
      };
    }
    throw new Error("Sign in is required before loading Mitair data.");
  }

  return {
    Authorization: `Bearer ${token}`,
    ...(MITAIR_API_KEY ? { "X-Mitair-Api-Key": MITAIR_API_KEY } : {}),
    ...(extraHeaders ?? {}),
  };
}

/** Attach the current session when available without requiring sign-in. */
export async function optionalAuthHeaders(
  extraHeaders?: Record<string, string>,
): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(MITAIR_API_KEY ? { "X-Mitair-Api-Key": MITAIR_API_KEY } : {}),
    ...(extraHeaders ?? {}),
  };
}

export async function fetchScanDetail(apiBaseUrl: string, scanId: string, locale = "en"): Promise<ScanDetail> {
  const response = await fetchWithTimeout(`${apiBaseUrl}/scans/${scanId}?locale=${encodeURIComponent(locale)}`, {
    headers: await authHeaders(),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to load scan detail");
  }
  return (await response.json()) as ScanDetail;
}

export async function fetchWorkspaceData(apiBaseUrl: string): Promise<{
  scans: ScanSummary[];
  dashboard: DashboardOut;
  heatmap: HeatPointOut[];
  timeline: TimelineBucketOut[];
  feed: FeedItemOut[];
  mapConfig: MapConfigOut;
}> {
  const headers = await authHeaders();
  const [scansRes, dashboardRes, heatmapRes, timelineRes, feedRes, configRes] = await Promise.all([
    fetchWithTimeout(`${apiBaseUrl}/scans`, { headers }),
    fetchWithTimeout(`${apiBaseUrl}/dashboard`, { headers }),
    fetchWithTimeout(`${apiBaseUrl}/heatmap`, { headers }),
    fetchWithTimeout(`${apiBaseUrl}/heatmap/timeline?mode=month`, { headers }),
    fetchWithTimeout(`${apiBaseUrl}/feed`, { headers }),
    fetchWithTimeout(`${apiBaseUrl}/maps/config`),
  ]);

  if ([scansRes, dashboardRes, heatmapRes, timelineRes, feedRes, configRes].some((response) => !response.ok)) {
    const firstFailed = [scansRes, dashboardRes, heatmapRes, timelineRes, feedRes, configRes].find((response) => !response.ok);
    throw await parseError(firstFailed as Response, "Failed to load Mitair workspace");
  }

  return {
    scans: (await scansRes.json()) as ScanSummary[],
    dashboard: (await dashboardRes.json()) as DashboardOut,
    heatmap: (await heatmapRes.json()) as HeatPointOut[],
    timeline: (await timelineRes.json()) as TimelineBucketOut[],
    feed: (await feedRes.json()) as FeedItemOut[],
    mapConfig: (await configRes.json()) as MapConfigOut,
  };
}

export async function createScan(apiBaseUrl: string, payload: FormData): Promise<ScanDetail> {
  const response = await fetchWithTimeout(`${apiBaseUrl}/scans`, {
    method: "POST",
    headers: await authHeaders(),
    body: payload,
  });
  if (!response.ok) {
    throw await parseError(response, "Scan submission failed");
  }
  return (await response.json()) as ScanDetail;
}

export async function addScanComment(
  apiBaseUrl: string,
  scanId: string,
  payload: { author_name: string; body: string; verdict: string },
): Promise<void> {
  const response = await fetchWithTimeout(`${apiBaseUrl}/scans/${scanId}/comments`, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Comment submission failed");
  }
}

export async function deleteScan(apiBaseUrl: string, scanId: string): Promise<void> {
  const response = await fetchWithTimeout(`${apiBaseUrl}/scans/${scanId}`, {
    method: "DELETE",
    headers: await authHeaders(),
  });
  if (!response.ok) {
    throw await parseError(response, "Scan deletion failed");
  }
}
