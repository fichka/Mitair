export type TabKey = "assistant" | "map" | "capture" | "community";

export interface Detection {
  id: string;
  label: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CommentItem {
  id: string;
  author_name: string;
  body: string;
  verdict: string;
  created_at: string;
}

export interface ScanSummary {
  id: string;
  title: string;
  collector_name: string;
  location_label: string;
  latitude: number;
  longitude: number;
  sampled_at: string;
  created_at: string;
  danger_level: "low" | "medium" | "high";
  risk_score: number;
  confidence: number;
  confidence_pct: number;
  particle_count: number;
  source_type: string;
  image_url?: string | null;
  overlay_url?: string | null;
}

export interface ScanDetail extends ScanSummary {
  note: string;
  water_source_type: string;
  location_method: string;
  explanation: string;
  source_summary: string;
  recommendations: string[];
  score_breakdown: Array<{ label: string; value: number; reason: string }>;
  weather_context: Record<string, string | number>;
  nearby_objects: Array<{ type: string; distance_m: number; relevance: number }>;
  territory_type: string;
  analysis_mode: string;
  detections: Detection[];
  comments: CommentItem[];
}

export interface DashboardOut {
  total_scans: number;
  high_risk_scans: number;
  average_risk_score: number;
  active_hotspots: number;
  top_source_types: Array<{ source_type: string; count: number }>;
  newest_scans: ScanSummary[];
}

export interface HeatPointOut {
  scan_id: string;
  latitude: number;
  longitude: number;
  weight: number;
  danger_level: "low" | "medium" | "high";
  confirm_count: number;
  reject_count: number;
  verdict_status: "unreviewed" | "confirmed" | "rejected" | "contested";
  sampled_at: string;
  title: string;
}

export interface TimelineBucketOut {
  bucket: string;
  label: string;
  points: number;
  average_risk_score: number;
  high_risk_points: number;
}

export interface FeedItemOut {
  scan: ScanSummary;
  comment_count: number;
  confirm_count: number;
  reject_count: number;
  verdict_status: "unreviewed" | "confirmed" | "rejected" | "contested";
  latest_comment?: CommentItem | null;
}

export interface MapConfigOut {
  provider: string;
  google_maps_enabled: boolean;
}

export interface ObservationFormState {
  title: string;
  collector_name: string;
  note: string;
  water_source_type: string;
  location_method: "manual" | "gps";
  location_label: string;
  latitude: string;
  longitude: string;
  sampled_at: string;
}
