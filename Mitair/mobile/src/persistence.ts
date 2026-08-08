import AsyncStorage from "@react-native-async-storage/async-storage";

import type {
  DashboardOut,
  FeedItemOut,
  HeatPointOut,
  MapConfigOut,
  ScanDetail,
  ScanSummary,
  TimelineBucketOut,
} from "./types";
import type { Locale } from "./i18n";

/**
 * Persistence layer for Mitair mobile.
 *
 * All storage is namespaced under `mitair.v1.*` so we can evolve the schema
 * later by bumping the version. Reads are defensive: any malformed payload is
 * dropped and resolves to `null` instead of throwing — the UI must never crash
 * because of a stale cache.
 */

const NS = "mitair.v1";
const LEGACY_NS = ["eco", "trace.v1"].join("");
const LOCALE_KEY = `${NS}.locale`;
const SNAPSHOT_KEY = `${NS}.workspaceSnapshot`;
const QUEUE_KEY = `${NS}.pendingScans`;
const HIDDEN_SCANS_KEY = `${NS}.hiddenScans`;
const PINNED_SCANS_KEY = `${NS}.pinnedScans`;

const VALID_LOCALES: Locale[] = ["en", "ru", "kk"];

export interface PinnedScanRecord {
  scanId: string;
  pinnedAt: string;
  originalSampledAt?: string | null;
}

export interface WorkspaceSnapshot {
  scans: ScanSummary[];
  dashboard: DashboardOut | null;
  heatmap: HeatPointOut[];
  timeline: TimelineBucketOut[];
  feed: FeedItemOut[];
  mapConfig: MapConfigOut | null;
  selectedScan: ScanDetail | null;
  savedAt: string;
}

export interface PendingScan {
  id: string;
  createdAt: string;
  attempts: number;
  // Stored as plain fields rather than FormData because AsyncStorage cannot
  // serialise binary blobs. Image bytes are referenced by local file URI
  // (Expo's content URI is persisted across app restarts).
  title: string;
  collector_name: string;
  note: string;
  water_source_type: string;
  location_method: "manual" | "gps";
  location_label: string;
  latitude: string;
  longitude: string;
  sampled_at: string;
  locale?: Locale;
  imageUri?: string | null;
}

async function safeGet<T>(key: string): Promise<T | null> {
  try {
    let raw = await AsyncStorage.getItem(key);
    if (!raw && key.startsWith(NS)) {
      const legacyKey = `${LEGACY_NS}${key.slice(NS.length)}`;
      raw = await AsyncStorage.getItem(legacyKey);
      if (raw) await AsyncStorage.setItem(key, raw);
    }
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function safeSet(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Silent: storage failures should never block the user.
  }
}

async function safeRemove(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // Silent.
  }
}

function userKey(baseKey: string, userId?: string | null): string {
  return userId ? `${baseKey}.${encodeURIComponent(userId)}` : baseKey;
}

// ---------- Locale ----------

export async function loadLocale(): Promise<Locale | null> {
  const raw = await safeGet<string>(LOCALE_KEY);
  if (raw && (VALID_LOCALES as string[]).includes(raw)) {
    return raw as Locale;
  }
  return null;
}

export async function saveLocale(locale: Locale): Promise<void> {
  await safeSet(LOCALE_KEY, locale);
}

// ---------- Workspace snapshot (last-known-good data) ----------

export async function loadWorkspaceSnapshot(userId?: string | null): Promise<WorkspaceSnapshot | null> {
  const snapshot = await safeGet<WorkspaceSnapshot>(userKey(SNAPSHOT_KEY, userId));
  if (!snapshot) return null;
  if (!Array.isArray(snapshot.scans)) return null;
  return snapshot;
}

export async function saveWorkspaceSnapshot(
  snapshot: Omit<WorkspaceSnapshot, "savedAt">,
  userId?: string | null,
): Promise<void> {
  await safeSet(userKey(SNAPSHOT_KEY, userId), { ...snapshot, savedAt: new Date().toISOString() });
}

export async function clearWorkspaceSnapshot(userId?: string | null): Promise<void> {
  await safeRemove(userKey(SNAPSHOT_KEY, userId));
}

// ---------- Locally hidden scans ----------

