import Constants from "expo-constants";
import { Platform } from "react-native";

type ExtraConfig = {
  apiBaseUrl?: string;
  mitairApiKey?: string;
  googleMapsApiKey?: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
};

const extra = (Constants.expoConfig?.extra ?? {}) as ExtraConfig;

// Port 8000 is commonly occupied by Docker Desktop projects on the target workstation.
// Mitair uses 8001 for local development; production always overrides this with EXPO_PUBLIC_API_BASE_URL.
const localApiBaseUrl = Platform.OS === "web" ? "http://127.0.0.1:8001/api/v1" : "http://10.0.2.2:8001/api/v1";

const publicApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? extra.apiBaseUrl ?? "";
const publicApiKey = process.env.EXPO_PUBLIC_MITAIR_API_KEY ?? extra.mitairApiKey ?? "";
const publicGoogleMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? extra.googleMapsApiKey ?? "";
const publicSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? extra.supabaseUrl ?? "";
const publicSupabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? extra.supabasePublishableKey ?? "";

export const API_BASE_URL = publicApiBaseUrl.trim() || localApiBaseUrl;

export const MITAIR_API_KEY = publicApiKey;

// Client-side Google Maps key. Read from app.config extra so we can decide
// whether to render react-native-maps' MapView at all. On Android the native
// MapView always tries to initialize Google Maps; if the manifest does not
// contain a key it crashes with `addViewAt: failed to insert view`.
export const GOOGLE_MAPS_KEY = publicGoogleMapsKey;

export const HAS_NATIVE_GOOGLE_MAPS = GOOGLE_MAPS_KEY.trim().length > 0;

export const SUPABASE_URL = publicSupabaseUrl;

export const SUPABASE_PUBLISHABLE_KEY = publicSupabaseKey;

const SUPABASE_URL_PLACEHOLDERS = new Set<string>([
  "",
  "https://your-project-ref.supabase.co",
]);

const SUPABASE_KEY_PLACEHOLDER_PREFIXES = ["sb_publishable_..."];

function isPlaceholderSupabaseKey(value: string): boolean {
  if (value.length === 0) return true;
  return SUPABASE_KEY_PLACEHOLDER_PREFIXES.some((placeholder) => value === placeholder);
}

export const SUPABASE_IS_CONFIGURED =
  !SUPABASE_URL_PLACEHOLDERS.has(SUPABASE_URL.trim()) &&
  !isPlaceholderSupabaseKey(SUPABASE_PUBLISHABLE_KEY.trim());

export const NETWORK_TIMEOUT_MS = 15000;
