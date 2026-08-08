export type AirTab =
  | "overview"
  | "map"
  | "forecast"
  | "routes"
  | "copilot"
  | "community"
  | "analytics"
  | "school"
  | "saved"
  | "alerts"
  | "profile";

export type Station = {
  id: number;
  name: string;
  district: string;
  latitude: number;
  longitude: number;
  aqi: number;
  pm25: number;
  pm10?: number;
  no2?: number;
  ozone?: number;
  co?: number;
  trend: number;
  slug?: string;
  city?: string;
  country?: string;
  country_code?: string;
  temperature?: number;
  humidity?: number;
  wind_kph?: number;
  precipitation?: number;
  weather_label?: string;
  rank?: number;
  source?: string;
  label?: string;
  forecast_aqi?: {
    h1: number;
    h3: number;
    h6: number;
    h12: number;
    h24: number;
  };
  forecast_pm25?: {
    h1: number;
    h3: number;
    h6: number;
    h12: number;
    h24: number;
  };
};

export type WorldOverview = {
  updated_at: string;
  source: string;
  is_live: boolean;
  points: Station[];
  ranking: Station[];
};

export type CityDetail = Station & {
  slug: string;
  country: string;
  label: string;
  updated_at: string;
  world_rank: number;
  world_city_count: number;
  pollutants: Record<string, number | string | null>;
  weather: Record<string, number | string | null>;
  hourly: Array<
    HourlyForecast & {
      pm10: number;
      precipitation_probability: number;
      weather_code: number;
    }
  >;
  daily: Array<{
    date: string;
    weather_code: number;
    temperature_max: number;
    temperature_min: number;
    precipitation_probability: number;
    uv_index: number;
  }>;
  forecast: { h1: number; h6: number; h12: number; h24: number };
  forecast_source: string;
};

export type HourlyForecast = {
  time: string;
  aqi: number;
  pm25: number;
  temperature: number;
  wind_kph: number;
};

export type Ranking = {
  rank: number;
  city: string;
  country: string;
  aqi: number;
  label: string;
};

export type AirQualityOverview = {
  updated_at: string;
  location: {
    name: string;
    country: string;
    latitude: number;
    longitude: number;
  };
  current: Station & {
    label: string;
    temperature: number;
    humidity: number;
    wind_kph: number;
    primary_pollutant: string;
  };
  model_forecast: { h1: number; h6: number; h12: number; h24: number };
  hourly: HourlyForecast[];
  stations: Station[];
  ranking: Ranking[];
};

export type PointDetail = {
  latitude: number;
  longitude: number;
  label: string;
  country: string;
  updated_at: string;
  current: {
    aqi: number;
    label: string;
    pm25: number;
    pm10: number;
    temperature: number;
    humidity: number;
    wind_kph: number;
    weather_label: string;
  };
  hourly: Array<
    HourlyForecast & {
      pm10: number;
      precipitation_probability: number;
      weather_code: number;
    }
  >;
  data_quality: {
    kind: string;
    confidence: string;
    source: string;
    limitations: string;
  };
};

export type HistoryPoint = {
  time: string;
  aqi: number;
  pm25: number;
  pm10: number;
  no2: number;
  ozone: number;
};

export type HistoryResponse = {
  latitude: number;
  longitude: number;
  days: number;
  source: string;
  values: HistoryPoint[];
};

export type SafeRoute = {
  id: string;
  label: "Cleanest" | "Fastest" | "Balanced" | string;
  distance_km: number;
  duration_minutes: number;
  average_aqi: number;
  max_aqi: number;
  exposure_score: number;
  geometry: number[][];
  data_kind: string;
};

export type RoutesResponse = {
  source: string;
  mode: string;
  routes: SafeRoute[];
};

export type GeocodedPlace = {
  id: string;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
  category: string;
};

export type GeocodeResponse = {
  query: string;
  source: string;
  places: GeocodedPlace[];
};

export type ExposureActivityType = "commute" | "walk" | "run" | "stationary";

export type ExposureActivity = {
  label: string;
  activity_type: ExposureActivityType;
  duration_minutes: number;
  latitude: number;
  longitude: number;
  transport_speed_kph?: number | null;
};

export type ExposureRequest = {
  health_tags: string[];
  activities: ExposureActivity[];
};

export type ExposureSource = {
  label: string;
  share_pct: number;
  pm25_dose: number;
};

export type ExposureScore = {
  score_0_100: number;
  level: "Low" | "Medium" | "High" | "Very High" | string;
  sources: ExposureSource[];
};

export type ExposureSuggestion = {
  action: string;
  kind: "delay" | "reroute" | "reschedule" | "avoid-zone" | string;
  estimated_reduction_pct: number;
  rationale: string;
};

export type ExposureReductionResponse = {
  suggestions: ExposureSuggestion[];
  total_estimated_reduction_pct: number;
};

export type IncidentClassification = {
  category: string;
  confidence: number;
  visibility_score: number;
};

export type IncidentZone = {
  horizon_minutes: number;
  polygon: number[][];
  centroid_lat: number;
  centroid_lon: number;
  radius_km: number;
};

export type IncidentAtRiskPlace = {
  place: {
    name: string;
    type?: string;
    latitude: number;
    longitude: number;
  };
  horizon_minutes: number;
  eta_label: string;
};

export type IncidentImpact = {
  report_id: string;
  classification: IncidentClassification;
  wind: { kph: number; direction_deg: number };
  sensor: { pm25: number; pm25_delta: number; anomaly: boolean };
  zones: IncidentZone[];
  at_risk_places: IncidentAtRiskPlace[];
  confidence: number;
  summary_text: string;
};

export type ModelEvaluationHorizon = {
  horizon_hours: number;
  mae: number;
  rmse: number;
  baseline_mae: number;
  baseline_rmse: number;
  improvement_pct: number;
};

export type ModelEvaluation = {
  horizons: ModelEvaluationHorizon[];
  model_manifest: Record<string, unknown>;
  baseline: string;
  source: string;
};

export type School = {
  school_key: string;
  name: string;
  city: string;
  latitude: number;
  longitude: number;
  student_count: number;
  is_demo_seed: boolean;
};

export type SchoolStatus = {
  school_key: string;
  name: string;
  current_pm25: number;
  is_demo_seed: boolean;
  status: "Normal" | "Caution" | "Move Indoors" | string;
  reason: string;
};

export type SchoolNotification = {
  id: string;
  school_key: string;
  triggered_by_report_id?: string | null;
  message: string;
  sent_at: string;
  channel: string;
  delivered: boolean;
  note?: string;
};

export type IncidentImpactPayload = {
  latitude: number;
  longitude: number;
  category: string;
  note: string;
  image_base64?: string | null;
  similar_report_count?: number;
  nearby_places: Array<{
    name: string;
    type: string;
    latitude: number;
    longitude: number;
  }>;
};