export async function loadHiddenScanIds(userId?: string | null): Promise<string[]> {
  const ids = await safeGet<string[]>(userKey(HIDDEN_SCANS_KEY, userId));
  if (!Array.isArray(ids)) return [];
  return ids.filter((id): id is string => typeof id === "string" && id.length > 0);
}

export async function hideScanLocally(id: string, userId?: string | null): Promise<string[]> {
  const current = await loadHiddenScanIds(userId);
  const next = Array.from(new Set([...current, id]));
  await safeSet(userKey(HIDDEN_SCANS_KEY, userId), next);
  return next;
}

// ---------- Pinned scans ----------

export async function loadPinnedScans(userId?: string | null): Promise<PinnedScanRecord[]> {
  const records = await safeGet<PinnedScanRecord[]>(userKey(PINNED_SCANS_KEY, userId));
  if (!Array.isArray(records)) return [];

  const valid = records.filter((record): record is PinnedScanRecord =>
    Boolean(
      record
      && typeof record.scanId === "string"
      && record.scanId.length > 0
      && typeof record.pinnedAt === "string"
      && record.pinnedAt.length > 0,
    ),
  );

  const deduped = new Map<string, PinnedScanRecord>();
  valid.forEach((record) => {
    const existing = deduped.get(record.scanId);
    if (!existing || new Date(record.pinnedAt).getTime() >= new Date(existing.pinnedAt).getTime()) {
      deduped.set(record.scanId, record);
    }
  });

  return Array.from(deduped.values()).sort((left, right) =>
    new Date(right.pinnedAt).getTime() - new Date(left.pinnedAt).getTime(),
  );
}

export async function savePinnedScans(records: PinnedScanRecord[], userId?: string | null): Promise<void> {
  await safeSet(userKey(PINNED_SCANS_KEY, userId), records);
}

export async function pinScanLocally(record: PinnedScanRecord, userId?: string | null): Promise<PinnedScanRecord[]> {
  const current = await loadPinnedScans(userId);
  const next = [
    record,
    ...current.filter((item) => item.scanId !== record.scanId),
  ].sort((left, right) => new Date(right.pinnedAt).getTime() - new Date(left.pinnedAt).getTime());
  await savePinnedScans(next, userId);
  return next;
}

export async function unpinScanLocally(scanId: string, userId?: string | null): Promise<PinnedScanRecord[]> {
  const current = await loadPinnedScans(userId);
  const next = current.filter((item) => item.scanId !== scanId);
  await savePinnedScans(next, userId);
  return next;
}

export async function prunePinnedScans(validScanIds: string[], userId?: string | null): Promise<PinnedScanRecord[]> {
  const allowed = new Set(validScanIds);
  const current = await loadPinnedScans(userId);
  const next = current.filter((item) => allowed.has(item.scanId));
  if (next.length !== current.length) {
    await savePinnedScans(next, userId);
  }
  return next;
}

// ---------- Pending offline scans ----------

export async function loadPendingScans(userId?: string | null): Promise<PendingScan[]> {
  const queue = await safeGet<PendingScan[]>(userKey(QUEUE_KEY, userId));
  if (!Array.isArray(queue)) return [];
  return queue.filter((item): item is PendingScan =>
    Boolean(item && typeof item.id === "string" && typeof item.title === "string"),
  );
}

export async function savePendingScans(queue: PendingScan[], userId?: string | null): Promise<void> {
  await safeSet(userKey(QUEUE_KEY, userId), queue);
}

export async function enqueuePendingScan(scan: PendingScan, userId?: string | null): Promise<PendingScan[]> {
  const current = await loadPendingScans(userId);
  const next = [...current, scan];
  await savePendingScans(next, userId);
  return next;
}

export async function removePendingScan(id: string, userId?: string | null): Promise<PendingScan[]> {
  const current = await loadPendingScans(userId);
  const next = current.filter((item) => item.id !== id);
  await savePendingScans(next, userId);
  return next;
}

export async function bumpPendingScanAttempt(id: string, userId?: string | null): Promise<PendingScan[]> {
  const current = await loadPendingScans(userId);
  const next = current.map((item) =>
    item.id === id ? { ...item, attempts: item.attempts + 1 } : item,
  );
  await savePendingScans(next, userId);
  return next;
}
