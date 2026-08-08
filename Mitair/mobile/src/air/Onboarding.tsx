import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { useState } from "react";
import {
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import type { HealthTag } from "./productStore";

const ONBOARDING_KEY = "airguardian:onboarding-v1";

export type OnboardingProfile = { completed: boolean; name: string };

export async function loadOnboardingProfile(): Promise<OnboardingProfile> {
  try {
    const raw = await AsyncStorage.getItem(ONBOARDING_KEY);
    if (!raw) return { completed: false, name: "" };
    return JSON.parse(raw) as OnboardingProfile;
  } catch {
    return { completed: false, name: "" };
  }
}

export async function saveOnboardingProfile(
  name: string,
  completed = true,
): Promise<void> {
  await AsyncStorage.setItem(
    ONBOARDING_KEY,
    JSON.stringify({ completed, name: name.trim() }),
  );
}

function AirCompanion({ scene }: { scene: "welcome" | "personal" | "ready" }) {
  return (
    <View style={styles.artFrame}>
      <Svg width="100%" height="100%" viewBox="0 0 320 250">
        <Circle
          cx="160"
          cy="120"
          r="94"
          fill={scene === "ready" ? "#EAF8E3" : "#E8F5FC"}
        />
        <Circle cx="160" cy="120" r="68" fill="#55AFE0" />
        <Path
          d="M103 99c20-32 42-45 65-43 13 2 22 10 31 15 13 7 32 5 43 20-12 7-17 18-17 31 0 29-24 53-53 53-37 0-67-25-69-62z"
          fill="#78CA55"
        />
        <Circle cx="138" cy="108" r="10" fill="#fff" />
        <Circle cx="185" cy="108" r="10" fill="#fff" />
        <Circle cx="141" cy="109" r="4" fill="#17324A" />
        <Circle cx="182" cy="109" r="4" fill="#17324A" />
        <Path
          d="M145 135c10 9 22 9 33 0"
          stroke="#17324A"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M95 122c-23 0-35 12-42 28 19 2 34-1 46-10M226 118c24-4 39 3 49 18-19 7-35 7-48 0"
          stroke="#55AFE0"
          strokeWidth="12"
          strokeLinecap="round"
          fill="none"
        />
        {scene === "personal" ? (
          <>
            <Rect
              x="213"
              y="36"
              width="70"
              height="44"
              rx="18"
              fill="#17324A"
            />
            <Path
              d="M225 59h45"
              stroke="#fff"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </>
        ) : null}
        {scene === "ready" ? (
          <>
            <Circle cx="250" cy="58" r="30" fill="#F6C445" />
            <Path
              d="M238 58l8 8 17-20"
              stroke="#fff"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </>
        ) : null}
      </Svg>
    </View>
  );
}

type Props = {
  visible: boolean;
  initialName?: string;
  onFinish: (name: string, healthTags: HealthTag[]) => Promise<void> | void;
  onGoogle: (name: string, healthTags: HealthTag[]) => Promise<void> | void;
  onEmail: (name: string, healthTags: HealthTag[]) => Promise<void> | void;
};

export function Onboarding({
  visible,
  initialName = "",
  onFinish,
  onGoogle,
  onEmail,
}: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initialName);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [intent, setIntent] = useState<"setup" | "guest" | "signin">("setup");
  const [healthTags, setHealthTags] = useState<HealthTag[]>(["general"]);

  const finish = async (action: "guest" | "google" | "email") => {
    if (!name.trim()) {
      setError("Tell us what to call you first.");
      setStep(1);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveOnboardingProfile(name, true);
      if (action === "google") await onGoogle(name.trim(), healthTags);
      else if (action === "email") await onEmail(name.trim(), healthTags);
      else await onFinish(name.trim(), healthTags);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not finish setup",
      );
    } finally {
      setBusy(false);
    }
  };

  const enableLocation = async () => {
    const result = await Location.requestForegroundPermissionsAsync();
    setLocationEnabled(result.granted);
  };
  const enableNotifications = async () => {
    const result = await Notifications.requestPermissionsAsync();
    setNotificationsEnabled(result.granted);
  };

  const nextDisabled = step === 1 && !name.trim();
  const next = () => {
    if (step === 0) {
      setIntent("setup");
      setStep(1);
      return;
    }
    if (step === 1) {
      if (!name.trim()) return;
      if (intent === "guest") {
        finish("guest");
        return;
      }
      if (intent === "signin") {
        setStep(4);
        return;
      }
    }
    setStep(step + 1);
  };
  const healthOptions: Array<[HealthTag, string]> = [
    ["general", "General"],
    ["child", "Child"],
    ["older-adult", "Older adult"],
    ["asthma", "Asthma"],
    ["allergies", "Allergies"],
    ["athlete", "Athlete"],
    ["pregnancy", "Pregnancy"],
  ];
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
    >
      <SafeAreaView style={styles.safe}>
        <View style={styles.ambientOne} />
        <View style={styles.ambientTwo} />
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            onPress={() => step > 0 && setStep(step - 1)}
            disabled={step === 0}
            style={styles.backButton}
          >
            <Text style={[styles.backText, step === 0 && styles.invisible]}>
              ←
            </Text>
          </Pressable>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${((step + 1) / 5) * 100}%` },
              ]}
            />
          </View>
          <Text style={styles.progressText}>{step + 1}/5</Text>
        </View>

        <View style={styles.content}>
          {step === 0 ? (
            <>
              <AirCompanion scene="welcome" />
              <Text style={styles.kicker}>AI EXPOSURE PREVENTION</Text>
              <Text style={styles.title}>
                We measure the decision, not just the air.
              </Text>
              <Text style={styles.body}>
                Mitair predicts how pollution will affect you, spots
                emerging environmental incidents, and recommends the action that
                minimizes your exposure — built for parents and schools first.
              </Text>
              <View style={styles.welcomeLinks}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIntent("guest");
                    setStep(1);
                  }}
                >
                  <Text style={styles.welcomeLink}>Explore as Guest</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIntent("signin");
                    setStep(1);
                  }}
                >
                  <Text style={styles.welcomeLink}>Sign In</Text>
                </Pressable>
              </View>
            </>
          ) : null}
          {step === 1 ? (
            <>
              <AirCompanion scene="personal" />
              <Text style={styles.title}>What should we call you?</Text>
              <Text style={styles.body}>
                We ask before sign-in so your experience feels yours from the
                first screen.
              </Text>
              <TextInput
                value={name}
                onChangeText={setName}
                autoFocus
                placeholder="Your first name"
                placeholderTextColor="#93A7B3"
                style={styles.nameInput}
                maxLength={50}
              />
            </>
          ) : null}
          {step === 2 ? (
            <>
              <AirCompanion scene="ready" />
              <Text style={styles.title}>Make alerts useful, not noisy.</Text>
              <Text style={styles.body}>
                Location finds nearby stations. Notifications warn you only when
                conditions materially change.
              </Text>
              <Pressable
                accessibilityRole="button"
                style={[
                  styles.permissionCard,
                  locationEnabled && styles.permissionDone,
                ]}
                onPress={enableLocation}
              >
                <View>
                  <Text style={styles.permissionTitle}>
                    Use current location
                  </Text>
                  <Text style={styles.permissionBody}>
                    Nearby air, weather and city details
                  </Text>
                </View>
                <Text style={styles.permissionAction}>
                  {locationEnabled ? "Enabled ✓" : "Enable"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={[
                  styles.permissionCard,
                  notificationsEnabled && styles.permissionDone,
                ]}
                onPress={enableNotifications}
              >
                <View>
                  <Text style={styles.permissionTitle}>Air-quality alerts</Text>
                  <Text style={styles.permissionBody}>
                    AQI spikes and clean-air windows
                  </Text>
                </View>
                <Text style={styles.permissionAction}>
                  {notificationsEnabled ? "Enabled ✓" : "Enable"}
                </Text>
              </Pressable>
            </>
          ) : null}
          {step === 3 ? (
            <>
              <AirCompanion scene="personal" />
              <Text style={styles.title}>Who should Mitair protect?</Text>
              <Text style={styles.body}>
                Choose all that apply. This changes caution levels, not medical
                diagnosis.
              </Text>
              <View style={styles.choiceGrid}>
                {healthOptions.map(([value, label]) => (
                  <Pressable
                    key={value}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: healthTags.includes(value) }}
                    style={[
                      styles.choiceChip,
                      healthTags.includes(value) && styles.choiceChipActive,
                    ]}
                    onPress={() =>
                      setHealthTags((items) =>
                        items.includes(value)
                          ? items.filter((item) => item !== value)
                          : [...items, value],
                      )
                    }
                  >
                    <Text
                      style={[
                        styles.choiceText,
                        healthTags.includes(value) && styles.choiceTextActive,
                      ]}
                    >
                      {healthTags.includes(value) ? "✓ " : ""}
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {step === 4 ? (
            <>
              <AirCompanion scene="ready" />
              <Text style={styles.title}>
                You’re ready, {name.trim() || "explorer"}.
              </Text>
              <Text style={styles.body}>
                Sign in to sync saved cities and alerts across Android and the
                web.
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.googleButton}
                onPress={() => finish("google")}
              >
                <Text style={styles.googleMark}>G</Text>
                <Text style={styles.googleText}>Continue with Google</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.emailButton}
                onPress={() => finish("email")}
              >
                <Text style={styles.emailText}>Continue with email</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => finish("guest")}
              >
                <Text style={styles.guestText}>
                  Explore first without an account
                </Text>
              </Pressable>
            </>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        {step < 4 ? (
          <Pressable
            accessibilityRole="button"
            disabled={nextDisabled}
            style={[
              styles.continueButton,
              nextDisabled && styles.continueDisabled,
            ]}
            onPress={next}
          >
            <Text style={styles.continueText}>
              {step === 0
                ? "Get started"
                : step === 1 && intent === "guest"
                  ? "Explore the map"
                  : step === 1 && intent === "signin"
                    ? "Continue to sign in"
                    : "Continue"}
            </Text>
          </Pressable>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: "#F6FAF7",
    paddingHorizontal: 24,
  },
  ambientOne: {
    position: "absolute",
    width: 420,
    height: 420,
    borderRadius: 210,
    right: -190,
    top: -180,
    backgroundColor: "#E0F1ED",
  },
  ambientTwo: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    left: -190,
    bottom: -190,
    backgroundColor: "#E2EFF6",
  },
  top: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingTop: 14,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  backText: { fontSize: 30, color: "#17324A" },
  invisible: { opacity: 0 },
  progressTrack: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    backgroundColor: "rgba(16,44,61,.10)",
    overflow: "hidden",
  },
  progressFill: { height: 10, borderRadius: 5, backgroundColor: "#69BD4B" },
  progressText: {
    width: 34,
    fontWeight: "700",
    fontSize: 11,
    color: "#6C8191",
  },
  content: {
    flex: 1,
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    justifyContent: "center",
  },
  artFrame: { width: "100%", height: 210, marginBottom: 6 },
  kicker: {
    color: "#116B8D",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.3,
    marginBottom: 7,
  },
  title: {
    color: "#102C3D",
    fontSize: 40,
    lineHeight: 44,
    fontWeight: "800",
    letterSpacing: -1,
  },
  body: {
    color: "#667B83",
    fontSize: 16,
    lineHeight: 24,
    marginTop: 12,
    maxWidth: 580,
  },
  welcomeLinks: { flexDirection: "row", gap: 24, marginTop: 15 },
  welcomeLink: { color: "#1679B4", fontSize: 13, fontWeight: "800" },
  nameInput: {
    height: 70,
    borderWidth: 1.5,
    borderColor: "#CBDAD5",
    borderRadius: 22,
    marginTop: 24,
    paddingHorizontal: 22,
    fontSize: 22,
    color: "#102C3D",
    fontWeight: "600",
    backgroundColor: "rgba(255,255,255,.78)",
  },
  permissionCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1.5,
    borderColor: "#D7E2DD",
    borderRadius: 24,
    padding: 18,
    marginTop: 12,
    gap: 10,
    backgroundColor: "rgba(255,255,255,.72)",
  },
  permissionDone: { backgroundColor: "#EFF9EA", borderColor: "#A8D893" },
  permissionTitle: { color: "#17324A", fontSize: 14, fontWeight: "800" },
  permissionBody: { color: "#6C8191", fontSize: 10, marginTop: 2 },
  permissionAction: { color: "#1679B4", fontWeight: "800", fontSize: 11 },
  choiceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 18 },
  choiceChip: {
    width: "48%",
    minHeight: 64,
    borderWidth: 1.5,
    borderColor: "#D7E2DD",
    borderRadius: 22,
    paddingHorizontal: 16,
    alignItems: "flex-start",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,.72)",
  },
  choiceChipActive: { backgroundColor: "#E1F2EC", borderColor: "#79BDA7" },
  choiceText: { color: "#60757D", fontWeight: "700", fontSize: 13 },
  choiceTextActive: { color: "#116B6A" },
  googleButton: {
    height: 52,
    borderWidth: 1.5,
    borderColor: "#DDE7EC",
    borderRadius: 19,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginTop: 16,
  },
  googleMark: { color: "#4285F4", fontSize: 19, fontWeight: "900" },
  googleText: { color: "#17324A", fontWeight: "800", fontSize: 14 },
  emailButton: {
    height: 52,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#102C3D",
    marginTop: 8,
  },
  emailText: { color: "white", fontWeight: "800", fontSize: 14 },
  guestText: {
    color: "#1679B4",
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 12,
  },
  error: { color: "#D95656", fontSize: 11, marginTop: 8, textAlign: "center" },
  continueButton: {
    height: 58,
    borderRadius: 21,
    backgroundColor: "#102C3D",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    marginBottom: 16,
    shadowColor: "#102C3D",
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  continueDisabled: { backgroundColor: "#DCE4E8" },
  continueText: { color: "white", fontSize: 15, fontWeight: "800" },
});
