import * as HeroOutline from "react-native-heroicons/outline";
import type { ComponentType, ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export const colors = {
  ink: "#102C3D",
  text: "#294653",
  muted: "#6A7E86",
  soft: "#91A1A6",
  blue: "#218CB5",
  blueDark: "#116B8D",
  sky: "#E8F4F5",
  canvas: "#F2F6F3",
  card: "#FBFCF8",
  line: "#DCE6E1",
  good: "#69BD4B",
  moderate: "#F0C43D",
  sensitive: "#F39A3E",
  unhealthy: "#E85C57",
  veryUnhealthy: "#9853A8",
  hazardous: "#7D2D46",
};

export const fonts = {
  body: "DMSans_400Regular",
  medium: "DMSans_500Medium",
  bold: "DMSans_700Bold",
  display: "SpaceGrotesk_700Bold",
  displayMedium: "SpaceGrotesk_500Medium",
};

export type IconName =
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
  | "profile"
  | "search"
  | "location"
  | "chevron"
  | "close"
  | "share"
  | "plus"
  | "shield"
  | "clock"
  | "wind"
  | "droplet"
  | "temperature"
  | "sparkles"
  | "microphone"
  | "stop"
  | "send"
  | "check"
  | "warning"
  | "settings"
  | "language"
  | "help"
  | "logout"
  | "trash"
  | "camera"
  | "route"
  | "calendar"
  | "layers"
  | "more"
  | "refresh"
  | "userGroup"
  | "chart"
  | "home"
  | "work"
  | "park"
  | "gym"
  | "bell";

type HeroIcon = ComponentType<{
  color?: string;
  size?: number;
  strokeWidth?: number;
}>;
const icons = HeroOutline as unknown as Record<string, HeroIcon | undefined>;
const map: Record<IconName, HeroIcon | undefined> = {
  overview: icons.HomeIcon,
  home: icons.HomeIcon,
  map: icons.MapIcon,
  forecast: icons.CloudIcon,
  routes: icons.ArrowsRightLeftIcon,
  route: icons.MapIcon,
  copilot: icons.SparklesIcon,
  community: icons.UserGroupIcon,
  userGroup: icons.UserGroupIcon,
  analytics: icons.ChartBarIcon,
  chart: icons.PresentationChartLineIcon,
  school: icons.AcademicCapIcon,
  saved: icons.BookmarkIcon,
  alerts: icons.BellAlertIcon,
  bell: icons.BellIcon,
  profile: icons.UserCircleIcon,
  search: icons.MagnifyingGlassIcon,
  location: icons.MapPinIcon,
  chevron: icons.ChevronRightIcon,
  close: icons.XMarkIcon,
  share: icons.ShareIcon,
  plus: icons.PlusIcon,
  shield: icons.ShieldCheckIcon,
  clock: icons.ClockIcon,
  wind: icons.WindIcon,
  droplet: icons.BeakerIcon,
  temperature: icons.SunIcon,
  sparkles: icons.SparklesIcon,
  microphone: icons.MicrophoneIcon,
  stop: icons.StopIcon,
  send: icons.PaperAirplaneIcon,
  check: icons.CheckCircleIcon,
  warning: icons.ExclamationTriangleIcon,
  settings: icons.Cog6ToothIcon,
  language: icons.LanguageIcon,
  help: icons.QuestionMarkCircleIcon,
  logout: icons.ArrowRightOnRectangleIcon,
  trash: icons.TrashIcon,
  camera: icons.CameraIcon,
  calendar: icons.CalendarDaysIcon,
  layers: icons.Squares2X2Icon,
  more: icons.EllipsisHorizontalIcon,
  refresh: icons.ArrowPathIcon,
  work: icons.BuildingOfficeIcon,
  park: icons.SunIcon,
  gym: icons.BoltIcon,
};

export function Icon({
  name,
  size = 21,
  color = colors.ink,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const Component = map[name] ?? icons.SparklesIcon;
  return Component ? (
    <Component size={size} color={color} strokeWidth={2} />
  ) : null;
}

export function aqiColor(aqi: number): string {
  if (aqi <= 50) return colors.good;
  if (aqi <= 100) return colors.moderate;
  if (aqi <= 150) return colors.sensitive;
  if (aqi <= 200) return colors.unhealthy;
  if (aqi <= 300) return colors.veryUnhealthy;
  return colors.hazardous;
}

export function aqiLabel(aqi: number): string {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

export function formatHour(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function Card({
  children,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.card, style]}>
      {children}
    </View>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function SectionTitle({
  title,
  eyebrow,
  action,
  onAction,
}: {
  title: string;
  eyebrow?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionCopy}>
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={onAction}
          style={styles.actionLink}
        >
          <Text style={styles.actionText}>{action}</Text>
          <Icon name="chevron" size={15} color={colors.blueDark} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  icon,
  tone = "primary",
  disabled = false,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  tone?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        styles[`button_${tone}`],
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={compact ? 16 : 18}
          color={
            tone === "primary"
              ? "#FFFFFF"
              : tone === "danger"
                ? colors.unhealthy
                : colors.blueDark
          }
        />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          tone !== "primary" && styles.buttonTextSecondary,
          tone === "danger" && styles.buttonTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function DataBadge({
  kind = "Estimated",
  confidence = "Medium confidence",
}: {
  kind?: string;
  confidence?: string;
}) {
  return (
    <View style={styles.dataBadge}>
      <View style={styles.dataDot} />
      <Text style={styles.dataBadgeText}>
        {kind} · {confidence}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 26,
    padding: 20,
    shadowColor: "#315E60",
    shadowOpacity: 0.07,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
  },
  eyebrow: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 10,
    letterSpacing: 1.15,
    textTransform: "none",
    marginBottom: 5,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  sectionCopy: { flex: 1 },
  sectionTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 21,
    lineHeight: 26,
  },
  actionLink: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingLeft: 8,
  },
  actionText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 12 },
  button: {
    minHeight: 50,
    borderRadius: 17,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1.5,
  },
  buttonCompact: { minHeight: 40, paddingHorizontal: 12, borderRadius: 12 },
  button_primary: { backgroundColor: colors.ink, borderColor: colors.ink },
  button_secondary: { backgroundColor: colors.sky, borderColor: "#C9E1DF" },
  button_ghost: { backgroundColor: "rgba(255,255,255,.72)", borderColor: "rgba(255,255,255,.6)" },
  button_danger: { backgroundColor: "#FFF5F4", borderColor: "#F2CECB" },
  buttonDisabled: { opacity: 0.45 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
  buttonText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 13 },
  buttonTextSecondary: { color: colors.blueDark },
  buttonTextDanger: { color: colors.unhealthy },
  dataBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 7,
    backgroundColor: "rgba(255,255,255,.72)",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  dataDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.blue,
  },
  dataBadgeText: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 10,
  },
});
