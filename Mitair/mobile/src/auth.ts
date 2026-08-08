import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type Session, type User } from "@supabase/supabase-js";
import { makeRedirectUri } from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import {
  SUPABASE_IS_CONFIGURED,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
} from "./config";

const SUPABASE_NOT_CONFIGURED_MESSAGE =
  "Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in mobile/.env.local with values from your Supabase project, then rebuild the app.";

const SUPABASE_CLIENT_URL = SUPABASE_IS_CONFIGURED
  ? SUPABASE_URL
  : "https://placeholder.supabase.invalid";
const SUPABASE_CLIENT_KEY = SUPABASE_IS_CONFIGURED ? SUPABASE_PUBLISHABLE_KEY : "placeholder";

export const supabase = createClient(SUPABASE_CLIENT_URL, SUPABASE_CLIENT_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === "web",
  },
});

WebBrowser.maybeCompleteAuthSession();

function ensureSupabaseConfigured(): void {
  if (!SUPABASE_IS_CONFIGURED) {
    throw new Error(SUPABASE_NOT_CONFIGURED_MESSAGE);
  }
}

export async function getInitialSession(): Promise<Session | null> {
  if (!SUPABASE_IS_CONFIGURED) {
    return null;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw error;
  }
  return data.session;
}

export function displayNameForUser(user: User | null): string {
  if (!user) return "Volunteer";
  const metadata = user.user_metadata ?? {};
  const fullName =
    metadata.full_name ??
    metadata.name ??
    metadata.display_name ??
    metadata.user_name;
  if (typeof fullName === "string" && fullName.trim()) {
    return fullName.trim();
  }
  if (user.email) {
    return user.email.split("@", 1)[0];
  }
  return "Volunteer";
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  ensureSupabaseConfigured();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) {
    throw error;
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<void> {
  ensureSupabaseConfigured();
  const normalizedEmail = email.trim();
  const cleanName = displayName.trim();
  const { error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      data: cleanName
        ? {
            full_name: cleanName,
            display_name: cleanName,
          }
        : undefined,
    },
  });
  if (error) {
    throw error;
  }
}

export async function signOutUser(): Promise<void> {
  ensureSupabaseConfigured();
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export async function setUserDisplayName(displayName: string): Promise<void> {
  ensureSupabaseConfigured();
  const cleanName = displayName.trim();
  if (!cleanName) return;
  const { error } = await supabase.auth.updateUser({
    data: { full_name: cleanName, display_name: cleanName },
  });
  if (error) throw error;
}

export async function signInWithGoogle(displayName?: string): Promise<void> {
  ensureSupabaseConfigured();
  const redirectTo = makeRedirectUri({ scheme: "mitair", path: "auth/callback" });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: Platform.OS !== "web",
      queryParams: { access_type: "offline", prompt: "consent" },
    },
  });
  if (error) throw error;
  if (Platform.OS === "web") return;
  if (!data.url) throw new Error("Google sign-in URL was not created");

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success" || !result.url) {
    if (result.type === "cancel" || result.type === "dismiss") return;
    throw new Error("Google sign-in was not completed");
  }

  const normalized = result.url.replace("#", "?");
  const url = new URL(normalized);
  const accessToken = url.searchParams.get("access_token");
  const refreshToken = url.searchParams.get("refresh_token");
  if (!accessToken || !refreshToken) throw new Error("Google sign-in did not return a session");
  const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (sessionError) throw sessionError;
  if (displayName?.trim()) await setUserDisplayName(displayName);
}
