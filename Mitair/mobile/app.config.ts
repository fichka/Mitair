import type { ExpoConfig } from "expo/config";

const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? "";
const mitairApiKey = process.env.EXPO_PUBLIC_MITAIR_API_KEY ?? "";
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

// Note: `edgeToEdgeEnabled` and `predictiveBackGestureEnabled` are valid Expo
// SDK 55 Android properties but are not yet declared in @expo/config-types.
// We keep them but relax the typing to avoid a false-positive tsc error.
const config = {
  name: "Mitair",
  slug: "mitair",
  scheme: "mitair",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  newArchEnabled: true,
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#EAF6FC",
  },
  ios: {
    supportsTablet: true,
  },
  android: {
    package: "ai.mitair.app",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#f2f4f7",
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: true,
    permissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
  },
  web: {
    favicon: "./assets/favicon.png",
    output: "single",
    bundler: "metro",
  },
  extra: {
    apiBaseUrl,
    mitairApiKey,
    googleMapsApiKey,
    supabaseUrl,
    supabasePublishableKey,
  },
  plugins: [
    "expo-font",
    "expo-sharing",
    "expo-web-browser",
    "expo-notifications",
    [
      "expo-speech-recognition",
      {
        microphonePermission: "Allow Mitair to hear your air-quality question.",
        speechRecognitionPermission: "Allow Mitair to convert your question to text.",
        androidSpeechServicePackages: ["com.google.android.googlequicksearchbox", "com.google.android.as"],
      },
    ],
    ...(googleMapsApiKey
      ? [
          [
            "react-native-maps",
            {
              androidGoogleMapsApiKey: googleMapsApiKey,
            },
          ],
        ]
      : []),
  ],
};

export default config;
