// IQAir-style production mobile theme for Mitair.
// Light native surfaces, compact cards, green & blue navigation accents, semantic AQ colors.
export const palette = {
  // Text and ink
  ink: "#0F172A",
  midnight: "#1E293B",
  abyss: "#475569",
  text: "#0F172A",
  textMuted: "#64748B",
  textSoft: "#94A3B8",
  onRisk: "white",
  // Brand and accents (Mitair: Eco is leaf green, Trace is sea blue)
  leafGreen: "#4E9F3D",
  seaBlue: "#0077B6",
  current: "#0077B6", // Trace (sea blue)
  mist: "#028090",    // Soft teal-blue
  reef: "#4E9F3D",    // Eco (leaf green)
  foam: "#334155",
  // Status
  safe: "#4E9F3D",    // Leaf green for safe/clean water
  warning: "#F59E0B", // Friendly amber
  danger: "#EF4444",  // Alert red
  // Surfaces
  surface: "#FFFFFF",
  surfaceRaised: "#F8FAFC",
  surfaceMuted: "#F1F5F9",
  inputSurface: "#F8FAFC",
  uploadSurface: "#F8FAFC",
  mapOverlay: "rgba(255, 255, 255, 0.95)",
  bottomNav: "rgba(255, 255, 255, 0.98)",
  drawerScrim: "rgba(15, 23, 42, 0.4)",
  ring: "rgba(0, 119, 182, 0.15)",
  glass: "#FFFFFF",
  glassSoft: "#F8FAFC",
  border: "rgba(15, 23, 42, 0.08)",
  borderStrong: "rgba(15, 23, 42, 0.14)",
  shadow: "rgba(15, 23, 42, 0.06)",
  chipSky: "#E0F2FE", // Soft light sea blue
  chipMint: "#DCFCE7", // Soft light leaf green
  chipAmber: "#FEF3C7",
  chipRose: "#FEE2E2",
};

export const gradients = {
  background: ["#F8FAFC", "#F1F5F9", "#E2E8F0"] as const,
  accent: ["#4E9F3D", "#0077B6"] as const, // Leaf green to Sea Blue gradient!
  accentBlue: ["#0077B6", "#0096C7"] as const,
  accentGreen: ["#4E9F3D", "#70C050"] as const,
  alert: ["#EF4444", "#F59E0B"] as const,
  // Hero card gradients per danger level.
  heroLow: ["#66BB6A", "#4E9F3D"] as const,
  heroMedium: ["#FBBF24", "#F59E0B"] as const,
  heroHigh: ["#F87171", "#EF4444"] as const,
};

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
};

export const cardShadow = {
  shadowColor: "#0F172A",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
};

