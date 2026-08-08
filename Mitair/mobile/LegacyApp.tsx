import { BlurView } from "expo-blur";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Sharing from "expo-sharing";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { DMSans_400Regular, DMSans_500Medium, DMSans_700Bold, useFonts as useBodyFonts } from "@expo-google-fonts/dm-sans";
import { SpaceGrotesk_500Medium, SpaceGrotesk_700Bold, useFonts as useDisplayFonts } from "@expo-google-fonts/space-grotesk";
import * as HeroSolid from "react-native-heroicons/solid";
import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Alert,
  AccessibilityInfo,
  GestureResponderEvent,
  findNodeHandle,
  Image,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  PanResponder,
  PanResponderGestureState,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  UIManager,
  useWindowDimensions,
  View,
  ViewStyle,
  Vibration,
  Easing,
} from "react-native";
import MapView, { Callout, Circle, Heatmap, Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle as SvgCircle, Path } from "react-native-svg";

import { addScanComment, authHeaders, createScan, deleteScan, fetchScanDetail, fetchWorkspaceData } from "./src/api";
import {
  displayNameForUser,
  getInitialSession,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  supabase,
} from "./src/auth";
import { API_BASE_URL, HAS_NATIVE_GOOGLE_MAPS, SUPABASE_IS_CONFIGURED } from "./src/config";
import {
  bumpPendingScanAttempt,
  clearWorkspaceSnapshot,
  enqueuePendingScan,
  hideScanLocally,
  loadPinnedScans,
  loadHiddenScanIds,
  loadLocale,
  loadPendingScans,
  loadWorkspaceSnapshot,
  pinScanLocally,
  prunePinnedScans,
  removePendingScan,
  type PinnedScanRecord,
  saveLocale,
  saveWorkspaceSnapshot,
  unpinScanLocally,
  type PendingScan,
} from "./src/persistence";
import { cardShadow, gradients, palette, spacing } from "./src/theme";
import { Logo } from "./src/Logo";
import {
  CommentItem,
  DashboardOut,
  FeedItemOut,
  HeatPointOut,
  MapConfigOut,
  ObservationFormState,
  ScanDetail,
  ScanSummary,
  TabKey,
  TimelineBucketOut,
} from "./src/types";
import { Locale, localeLabels, messages } from "./src/i18n";
import { buildRegion, fmtDate, fmtShortDate, riskColor, riskLabel } from "./src/utils";

const EMPTY_FORM: ObservationFormState = {
  title: "",
  collector_name: "Volunteer",
  note: "",
  water_source_type: "groundwater",
  location_method: "manual",
  location_label: "",
  latitude: "44.8488",
  longitude: "65.4823",
  sampled_at: new Date().toISOString().slice(0, 19),
};

const COORDINATE_PATTERN = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;

function parseCoordinateInput(value: string, min: number, max: number): string | null {
  const trimmed = value.trim();
  if (!COORDINATE_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return trimmed;
}

const iconSizes = {
  inline: 14,
  control: 18,
  nav: 20,
  toolbar: 22,
  hero: 28,
  display: 42,
} as const;

type AppIconName =
  | "adjustments"
  | "arrow-down-tray"
  | "arrow-left-on-rectangle"
  | "arrow-path"
  | "arrow-up-tray"
  | "bars"
  | "beaker"
  | "bolt"
  | "camera"
  | "chat"
  | "check-circle"
  | "chevron-down"
  | "chevron-forward"
  | "chevron-up"
  | "clock"
  | "cloud-upload"
  | "cpu"
  | "document-text"
  | "face-frown"
  | "face-smile"
  | "flag"
  | "leaf"
  | "location"
  | "map"
  | "megaphone"
  | "pencil"
  | "photo-plus"
  | "pin"
  | "search"
  | "share"
  | "sparkles"
  | "trash"
  | "users"
  | "x-mark";

type HeroIconComponent = ComponentType<{ color?: string; size?: number; strokeWidth?: number }>;

const heroSolidIcons = HeroSolid as unknown as Record<string, HeroIconComponent | undefined>;

const heroIconByName: Record<AppIconName, HeroIconComponent | undefined> = {
  adjustments: heroSolidIcons.AdjustmentsHorizontalIcon,
  "arrow-down-tray": heroSolidIcons.ArrowDownTrayIcon,
  "arrow-left-on-rectangle": heroSolidIcons.ArrowLeftOnRectangleIcon,
  "arrow-path": heroSolidIcons.ArrowPathIcon,
  "arrow-up-tray": heroSolidIcons.ArrowUpTrayIcon,
  bars: heroSolidIcons.Bars3Icon,
  beaker: heroSolidIcons.BeakerIcon,
  bolt: heroSolidIcons.BoltIcon,
  camera: heroSolidIcons.CameraIcon,
  chat: heroSolidIcons.ChatBubbleLeftEllipsisIcon,
  "check-circle": heroSolidIcons.CheckCircleIcon,
  "chevron-down": heroSolidIcons.ChevronDownIcon,
  "chevron-forward": heroSolidIcons.ChevronRightIcon,
  "chevron-up": heroSolidIcons.ChevronUpIcon,
  clock: heroSolidIcons.ClockIcon,
  "cloud-upload": heroSolidIcons.CloudArrowUpIcon,
  cpu: heroSolidIcons.CpuChipIcon,
  "document-text": heroSolidIcons.DocumentTextIcon,
  "face-frown": heroSolidIcons.FaceFrownIcon,
  "face-smile": heroSolidIcons.FaceSmileIcon,
  flag: heroSolidIcons.FlagIcon,
  leaf: heroSolidIcons.BeakerIcon,
  location: heroSolidIcons.MapPinIcon,
  map: heroSolidIcons.MapIcon,
  megaphone: heroSolidIcons.MegaphoneIcon,
  pencil: heroSolidIcons.PencilSquareIcon,
  "photo-plus": heroSolidIcons.PhotoIcon,
  pin: heroSolidIcons.BookmarkIcon,
  search: heroSolidIcons.MagnifyingGlassIcon,
  share: heroSolidIcons.ShareIcon,
  sparkles: heroSolidIcons.SparklesIcon,
  trash: heroSolidIcons.TrashIcon,
  users: heroSolidIcons.UserGroupIcon,
  "x-mark": heroSolidIcons.XMarkIcon,
};

function AppIcon({ name, size = iconSizes.control, color }: { name: AppIconName; size?: number; color: string }) {
  const Icon = heroIconByName[name] ?? heroSolidIcons.QuestionMarkCircleIcon ?? heroSolidIcons.SparklesIcon;
  if (!Icon) return null;
  return <Icon size={size} color={color} />;
}

type AuthMode = "signin" | "signup";

const AUTH_COPY: Record<
  Locale,
  {
    eyebrow: string;
    title: string;
    body: string;
    name: string;
    email: string;
    password: string;
    signIn: string;
    signUp: string;
    toggleToSignUp: string;
    toggleToSignIn: string;
    passwordHint: string;
  }
> = {
  en: {
    eyebrow: "Supabase access",
    title: "Sign in to Mitair",
    body: "Use your account to keep this device signed in and unlock Google login.",
    name: "Display name",
    email: "Email",
    password: "Password",
    signIn: "Sign in",
    signUp: "Create account",
    toggleToSignUp: "Need an account? Create one",
    toggleToSignIn: "Already have an account? Sign in",
    passwordHint: "Use at least 6 characters for a new account.",
  },
  ru: {
    eyebrow: "Доступ Supabase",
    title: "Войдите в Mitair",
    body: "Используйте аккаунт, чтобы оставаться в системе на этом устройстве и входить через Google.",
    name: "Отображаемое имя",
    email: "Эл. почта",
    password: "Пароль",
    signIn: "Войти",
    signUp: "Создать аккаунт",
    toggleToSignUp: "Нужен аккаунт? Создать",
    toggleToSignIn: "Уже есть аккаунт? Войти",
    passwordHint: "Для нового аккаунта используйте не менее 6 символов.",
  },
  kk: {
    eyebrow: "Supabase кіруі",
    title: "Mitair жүйесіне кіріңіз",
    body: "Осы құрылғыда сеансты сақтау және Google арқылы кіру үшін аккаунтыңызды пайдаланыңыз.",
    name: "Көрінетін ат",
    email: "Эл. пошта",
    password: "Құпиясөз",
    signIn: "Кіру",
    signUp: "Аккаунт ашу",
    toggleToSignUp: "Аккаунт керек пе? Ашып алыңыз",
    toggleToSignIn: "Аккаунтыңыз бар ма? Кіріңіз",
    passwordHint: "Жаңа аккаунт үшін кемінде 6 таңба қолданыңыз.",
  },
};

const INTEL_COPY: Record<
  Locale,
  {
    liveIntel: string;
    liveMap: string;
    layers: string;
    contamination: string;
    trends: string;
    sources: string;
    risk: string;
    scanDensity: string;
    latestHotspot: string;
    noHotspot: string;
    selectedPoint: string;
    reports: string;
    riskScore: string;
    trend: string;
    sourceHypothesis: string;
    nearbySources: string;
    currentLocation: string;
    coordinatePanel: string;
    coordinateHint: string;
    samplePanel: string;
    sampleHint: string;
    aiPanel: string;
    aiHint: string;
    useGps: string;
    manualLocation: string;
    eventDetails: string;
    particles: string;
    weather: string;
    note: string;
    addComment: string;
    commentPlaceholder: string;
  }
> = {
  en: {
    liveIntel: "Live contamination intelligence",
    liveMap: "Map-first field console",
    layers: "Layers",
    contamination: "Pollution",
    trends: "Trends",
    sources: "Sources",
    risk: "Risk",
    scanDensity: "Scan density",
    latestHotspot: "Latest hotspot",
    noHotspot: "No hotspot selected",
    selectedPoint: "Selected point",
    reports: "reports",
    riskScore: "Risk score",
    trend: "Trend",
    sourceHypothesis: "Likely source",
    nearbySources: "Nearby sources",
    currentLocation: "Current live location",
    coordinatePanel: "Location and coordinates",
    coordinateHint: "GPS, manual coordinates, street or field label",
    samplePanel: "Sample details",
    sampleHint: "Collector, water source, time and field note",
    aiPanel: "AI pipeline",
    aiHint: "YOLO, explanation adapter and map provider",
    useGps: "Use live GPS",
    manualLocation: "Manual location",
    eventDetails: "Event details",
    particles: "Particles",
    weather: "Weather",
    note: "Note",
    addComment: "Add comment",
    commentPlaceholder: "Leave a field comment",
  },
  ru: {
    liveIntel: "Оперативная карта загрязнения",
    liveMap: "Карта мониторинга",
    layers: "Слои",
    contamination: "Загрязнение",
    trends: "Тренды",
    sources: "Источники",
    risk: "Риск",
    scanDensity: "Плотность сканов",
    latestHotspot: "Активный хотспот",
    noHotspot: "Точка не выбрана",
    selectedPoint: "Выбранная точка",
    reports: "отчётов",
    riskScore: "Индекс риска",
    trend: "Динамика",
    sourceHypothesis: "Вероятный источник",
    nearbySources: "Объекты рядом",
    currentLocation: "Текущая геолокация",
    coordinatePanel: "Локация и координаты",
    coordinateHint: "GPS, ручные координаты, улица или полевая метка",
    samplePanel: "Детали пробы",
    sampleHint: "Сборщик, источник воды, время и полевая заметка",
    aiPanel: "AI-пайплайн",
    aiHint: "YOLO, объяснение и поставщик карт",
    useGps: "Использовать GPS",
    manualLocation: "Ручная локация",
    eventDetails: "Детали события",
    particles: "Частицы",
    weather: "Погода",
    note: "Заметка",
    addComment: "Добавить комментарий",
    commentPlaceholder: "Оставить полевой комментарий",
  },
  kk: {
    liveIntel: "Ластану картасы",
    liveMap: "Далалық гео-консоль",
    layers: "Қабаттар",
    contamination: "Ластану",
    trends: "Трендтер",
    sources: "Көздер",
    risk: "Қауіп",
    scanDensity: "Скан тығыздығы",
    latestHotspot: "Белсенді хотспот",
    noHotspot: "Нүкте таңдалмады",
    selectedPoint: "Таңдалған нүкте",
    reports: "есеп",
    riskScore: "Қауіп индексі",
    trend: "Динамика",
    sourceHypothesis: "Ықтимал көз",
    nearbySources: "Жақын нысандар",
    currentLocation: "Ағымдағы геолокация",
    coordinatePanel: "Локация және координаттар",
    coordinateHint: "GPS, қолмен координат, көше немесе дала белгісі",
    samplePanel: "Үлгі деректері",
    sampleHint: "Жинаушы, су көзі, уақыт және дала жазбасы",
    aiPanel: "AI-пайплайн",
    aiHint: "YOLO, түсіндіру және карта провайдері",
    useGps: "GPS қолдану",
    manualLocation: "Қолмен енгізу",
    eventDetails: "Оқиға деректері",
    particles: "Бөлшектер",
    weather: "Ауа райы",
    note: "Жазба",
    addComment: "Пікір қосу",
    commentPlaceholder: "Далалық пікір қалдыру",
  },
};

function localDateTimeForInput(date = new Date()): string {
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 19);
}

function makeEmptyForm(collectorName = "Volunteer"): ObservationFormState {
  return {
    ...EMPTY_FORM,
    collector_name: collectorName,
    sampled_at: localDateTimeForInput(),
  };
}

function formatLocationLabel(addresses: Awaited<ReturnType<typeof Location.reverseGeocodeAsync>>, locale: Locale): string {
  const first = addresses[0];
  if (!first) return INTEL_COPY[locale].currentLocation;
  const streetLine = [first.name, first.street].filter(Boolean).join(" ");
  const placeLine = [first.city, first.subregion, first.region].filter(Boolean).join(", ");
  return streetLine || placeLine || INTEL_COPY[locale].currentLocation;
}

function buildConnectionMessage(locale: Locale, apiBaseUrl: string): string {
  if (locale === "ru") {
    return `Не удалось связаться с бэкендом Mitair. Убедитесь, что API доступен по адресу ${apiBaseUrl} и нажмите Повторить. Если приложение открыто на телефоне, телефон и ноутбук должны быть в одной сети Wi-Fi.`;
  }
  if (locale === "kk") {
    return `Mitair бэкендіне қосылу мүмкін болмады. API ${apiBaseUrl} адресінде қолжетімді екеніне көз жеткізіңіз де, Қайталау түймесін басыңыз. Егер қолданба телефонда ашық болса, телефон мен ноутбук бір Wi-Fi желісінде болуы керек.`;
  }
  return `We could not contact the Mitair backend. Make sure the API is reachable at ${apiBaseUrl} and tap Retry. If you are using a phone, keep the phone and laptop on the same Wi-Fi network.`;
}

function verdictLabel(
  status: FeedItemOut["verdict_status"] | HeatPointOut["verdict_status"],
  locale: Locale,
): string {
  if (status === "confirmed") return messages[locale].verdict.confirmed;
  if (status === "rejected") return messages[locale].verdict.rejected;
  if (status === "contested") return messages[locale].verdict.contested;
  return messages[locale].verdict.awaiting;
}

function verdictColor(status: FeedItemOut["verdict_status"] | HeatPointOut["verdict_status"]): string {
  if (status === "confirmed") return palette.safe;
  if (status === "rejected") return palette.danger;
  if (status === "contested") return palette.warning;
  return palette.textMuted;
}

function TopographicBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      <LinearGradient colors={gradients.background} style={StyleSheet.absoluteFillObject} />
    </View>
  );
}

type RailProps = {
  scans: ScanSummary[];
  selectedScanId: string | null;
  onSelect: (id: string) => void;
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  locale: Locale;
  onDelete?: (id: string) => void;
  pinnedScanIds?: string[];
  onTogglePin?: (id: string) => void;
  onClose?: () => void;
  inDrawer?: boolean;
};

function NavigationRail({ scans, selectedScanId, onSelect, activeTab, onTabChange, locale, onDelete, pinnedScanIds = [], onTogglePin, onClose, inDrawer }: RailProps) {
  const tabs: Array<{ key: TabKey; label: string; icon: AppIconName }> = [
    { key: "assistant", label: messages[locale].tabs.assistant, icon: "sparkles" },
    { key: "map", label: messages[locale].tabs.map, icon: "map" },
    { key: "capture", label: messages[locale].tabs.capture, icon: "camera" },
    { key: "community", label: messages[locale].tabs.community, icon: "users" },
  ];
  const sections = groupHistoryScans(scans, locale, pinnedScanIds);

  return (
    <View style={[styles.rail, inDrawer && styles.railInDrawer]}>
      <BlurView intensity={18} tint="light" style={styles.railInner}>
        <View style={styles.brandBlock}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
            <Logo size={42} />
            <Text style={[styles.brandTitle, { marginLeft: 8 }]}>
              <Text style={{ color: "#4E9F3D" }}>Eco</Text>
              <Text style={{ color: "#0077B6" }}>Trace</Text>
            </Text>
          </View>
          <Text style={styles.brandText}>{messages[locale].rail.subtitle}</Text>
        </View>

        <View style={styles.navList}>
          {tabs.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <AnimatedPressable key={tab.key} onPress={() => onTabChange(tab.key)} style={[styles.navButton, selected && styles.navButtonActive]}>
                <AppIcon name={tab.icon} size={iconSizes.nav} color={selected ? palette.foam : palette.textMuted} />
                <Text style={[styles.navLabel, selected && styles.navLabelActive]}>{tab.label}</Text>
              </AnimatedPressable>
            );
          })}
        </View>

        <View style={styles.historyHeader}>
          <Text style={styles.sectionKick}>{messages[locale].rail.historyRail}</Text>
          <Text style={styles.historyCount}>{scans.length}</Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.historyList}>
          {sections.map((section) => (
            <View key={section.label} style={styles.historySection}>
              <Text style={styles.historySectionTitle}>{section.label}</Text>
              {section.items.map((scan) => {
                const selected = selectedScanId === scan.id;
                const pinned = pinnedScanIds.indexOf(scan.id) >= 0;
                return (
                  <HistoryScanCard
                    key={scan.id}
                    scan={scan}
                    selected={selected}
                    pinned={pinned}
                    onPress={() => { onSelect(scan.id); onClose?.(); }}
                    onTogglePin={onTogglePin ? () => onTogglePin(scan.id) : undefined}
                    onDelete={onDelete ? () => onDelete(scan.id) : undefined}
                  />
                );
              })}
            </View>
          ))}
        </ScrollView>
      </BlurView>
    </View>
  );
}

function HistoryScanCard({
  scan,
  selected,
  pinned,
  onPress,
  onTogglePin,
  onDelete,
  style,
}: {
  scan: ScanSummary;
  selected: boolean;
  pinned?: boolean;
  onPress: () => void;
  onTogglePin?: () => void;
  onDelete?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.historyCard, selected && styles.historyCardActive, style]}>
      <AnimatedPressable onPress={onPress} pressableStyle={styles.historySelectPressable} style={styles.historySelectArea}>
        <View style={[styles.historyAccent, { backgroundColor: riskColor(scan.danger_level) }]} />
        <View style={styles.historyBody}>
          <Text numberOfLines={1} style={styles.historyTitle}>{scan.title}</Text>
          <Text numberOfLines={1} style={styles.historyMeta}>{scan.location_label}</Text>
          <View style={styles.historyFooter}>
            <Text style={styles.historyDate}>{fmtShortDate(scan.sampled_at)}</Text>
            <Text style={[styles.historyScore, { color: riskColor(scan.danger_level) }]}>{scan.risk_score}/100</Text>
          </View>
        </View>
      </AnimatedPressable>
      {onTogglePin ? (
        <Pressable
          onPress={onTogglePin}
          accessibilityRole="button"
          accessibilityLabel={pinned ? `Unpin ${scan.title}. Confirmation required.` : `Pin ${scan.title}`}
          accessibilityHint={pinned ? "Opens a confirmation dialog before removing this scan from pinned reports." : "Adds this scan to pinned reports."}
          style={({ pressed }: { pressed: boolean }) => [
            styles.historyPinButton,
            pinned && styles.historyPinButtonPinned,
            pressed && styles.historyPinButtonPressed,
            pinned && pressed && styles.historyPinButtonPinnedPressed,
          ]}
        >
          <AppIcon name="pin" size={iconSizes.control} color={pinned ? palette.danger : palette.textMuted} />
        </Pressable>
      ) : null}
      {onDelete ? (
        <Pressable
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel="Delete scan"
          style={({ pressed }) => [styles.historyDeleteButton, pressed && styles.historyDeleteButtonPressed]}
        >
          <AppIcon name="trash" size={iconSizes.control} color={palette.danger} />
        </Pressable>
      ) : null}
    </View>
  );
}

function UnpinConfirmationDialog({
  visible,
  scan,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  scan: ScanSummary | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<View>(null);
  const { width } = useWindowDimensions();
  const stackActions = width < 360;
  const scanTitle = scan?.title ?? "";

  useEffect(() => {
    if (!visible || !scan) return;

    const timer = setTimeout(() => {
      const node = findNodeHandle(dialogRef.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
      AccessibilityInfo.announceForAccessibility(`Confirm unpin for ${scan.title}`);
    }, 120);

    return () => clearTimeout(timer);
  }, [scan, visible]);

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View
        style={styles.unpinModalBackdrop}
        accessibilityViewIsModal
        importantForAccessibility="yes"
      >
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel unpin"
        />
        <View
          ref={dialogRef}
          accessible
          accessibilityRole="alert"
          accessibilityLabel={scan ? `Unpin confirmation for ${scan.title}` : "Unpin confirmation"}
          style={styles.unpinDialog}
        >
          <View style={styles.unpinDialogIcon}>
            <AppIcon name="pin" size={iconSizes.hero} color={palette.danger} />
          </View>
          <Text style={styles.unpinDialogEyebrow}>Confirm unpin</Text>
          <Text style={styles.unpinDialogTitle} numberOfLines={3}>
            {scanTitle}
          </Text>
          <Text style={styles.unpinDialogBody}>
            This scan will leave your pinned reports. It stays in your history and atlas.
          </Text>
          <View style={[styles.unpinDialogActions, stackActions && styles.unpinDialogActionsStack]}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel="Cancel unpin and keep scan pinned"
              style={({ pressed }) => [
                styles.unpinCancelButton,
                stackActions && styles.unpinStackedAction,
                pressed && styles.unpinActionPressed,
              ]}
            >
              <Text style={styles.unpinCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityLabel={scan ? `Confirm unpin ${scan.title}` : "Confirm unpin"}
              style={({ pressed }) => [
                styles.unpinConfirmButton,
                stackActions && styles.unpinStackedAction,
                pressed && styles.unpinActionPressed,
              ]}
            >
              <AppIcon name="pin" size={iconSizes.control} color="#ffffff" />
              <Text style={styles.unpinConfirmText}>Unpin</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AnimatedPressable({
  children,
  onPress,
  style,
  pressableStyle,
  accessibilityRole,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  pressableStyle?: StyleProp<ViewStyle>;
  accessibilityRole?: "button";
  accessibilityLabel?: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = (value: number) => {
    Animated.timing(scale, {
      toValue: value,
      duration: 120,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  return (
    <Pressable
      onPress={onPress}
      style={pressableStyle}
      onPressIn={() => animateTo(0.97)}
      onPressOut={() => animateTo(1)}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

const SETTINGS_COPY: Record<Locale, any> = {
  en: {
    title: "Settings",
    subtitle: "Account, language, and navigation",
    account: "Account",
    displayName: "Display name",
    email: "Email",
    language: "Language",
    navigation: "Navigation",
    recentReports: "Recent reports",
    signOut: "Sign out",
    close: "Close",
    writeMessage: "Write a message",
    hideComposer: "Hide composer",
    selectedScan: "Selected scan",
    allCommunity: "Community feed",
    selectedReady: "Linked",
    noSelected: "Not selected",
    historyToday: "Today",
    historyWeek: "This week",
    historyEarlier: "Earlier",
    allFilter: "All",
    mineFilter: "My notes",
    reviewFilter: "Needs review",
    feedRefreshing: "Refreshing community feed...",
    layersTitle: "Layers",
    locateAction: "Locate",
    layersAction: "Layers",
    filtersAction: "Time",
    layerHeat: "Heat",
    layerZones: "Zones",
    layerReports: "Reports",
    layerWeather: "Weather",
    sheetPeek: "Peek",
    sheetMedium: "Focus",
    sheetFull: "Full",
    sourceMetric: "Source",
    timeMetric: "Time",
  },
  ru: {
    title: "Настройки",
    subtitle: "Аккаунт, язык и навигация",
    account: "Аккаунт",
    displayName: "Имя",
    email: "Почта",
    language: "Язык",
    navigation: "Разделы",
    recentReports: "Последние сканы",
    signOut: "Выйти",
    close: "Закрыть",
    writeMessage: "Написать сообщение",
    hideComposer: "Скрыть форму",
    selectedScan: "Выбранный скан",
    allCommunity: "Лента сообщества",
    selectedReady: "Привязан",
    noSelected: "Не выбран",
  },
  kk: {
    title: "Баптаулар",
    subtitle: "Аккаунт, тіл және навигация",
    account: "Аккаунт",
    displayName: "Аты",
    email: "Пошта",
    language: "Тіл",
    navigation: "Бөлімдер",
    recentReports: "Соңғы скандар",
    signOut: "Шығу",
    close: "Жабу",
    writeMessage: "Хабарлама жазу",
    hideComposer: "Форманы жасыру",
    selectedScan: "Таңдалған скан",
    allCommunity: "Қауым лентасы",
    selectedReady: "Байланысты",
    noSelected: "Таңдалмаған",
  },
};

function pulseHaptic(duration = 8) {
  if (Platform.OS !== "web") {
    Vibration.vibrate(duration);
  }
}

function groupHistoryScans(scans: ScanSummary[], locale: Locale, pinnedScanIds: string[] = []): Array<{ label: string; items: ScanSummary[] }> {
  const copy = { ...SETTINGS_COPY.en, ...SETTINGS_COPY[locale] };
  const pinned = scans.filter((scan) => pinnedScanIds.indexOf(scan.id) >= 0);
  const unpinned = scans.filter((scan) => pinnedScanIds.indexOf(scan.id) === -1);
  const today: ScanSummary[] = [];
  const week: ScanSummary[] = [];
  const earlier: ScanSummary[] = [];
  const now = Date.now();

  unpinned.forEach((scan) => {
    const sampled = new Date(scan.sampled_at);
    if (Number.isNaN(sampled.getTime())) {
      earlier.push(scan);
      return;
    }
    const diff = now - sampled.getTime();
    if (sampled.toDateString() === new Date(now).toDateString()) {
      today.push(scan);
    } else if (diff <= 7 * 24 * 60 * 60 * 1000) {
      week.push(scan);
    } else {
      earlier.push(scan);
    }
  });

  return [
    { label: locale === "ru" ? "Закреплено" : locale === "kk" ? "Бекітілген" : "Pinned", items: pinned },
    { label: copy.historyToday, items: today },
    { label: copy.historyWeek, items: week },
    { label: copy.historyEarlier, items: earlier },
  ].filter((section) => section.items.length > 0);
}

function SettingsSheet({
  locale,
  activeTab,
  onTabChange,
  scans,
  selectedScanId,
  onSelect,
  onDelete,
  pinnedScanIds = [],
  onTogglePin,
  onClose,
  onSignOut,
  signedInEmail,
  collectorName,
  onLocaleChange,
}: {
  locale: Locale;
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  scans: ScanSummary[];
  selectedScanId: string | null;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
  pinnedScanIds?: string[];
  onTogglePin?: (id: string) => void;
  onClose: () => void;
  onSignOut: () => void;
  signedInEmail: string | null;
  collectorName: string;
  onLocaleChange: (locale: Locale) => void;
}) {
  const copy = { ...SETTINGS_COPY.en, ...SETTINGS_COPY[locale] };
  const tabs: Array<{ key: TabKey; label: string; icon: AppIconName }> = [
    { key: "assistant", label: messages[locale].tabs.assistant, icon: "sparkles" },
    { key: "map", label: messages[locale].tabs.map, icon: "map" },
    { key: "capture", label: messages[locale].tabs.capture, icon: "camera" },
    { key: "community", label: messages[locale].tabs.community, icon: "users" },
  ];

  return (
    <View style={styles.settingsSheet}>
      <View style={styles.settingsHeader}>
        <View style={styles.settingsHeaderCopy}>
          <Text style={styles.sectionKick}>{copy.title}</Text>
          <Text style={styles.settingsHeaderTitle}>{copy.subtitle}</Text>
        </View>
        <AnimatedPressable onPress={onClose} style={styles.settingsCloseButton} accessibilityRole="button" accessibilityLabel={copy.close}>
          <AppIcon name="x-mark" size={20} color={palette.foam} />
        </AnimatedPressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.settingsContent}>
        <GlassPanel style={styles.settingsPanel}>
          <Text style={styles.cardTitle}>{copy.account}</Text>
          <View style={styles.settingsInfoList}>
            <View style={styles.settingsInfoRow}>
              <Text style={styles.settingsInfoLabel}>{copy.displayName}</Text>
              <Text style={styles.settingsInfoValue}>{collectorName}</Text>
            </View>
            <View style={styles.settingsInfoRow}>
              <Text style={styles.settingsInfoLabel}>{copy.email}</Text>
              <Text numberOfLines={1} ellipsizeMode="middle" style={styles.settingsInfoValue}>
                {signedInEmail ?? "—"}
              </Text>
            </View>
          </View>
        </GlassPanel>

        <GlassPanel style={styles.settingsPanel}>
          <Text style={styles.cardTitle}>{copy.language}</Text>
          <View style={styles.settingsLocaleRow}>
            {(Object.keys(localeLabels) as Locale[]).map((code) => {
              const active = locale === code;
              return (
                <AnimatedPressable key={code} onPress={() => onLocaleChange(code)} style={[styles.localeChip, active && styles.localeChipActive]}>
                  <Text style={[styles.localeChipText, active && styles.localeChipTextActive]}>{localeLabels[code]}</Text>
                </AnimatedPressable>
              );
            })}
          </View>
        </GlassPanel>

        <GlassPanel style={styles.settingsPanel}>
          <Text style={styles.cardTitle}>{copy.navigation}</Text>
          <View style={styles.settingsNavList}>
            {tabs.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <AnimatedPressable
                  key={tab.key}
                  onPress={() => {
                    onTabChange(tab.key);
                    onClose();
                  }}
                  style={[styles.settingsNavButton, selected && styles.settingsNavButtonActive]}
                >
                  <AppIcon name={tab.icon} size={18} color={selected ? palette.foam : palette.textMuted} />
                  <Text style={[styles.settingsNavLabel, selected && styles.settingsNavLabelActive]}>{tab.label}</Text>
                </AnimatedPressable>
              );
            })}
          </View>
        </GlassPanel>

        <GlassPanel style={styles.settingsPanel}>
          <View style={styles.historyHeader}>
            <Text style={styles.cardTitle}>{copy.recentReports}</Text>
            <Text style={styles.historyCount}>{scans.length}</Text>
          </View>
          <View style={styles.settingsHistoryList}>
            {scans.slice(0, 6).map((scan) => {
              const selected = selectedScanId === scan.id;
              const pinned = pinnedScanIds.indexOf(scan.id) >= 0;
              return (
                <HistoryScanCard
                  key={scan.id}
                  scan={scan}
                  selected={selected}
                  pinned={pinned}
                  onPress={() => {
                    onSelect(scan.id);
                    onClose();
                  }}
                  onTogglePin={onTogglePin ? () => onTogglePin(scan.id) : undefined}
                  onDelete={onDelete ? () => onDelete(scan.id) : undefined}
                  style={styles.settingsHistoryCard}
                />
              );
            })}
          </View>
        </GlassPanel>

        <ActionButton icon="arrow-left-on-rectangle" label={copy.signOut} onPress={onSignOut} stretch style={styles.settingsSignOutButton} />
      </ScrollView>
    </View>
  );
}

function MapPlaceholder({
  title,
  body,
  height,
}: {
  title: string;
  body: string;
  height: number;
}) {
  const innerRing = Math.max(140, Math.min(360, height * 0.5));
  const outerRing = Math.max(220, Math.min(520, height * 0.95));
  return (
    <View style={[styles.mapPlaceholder, { height }]}>
      <LinearGradient
        colors={["rgba(45, 212, 191, 0.18)", "rgba(125, 211, 252, 0.04)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View
        pointerEvents="none"
        style={[
          styles.mapPlaceholderRing,
          { width: outerRing, height: outerRing, borderRadius: outerRing / 2, opacity: 0.35 },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.mapPlaceholderRing,
          { width: innerRing, height: innerRing, borderRadius: innerRing / 2 },
        ]}
      />
      <View style={styles.mapPlaceholderBody}>
        <View style={styles.mapPlaceholderBadge}>
          <AppIcon name="map" size={22} color={palette.foam} />
        </View>
        <Text style={styles.mapPlaceholderTitle}>{title}</Text>
        <Text style={styles.mapPlaceholderText}>{body}</Text>
      </View>
    </View>
  );
}

function AuthScreen({
  locale,
  mode,
  name,
  email,
  password,
  submitting,
  onModeChange,
  onNameChange,
  onEmailChange,
  onPasswordChange,
  onSubmit,
}: {
  locale: Locale;
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
  submitting: boolean;
  onModeChange: (mode: AuthMode) => void;
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const copy = AUTH_COPY[locale];

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        <TopographicBackdrop />
        <View style={styles.authShell}>
          <LinearGradient colors={["rgba(78, 159, 61, 0.08)", "rgba(0, 119, 182, 0.08)"]} style={styles.authHero}>
            <Logo size={80} style={{ alignSelf: "center", marginBottom: 12 }} />
            <Text style={[styles.heroTitle, { textAlign: "center" }]}>
              <Text style={{ color: "#4E9F3D" }}>Eco</Text>
              <Text style={{ color: "#0077B6" }}>Trace</Text>
            </Text>
            <Text style={[styles.heroBody, { textAlign: "center", marginTop: 4 }]}>{copy.body}</Text>
          </LinearGradient>

          <GlassPanel style={styles.authCard}>
            <View style={styles.authModeRow}>
              <Pressable onPress={() => onModeChange("signin")} style={[styles.authModeChip, mode === "signin" && styles.authModeChipActive]}>
                <Text style={[styles.authModeChipText, mode === "signin" && styles.authModeChipTextActive]}>{copy.signIn}</Text>
              </Pressable>
              <Pressable onPress={() => onModeChange("signup")} style={[styles.authModeChip, mode === "signup" && styles.authModeChipActive]}>
                <Text style={[styles.authModeChipText, mode === "signup" && styles.authModeChipTextActive]}>{copy.signUp}</Text>
              </Pressable>
            </View>

            {mode === "signup" ? (
              <Field label={copy.name} value={name} onChangeText={onNameChange} placeholder={copy.name} />
            ) : null}
            <Field label={copy.email} value={email} onChangeText={onEmailChange} placeholder="name@example.com" autoCorrect={false} autoCapitalize="none" />
            <Field label={copy.password} value={password} onChangeText={onPasswordChange} placeholder="••••••••" secureTextEntry autoCorrect={false} autoCapitalize="none" />
            {mode === "signup" ? <Text style={styles.authHint}>{copy.passwordHint}</Text> : null}

            <Pressable disabled={submitting} onPress={onSubmit} style={[styles.primaryCta, submitting && styles.primaryCtaDisabled]}>
              <LinearGradient colors={gradients.accent} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryCtaFill}>
                {submitting ? <ActivityIndicator color={palette.onRisk} /> : <AppIcon name="arrow-left-on-rectangle" size={20} color={palette.onRisk} />}
                <Text style={styles.primaryCtaText}>{mode === "signin" ? copy.signIn : copy.signUp}</Text>
              </LinearGradient>
            </Pressable>

            <Pressable onPress={() => onModeChange(mode === "signin" ? "signup" : "signin")} style={styles.authToggle}>
              <Text style={styles.authToggleText}>{mode === "signin" ? copy.toggleToSignUp : copy.toggleToSignIn}</Text>
            </Pressable>
          </GlassPanel>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function AssistantWorkspace({
  scan,
  mapConfig,
  locale,
  onShare,
  onShareRegion,
  onExportCsv,
  onExportPdf,
  onDelete,
  refreshing,
  onRefresh,
}: {
  scan: ScanDetail | null;
  mapConfig: MapConfigOut | null;
  locale: Locale;
  onShare: (scan: ScanDetail) => void;
  onShareRegion: () => void;
  onExportCsv: (scan: ScanDetail) => void;
  onExportPdf: (scan: ScanDetail) => void;
  onDelete: (scanId: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  if (!scan) {
    return (
      <GlassPanel style={styles.emptyPanel}>
        <Text style={styles.emptyTitle}>{messages[locale].assistant.noScanTitle}</Text>
        <Text style={styles.emptyText}>{messages[locale].assistant.noScanBody}</Text>
      </GlassPanel>
    );
  }

  const overlayUri = scan.overlay_url ?? scan.image_url ?? undefined;
  const region = buildRegion([{ latitude: scan.latitude, longitude: scan.longitude }]);
  const riskTone = riskColor(scan.danger_level);
  const riskStatus = riskLabel(scan.danger_level);
  const resultCopy =
    locale === "ru"
      ? {
          title: "Итог скана",
          subtitle: "Короткий вывод по фото, частицам и точке отбора.",
          summary: "Краткий вывод",
          evidence: "Фото и частицы",
          actions: "Что делать дальше",
          technical: "Технические факторы",
        }
      : locale === "kk"
        ? {
            title: "Скан қорытындысы",
            subtitle: "Фото, бөлшектер және сынама нүктесі бойынша қысқа нәтиже.",
            summary: "Қысқа қорытынды",
            evidence: "Фото және бөлшектер",
            actions: "Келесі әрекет",
            technical: "Техникалық факторлар",
          }
        : {
            title: "Scan result",
            subtitle: "A short readout from the photo, particles, and sampling point.",
            summary: "Summary",
            evidence: "Photo and particles",
            actions: "Next steps",
            technical: "Technical factors",
          };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.workspaceContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.foam} colors={[palette.foam]} />}
    >
      <LinearGradient
        colors={heroGradientFor(scan.danger_level)}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroShell}
      >
        <View style={styles.heroHeader}>
          <View style={styles.heroHeaderText}>
            <Text style={styles.sectionKick}>{resultCopy.title}</Text>
            <Text style={styles.heroTitle}>{scan.title}</Text>
            <Text style={styles.heroSubCopy}>{resultCopy.subtitle}</Text>
            <View style={styles.heroLocationRow}>
              <AppIcon name="location" size={15} color={palette.current} />
              <Text style={styles.heroSubLocation}>{scan.location_label}</Text>
            </View>
          </View>
          <View style={[styles.heroStatusBadge, { backgroundColor: riskTone }]}>
            <Text style={styles.heroStatusBadgeText}>{riskStatus}</Text>
          </View>
        </View>

        <View style={styles.heroRiskRow}>
          <View style={[styles.heroRiskCard, { borderColor: `${riskTone}33` }]}>
            <View style={styles.heroRiskScoreLine}>
              <Text style={[styles.heroRiskNumber, { color: riskTone }]}>{scan.risk_score}</Text>
              <Text style={styles.heroRiskUnit}>/100</Text>
            </View>
            <Text style={[styles.heroRiskLabel, { color: riskTone }]}>{riskStatus}</Text>
            <Text style={styles.heroRiskCaption}>Mitair risk</Text>
          </View>
          <View style={styles.heroFaceColumn}>
            <RiskFaceIcon level={scan.danger_level} color={riskTone} />
            <Text style={styles.heroFaceText}>{messages[locale].metrics.source}</Text>
            <Text numberOfLines={2} style={styles.heroSourceValue}>{scan.source_type}</Text>
          </View>
        </View>

        <View style={styles.metricStrip}>
          <Metric label={messages[locale].metrics.confidence} value={`${Math.round(scan.confidence_pct)}%`} />
          <Metric label={messages[locale].metrics.particles} value={String(scan.particle_count)} />
          <Metric label={messages[locale].assistant.waterSource} value={scan.water_source_type} compact />
          <Metric label={messages[locale].metrics.maps} value={mapConfig?.provider ?? "osm"} />
        </View>
      </LinearGradient>

      <ChatBubble variant="assistant" title={resultCopy.summary}>
        <Text style={styles.messageText}>{scan.explanation}</Text>
        <Text style={styles.messageMeta}>{scan.source_summary}</Text>
      </ChatBubble>

      <ChatBubble variant="user" title={messages[locale].assistant.volunteerInput}>
        <Text style={styles.messageText}>{messages[locale].assistant.sampleAt} {scan.location_label}. {messages[locale].assistant.waterSource}: {scan.water_source_type}. {messages[locale].assistant.method}: {scan.location_method}. {messages[locale].assistant.time}: {fmtDate(scan.sampled_at)}.</Text>
        {scan.note ? <Text style={styles.messageMeta}>{messages[locale].assistant.fieldNote}: {scan.note}</Text> : null}
      </ChatBubble>

      <View style={styles.dualGrid}>
        <GlassPanel style={styles.mediaPanel}>
          <Text style={styles.cardTitle}>{resultCopy.evidence}</Text>
          {overlayUri ? (
            <Image source={{ uri: overlayUri }} style={styles.overlayPreview} />
          ) : (
            <View style={[styles.overlayPreview, styles.overlayFallback]}>
              <Text style={styles.overlayFallbackText}>{messages[locale].assistant.noImageAttached}</Text>
            </View>
          )}
        </GlassPanel>

        <GlassPanel style={styles.mapCard}>
          <Text style={styles.cardTitle}>{messages[locale].assistant.samplingPoint}</Text>
          {HAS_NATIVE_GOOGLE_MAPS ? (
            <MapView
              style={styles.inlineMap}
              provider={PROVIDER_GOOGLE}
              initialRegion={region}
              scrollEnabled={false}
              zoomEnabled={false}
              pitchEnabled={false}
              rotateEnabled={false}
            >
              <Circle
                center={{ latitude: scan.latitude, longitude: scan.longitude }}
                radius={180}
                fillColor={`${riskColor(scan.danger_level)}33`}
                strokeColor={`${riskColor(scan.danger_level)}66`}
              />
              <Marker coordinate={{ latitude: scan.latitude, longitude: scan.longitude }} pinColor={riskColor(scan.danger_level)} />
            </MapView>
          ) : (
            <MapPlaceholder
              title={messages[locale].map.unavailableTitle}
              body={`${scan.location_label} · ${scan.latitude.toFixed(4)}, ${scan.longitude.toFixed(4)}`}
              height={280}
            />
          )}
        </GlassPanel>
      </View>

      <GlassPanel>
        <Text style={styles.cardTitle}>{resultCopy.technical}</Text>
        {scan.score_breakdown.map((item) => (
          <View key={item.label} style={styles.breakdownRow}>
            <View style={styles.breakdownHeader}>
              <Text style={styles.breakdownLabel}>{item.label}</Text>
              <Text style={styles.breakdownValue}>{item.value}</Text>
            </View>
            <View style={styles.breakdownBarTrack}>
              <LinearGradient colors={gradients.accent} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.breakdownBarFill, { width: `${Math.min(100, item.value * 2.4)}%` }]} />
            </View>
            <Text style={styles.breakdownReason}>{item.reason}</Text>
          </View>
        ))}
      </GlassPanel>

      <GlassPanel>
        <Text style={styles.cardTitle}>{resultCopy.actions}</Text>
        {scan.recommendations.map((recommendation) => (
          <View key={recommendation} style={styles.recommendationRow}>
            <AppIcon name="check-circle" size={18} color={palette.reef} />
            <Text style={styles.recommendationText}>{recommendation}</Text>
          </View>
        ))}
      </GlassPanel>

      <GlassPanel>
        <Text style={styles.cardTitle}>{messages[locale].assistant.communityNotes}</Text>
        {scan.comments.length ? (
          scan.comments.map((comment) => <CommentRow key={comment.id} comment={comment} />)
        ) : (
          <Text style={styles.emptyText}>{messages[locale].assistant.noCommentsYet}</Text>
        )}
      </GlassPanel>

      <View style={styles.actionRow}>
        <ActionButton icon="share" label={messages[locale].share.summary} onPress={() => onShare(scan)} />
        <ActionButton icon="megaphone" label={messages[locale].share.region} onPress={onShareRegion} />
        <ActionButton icon="document-text" label={messages[locale].assistant.openCsv} onPress={() => onExportCsv(scan)} />
        <ActionButton icon="arrow-down-tray" label={messages[locale].assistant.openPdf} onPress={() => onExportPdf(scan)} />
        <ActionButton icon="trash" label="Delete" onPress={() => onDelete(scan.id)} style={styles.deleteActionButton} textStyle={styles.deleteActionButtonText} iconColor={palette.danger} />
      </View>
    </ScrollView>
  );
}

function LayerChip({ label, icon }: { label: string; icon: AppIconName }) {
  return (
    <View style={styles.layerChip}>
      <AppIcon name={icon} size={14} color={palette.mist} />
      <Text style={styles.layerChipText}>{label}</Text>
    </View>
  );
}

function projectMapPoint(
  point: { latitude: number; longitude: number },
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number },
): { left: `${number}%`; top: `${number}%` } {
  const lngRange = Math.max(0.0001, bounds.maxLng - bounds.minLng);
  const latRange = Math.max(0.0001, bounds.maxLat - bounds.minLat);
  const left = 10 + ((point.longitude - bounds.minLng) / lngRange) * 80;
  const top = 86 - ((point.latitude - bounds.minLat) / latRange) * 72;
  return {
    left: `${Math.max(8, Math.min(88, left))}%`,
    top: `${Math.max(14, Math.min(86, top))}%`,
  };
}

function IntelligenceMapFallback({
  points,
  scans,
  selectedScanId,
  onSelectScan,
  locale,
}: {
  points: HeatPointOut[];
  scans: ScanSummary[];
  selectedScanId: string | null;
  onSelectScan: (id: string) => void;
  locale: Locale;
}) {
  const plotted = scans.length
    ? scans.map((scan) => ({
      id: scan.id,
      latitude: scan.latitude,
      longitude: scan.longitude,
      danger_level: scan.danger_level,
      risk_score: scan.risk_score,
      title: scan.title,
      weight: Math.max(0.3, scan.risk_score / 100),
    }))
    : points.map((point) => ({
      id: point.scan_id,
      latitude: point.latitude,
      longitude: point.longitude,
      danger_level: point.danger_level,
      risk_score: Math.round(point.weight * 100),
      title: point.title,
      weight: point.weight,
    }));
  const coordinates = plotted.length ? plotted : [{ latitude: 44.8488, longitude: 65.4823 }];
  const lats = coordinates.map((point) => point.latitude);
  const lngs = coordinates.map((point) => point.longitude);
  const bounds = {
    minLat: Math.min(...lats) - 0.02,
    maxLat: Math.max(...lats) + 0.02,
    minLng: Math.min(...lngs) - 0.02,
    maxLng: Math.max(...lngs) + 0.02,
  };
  const latest = plotted[0];
  const selectedPoint = plotted.find((point) => point.id === selectedScanId) ?? latest;
  const riskStatus = selectedPoint?.danger_level === "high" ? "High" : selectedPoint?.danger_level === "medium" ? "Moderate" : "Good";

  return (
    <View style={styles.intelMap}>
      <View style={styles.mapParkNorth} />
      <View style={styles.mapParkSouth} />
      <View style={styles.intelRiver} />
      <View style={[styles.mapRoadMajor, { top: "28%", left: "-10%", transform: [{ rotate: "18deg" }] }]} />
      <View style={[styles.mapRoadMajor, { top: "62%", right: "-12%", transform: [{ rotate: "-8deg" }] }]} />
      <View style={[styles.mapRoad, { top: "18%", left: "-8%", transform: [{ rotate: "-22deg" }] }]} />
      <View style={[styles.mapRoad, { top: "42%", left: "-8%", transform: [{ rotate: "8deg" }] }]} />
      <View style={[styles.mapRoad, { top: "76%", left: "-12%", transform: [{ rotate: "20deg" }] }]} />
      <View style={[styles.mapRoadVertical, { left: "30%", top: "-12%", transform: [{ rotate: "8deg" }] }]} />
      <View style={[styles.mapRoadVertical, { left: "58%", top: "-12%", transform: [{ rotate: "-7deg" }] }]} />
      <Text style={styles.mapCityLabel}>Astana</Text>
      {plotted.map((point, index) => {
        const position = projectMapPoint(point, bounds);
        const color = riskColor(point.danger_level);
        const selected = selectedScanId === point.id;
        return (
          <Pressable
            key={point.id}
            onPress={() => onSelectScan(point.id)}
            style={[styles.hotspotPressable, position]}
            accessibilityRole="button"
            accessibilityLabel={point.title}
          >
            <View style={[styles.hotspotDot, selected && styles.hotspotDotSelected, { backgroundColor: color, borderColor: color }]} />
            <Text style={[styles.hotspotLabel, index % 2 === 0 && styles.hotspotLabelRight]}>{point.risk_score}</Text>
          </Pressable>
        );
      })}
      <View style={styles.mapAttribution}>
        <AppIcon name="map" size={15} color="#2d3748" />
        <Text style={styles.mapAttributionText}>Maps</Text>
      </View>
      <View style={styles.mapToolStack}>
        <View style={styles.mapToolButton}><AppIcon name="search" size={iconSizes.toolbar} color={palette.foam} /></View>
        <View style={styles.mapToolButton}><AppIcon name="adjustments" size={iconSizes.toolbar} color={palette.foam} /></View>
      </View>
      {selectedPoint ? (
        <View style={styles.mapStationCard}>
          <View style={styles.mapStationLocation}>
            <AppIcon name="location" size={15} color={palette.current} />
            <Text numberOfLines={1} style={styles.mapStationLocationText}>{selectedPoint.title}</Text>
          </View>
          <View style={[styles.mapStationRisk, { backgroundColor: riskColor(selectedPoint.danger_level) }]}>
            <View style={styles.mapScoreTile}>
              <Text style={styles.mapScoreNumber}>{selectedPoint.risk_score}</Text>
              <Text style={styles.mapScoreUnit}>Eco</Text>
            </View>
            <Text style={styles.mapRiskStatus}>{riskStatus}</Text>
            <AppIcon name={selectedPoint.danger_level === "low" ? "face-smile" : "face-frown"} size={iconSizes.display} color="rgba(17,24,39,0.50)" />
          </View>
          <View style={styles.mapStationSource}>
            <AppIcon name="users" size={20} color={palette.current} />
            <Text style={styles.mapStationSourceText}>{locale === "ru" ? "Событие от сообщества" : locale === "kk" ? "Қауымдастық оқиғасы" : "Community event"}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function CollapsibleSection({
  title,
  hint,
  icon,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  hint: string;
  icon: AppIconName;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <GlassPanel style={styles.collapsiblePanel}>
      <Pressable onPress={onToggle} style={styles.collapsibleHeader} accessibilityRole="button">
        <View style={styles.collapsibleTitleRow}>
          <View style={styles.collapsibleIcon}>
            <AppIcon name={icon} size={18} color={palette.mist} />
          </View>
          <View style={styles.collapsibleCopy}>
            <Text style={styles.collapsibleTitle}>{title}</Text>
            <Text numberOfLines={2} style={styles.collapsibleHint}>{hint}</Text>
          </View>
        </View>
                <AppIcon name={expanded ? "chevron-up" : "chevron-down"} size={iconSizes.nav} color={palette.textMuted} />
      </Pressable>
      {expanded ? <View style={styles.collapsibleBody}>{children}</View> : null}
    </GlassPanel>
  );
}

function AtlasScreen({
  points,
  timeline,
  selectedBucket,
  onSelectBucket,
  scans,
  selectedScanId,
  selectedScanDetail,
  onSelectScan,
  mapConfig,
  locale,
  onShareRegion,
  commentAuthor,
  commentBody,
  commentVerdict,
  onAuthorChange,
  onBodyChange,
  onVerdictChange,
  onSubmitComment,
  refreshing,
  onRefresh,
}: {
  points: HeatPointOut[];
  timeline: TimelineBucketOut[];
  selectedBucket: string;
  onSelectBucket: (bucket: string) => void;
  scans: ScanSummary[];
  selectedScanId: string | null;
  selectedScanDetail: ScanDetail | null;
  onSelectScan: (id: string) => void;
  mapConfig: MapConfigOut | null;
  locale: Locale;
  onShareRegion: () => void;
  commentAuthor: string;
  commentBody: string;
  commentVerdict: CommentVerdict;
  onAuthorChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onVerdictChange: (value: CommentVerdict) => void;
  onSubmitComment: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [layersVisible, setLayersVisible] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);
  const [sheetState, setSheetState] = useState<"peek" | "focus" | "full">("peek");
  const [layerState, setLayerState] = useState({
    heat: true,
    zones: true,
    reports: true,
    weather: false,
  });
  const mapRef = useRef<MapView | null>(null);
  const sheetHeight = useRef(new Animated.Value(132)).current;
  const sheetGestureStartHeight = useRef(132);
  const { width, height } = useWindowDimensions();
  const copy = { ...SETTINGS_COPY.en, ...SETTINGS_COPY[locale] };
  const isSmallPhone = width < 380;
  const detailsPageWidth = Math.max(236, Math.min(width - 52, 420));
  const sheetSnapPoints = {
    peek: isSmallPhone ? 120 : 132,
    focus: Math.min(isSmallPhone ? 236 : 264, Math.max(212, height * 0.26)),
    full: Math.min(isSmallPhone ? 352 : 404, Math.max(304, height * 0.44)),
  } satisfies Record<"peek" | "focus" | "full", number>;
  const targetSheetHeight = sheetState === "peek" ? sheetSnapPoints.peek : sheetState === "focus" ? sheetSnapPoints.focus : sheetSnapPoints.full;
  const reportButtonBottom = Math.min(targetSheetHeight + 24, Math.max(148, height * 0.52));

  useEffect(() => {
    if (selectedScanId) {
      setSheetState("peek");
    }
  }, [selectedScanId]);

  const filteredPoints = selectedBucket === "all" ? points : points.filter((point) => point.sampled_at.startsWith(selectedBucket));
  const region = buildRegion(filteredPoints.map((point) => ({ latitude: point.latitude, longitude: point.longitude })));
  const selectedScan = scans.find((scan) => scan.id === selectedScanId) ?? null;
  const selectedDetail = selectedScanDetail?.id === selectedScanId ? selectedScanDetail : null;
  const weatherEntries = selectedDetail
    ? Object.entries(selectedDetail.weather_context).filter(([, value]) => value !== null && value !== undefined).slice(0, 3)
    : [];
  const latestComments = selectedDetail?.comments.slice(-2).reverse() ?? [];
  const verdictOptions: Array<{ key: CommentVerdict; label: string; color: string }> = [
    { key: "note", label: messages[locale].community.verdictNote, color: palette.textMuted },
    { key: "confirm", label: messages[locale].community.verdictConfirm, color: palette.safe },
    { key: "reject", label: messages[locale].community.verdictReject, color: palette.danger },
  ];
  const searchItems = scans.length
    ? scans.map((scan) => ({
      id: scan.id,
      title: scan.title,
      location: scan.location_label,
      score: scan.risk_score,
      dangerLevel: scan.danger_level,
    }))
    : points.map((point) => ({
      id: point.scan_id,
      title: point.title,
      location: `${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}`,
      score: Math.round(point.weight * 100),
      dangerLevel: point.danger_level,
    }));
  const selectSearchItem = (id: string) => {
    onSelectScan(id);
    setSearchVisible(false);
  };
  const setSheetStateAnimated = (next: "peek" | "focus" | "full") => {
    setSheetState(next);
  };
  const expandSheet = () => {
    setSheetStateAnimated(sheetState === "peek" ? "focus" : "full");
  };
  const collapseSheet = () => {
    setSheetStateAnimated(sheetState === "full" ? "focus" : "peek");
  };
  const cycleSheetState = () => {
    setSheetStateAnimated(sheetState === "peek" ? "focus" : sheetState === "focus" ? "full" : "focus");
  };
  useEffect(() => {
    Animated.spring(sheetHeight, {
      toValue: targetSheetHeight,
      damping: 22,
      stiffness: 230,
      mass: 0.92,
      useNativeDriver: false,
    }).start();
  }, [sheetHeight, targetSheetHeight]);
  const sheetPanResponder = PanResponder.create({
    onMoveShouldSetPanResponder: (_: GestureResponderEvent, gesture: PanResponderGestureState) =>
      Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.15,
    onPanResponderGrant: () => {
      sheetHeight.stopAnimation((value: number) => {
        sheetGestureStartHeight.current = value;
      });
    },
    onPanResponderMove: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
      const nextHeight = Math.max(
        sheetSnapPoints.peek,
        Math.min(sheetSnapPoints.full, sheetGestureStartHeight.current - gesture.dy),
      );
      sheetHeight.setValue(nextHeight);
    },
    onPanResponderRelease: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
      const projectedHeight = Math.max(
        sheetSnapPoints.peek,
        Math.min(sheetSnapPoints.full, sheetGestureStartHeight.current - gesture.dy - gesture.vy * 64),
      );
      const snapEntries: Array<["peek" | "focus" | "full", number]> = [
        ["peek", sheetSnapPoints.peek],
        ["focus", sheetSnapPoints.focus],
        ["full", sheetSnapPoints.full],
      ];
      const nearest = snapEntries.reduce((best, current) =>
        Math.abs(current[1] - projectedHeight) < Math.abs(best[1] - projectedHeight) ? current : best,
      );
      setSheetStateAnimated(nearest[0]);
    },
    onPanResponderTerminate: () => {
      setSheetStateAnimated(sheetState);
    },
  });
  const focusRegion = () => {
    pulseHaptic();
    const target = selectedScan
      ? { latitude: selectedScan.latitude, longitude: selectedScan.longitude }
      : filteredPoints[0]
        ? { latitude: filteredPoints[0].latitude, longitude: filteredPoints[0].longitude }
        : null;
    if (target && HAS_NATIVE_GOOGLE_MAPS) {
      mapRef.current?.animateToRegion(
        {
          ...target,
          latitudeDelta: 0.08,
          longitudeDelta: 0.08,
        },
        220,
      );
    }
  };

  return (
    <View style={styles.atlasWrap}>
      <View style={styles.mapHero}>
        {HAS_NATIVE_GOOGLE_MAPS ? (
          <MapView
            ref={mapRef}
            style={styles.mapView}
            provider={PROVIDER_GOOGLE}
            initialRegion={region}
          >
            {layerState.heat && filteredPoints.length > 1 ? (
              <Heatmap
                points={filteredPoints.map((point) => ({
                  latitude: point.latitude,
                  longitude: point.longitude,
                  weight: point.weight,
                }))}
                radius={42}
                opacity={0.8}
                gradient={{
                  colors: ["rgba(34,197,94,0.4)", "rgba(245,158,11,0.8)", "rgba(249,115,96,1)"],
                  startPoints: [0.2, 0.62, 1],
                  colorMapSize: 256,
                }}
              />
            ) : null}
            {layerState.zones ? filteredPoints.map((point) => (
              <Circle
                key={point.scan_id}
                center={{ latitude: point.latitude, longitude: point.longitude }}
                radius={150 + point.weight * 240}
                fillColor={`${riskColor(point.danger_level)}22`}
                strokeColor={`${riskColor(point.danger_level)}66`}
              />
            )) : null}
            {layerState.weather && selectedScan ? (
              <Circle
                center={{ latitude: selectedScan.latitude, longitude: selectedScan.longitude }}
                radius={720}
                fillColor="rgba(56, 189, 248, 0.10)"
                strokeColor="rgba(56, 189, 248, 0.32)"
              />
            ) : null}
            {layerState.reports ? scans.map((scan) => (
              <Marker
                key={scan.id}
                coordinate={{ latitude: scan.latitude, longitude: scan.longitude }}
                pinColor={(() => {
                  const verdictPoint = points.find((point) => point.scan_id === scan.id);
                  return verdictPoint ? verdictColor(verdictPoint.verdict_status) : riskColor(scan.danger_level);
                })()}
                onPress={() => onSelectScan(scan.id)}
              >
                <Callout>
                  <View style={styles.callout}>
                    <Text style={styles.calloutTitle}>{scan.title}</Text>
                    <Text style={styles.calloutText}>{scan.location_label}</Text>
                    <Text style={styles.calloutText}>Risk {scan.risk_score}/100</Text>
                    {(() => {
                      const verdictPoint = points.find((point) => point.scan_id === scan.id);
                      if (!verdictPoint) {
                        return <Text style={styles.calloutText}>{messages[locale].atlas.awaitingCallout}</Text>;
                      }
                      return (
                        <Text style={[styles.calloutStatus, { color: verdictColor(verdictPoint.verdict_status) }]}>
                          {verdictLabel(verdictPoint.verdict_status, locale)} · {verdictPoint.confirm_count}/{verdictPoint.reject_count}
                        </Text>
                      );
                    })()}
                  </View>
                </Callout>
              </Marker>
            )) : null}
          </MapView>
        ) : (
          <IntelligenceMapFallback
            points={filteredPoints}
            scans={scans}
            selectedScanId={selectedScanId}
            onSelectScan={onSelectScan}
            locale={locale}
          />
        )}
        <View pointerEvents="box-none" style={styles.atlasOverlay}>
          <Pressable
            onPress={() => setSearchVisible(true)}
            style={styles.mapSearchBar}
            accessibilityRole="button"
            accessibilityLabel="Search place or event"
          >
            <AppIcon name="search" size={18} color={palette.textMuted} />
            <Text style={styles.mapSearchText}>{locale === "ru" ? "Поиск места или события" : locale === "kk" ? "Орын немесе оқиға іздеу" : "Search place or event"}</Text>
          </Pressable>
          <View style={styles.mapMiniActionRow}>
            <AnimatedPressable onPress={focusRegion} style={styles.mapMiniAction}>
              <AppIcon name="location" size={17} color={palette.foam} />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setLayersVisible((current) => !current);
              }}
              style={[styles.mapMiniAction, layersVisible && styles.mapMiniActionActive]}
            >
              <AppIcon name="map" size={17} color={palette.foam} />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setFiltersVisible((current) => !current);
              }}
              style={[styles.mapMiniAction, filtersVisible && styles.mapMiniActionActive]}
            >
              <AppIcon name="adjustments" size={17} color={palette.foam} />
            </AnimatedPressable>
            <View style={styles.atlasCountPill}>
              <Text style={styles.atlasCountValue}>{filteredPoints.length || scans.length}</Text>
            </View>
          </View>
        </View>

        {layersVisible ? (
          <View style={[styles.atlasFilterTray, styles.atlasLayerTray]}>
            <View style={styles.layerTrayHeader}>
              <Text style={styles.layerTrayTitle}>{copy.layersTitle}</Text>
            </View>
            <View style={styles.timelineRow}>
              {[
                ["heat", copy.layerHeat],
                ["zones", copy.layerZones],
                ["reports", copy.layerReports],
                ["weather", copy.layerWeather],
              ].map(([key, label]) => {
                const typedKey = key as keyof typeof layerState;
                const active = layerState[typedKey];
                return (
                  <AnimatedPressable
                    key={typedKey}
                    onPress={() => setLayerState((current) => ({ ...current, [typedKey]: !current[typedKey] }))}
                    style={[styles.timelineChip, active && styles.timelineChipActive]}
                  >
                    <Text style={[styles.timelineChipText, active && styles.timelineChipTextActive]}>{label}</Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {filtersVisible ? (
          <View style={styles.atlasFilterTray}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.timelineRow}>
              <TimelineChip label={locale === "ru" ? "За всё время" : locale === "kk" ? "Барлық уақыт" : "All time"} selected={selectedBucket === "all"} onPress={() => onSelectBucket("all")} />
              {timeline.map((item) => (
                <TimelineChip key={item.bucket} label={`${item.label} · ${item.points}`} selected={selectedBucket === item.bucket} onPress={() => onSelectBucket(item.bucket)} />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <Animated.View style={[styles.mapBottomSheetFrame, { height: sheetHeight }]}> 
        <BlurView intensity={75} tint="light" style={styles.mapBottomSheet}>
          <Pressable
            {...sheetPanResponder.panHandlers}
            onPress={cycleSheetState}
            style={styles.sheetHeaderTouch}
            accessibilityRole="button"
            accessibilityLabel={sheetState === "peek" ? "Expand event details" : "Collapse event details"}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <View style={styles.sheetHeaderCopy}>
                <Text style={styles.sectionKick}>{selectedScan ? INTEL_COPY[locale].eventDetails : INTEL_COPY[locale].latestHotspot}</Text>
                <Text style={styles.sheetTitle} numberOfLines={1}>{selectedScan ? selectedScan.title : INTEL_COPY[locale].noHotspot}</Text>
                <View style={styles.sheetCompactMetaRow}>
                  <View style={styles.sheetCompactMetaChip}>
                    <Text style={[styles.sheetCompactMetaValue, selectedScan && { color: riskColor(selectedScan.danger_level) }]}>
                      {selectedScan ? `${selectedScan.risk_score}/100` : "--"}
                    </Text>
                  </View>
                  <View style={styles.sheetCompactMetaChip}>
                    <AppIcon name="clock" size={12} color={palette.textMuted} />
                    <Text numberOfLines={1} style={styles.sheetCompactMetaText}>{fmtShortDate(selectedScan?.sampled_at)}</Text>
                  </View>
                  {!isSmallPhone ? (
                    <View style={styles.sheetCompactMetaChip}>
                      <AppIcon name="leaf" size={12} color={palette.textMuted} />
                      <Text numberOfLines={1} style={styles.sheetCompactMetaText}>{selectedScan?.source_type ?? "--"}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={styles.sheetDragHint}>
                <AppIcon name={sheetState === "full" ? "chevron-down" : "chevron-up"} size={16} color={palette.textMuted} />
                <Text style={styles.sheetDragHintText}>
                  {locale === "ru" ? "Свайп" : locale === "kk" ? "Жылжыту" : "Swipe"}
                </Text>
              </View>
            </View>
          </Pressable>

          {sheetState !== "peek" && (
            <ScrollView
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.mapBottomSheetContent}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.foam} colors={[palette.foam]} />}
            >
              <View style={styles.sheetMetricRow}>
                <Metric
                  label={INTEL_COPY[locale].riskScore}
                  value={selectedScan ? `${selectedScan.risk_score}/100` : "--"}
                  compact
                  style={styles.sheetMetricCard}
                  labelStyle={styles.sheetMetricLabel}
                  valueStyle={[styles.sheetMetricValue, selectedScan && { color: riskColor(selectedScan.danger_level) }]}
                />
                <Metric
                  label={INTEL_COPY[locale].particles}
                  value={selectedScan ? `${selectedScan.particle_count}` : "--"}
                  compact
                  style={styles.sheetMetricCard}
                  labelStyle={styles.sheetMetricLabel}
                  valueStyle={styles.sheetMetricValue}
                />
                <Metric
                  label={INTEL_COPY[locale].trend}
                  value={fmtShortDate(selectedScan?.sampled_at)}
                  compact
                  style={styles.sheetMetricCard}
                  labelStyle={styles.sheetMetricLabel}
                  valueStyle={styles.sheetMetricValue}
                />
              </View>
              <Text style={styles.sheetBody}>
                {selectedScan
                  ? `${INTEL_COPY[locale].sourceHypothesis}: ${selectedScan.source_type}. ${INTEL_COPY[locale].nearbySources}: ${selectedScan.location_label}.`
                  : messages[locale].atlas.tapHint}
              </Text>
              <View style={styles.feedStatRow}>
                <View style={styles.feedStatChip}>
                  <AppIcon name="leaf" size={14} color={palette.foam} />
                  <Text numberOfLines={1} style={styles.feedStatText}>{selectedScan?.source_type ?? "--"}</Text>
                </View>
                <View style={styles.feedStatChip}>
                  <AppIcon name="clock" size={14} color={palette.foam} />
                  <Text numberOfLines={1} style={styles.feedStatText}>{fmtShortDate(selectedScan?.sampled_at)}</Text>
                </View>
              </View>
              {selectedDetail && sheetState === "full" ? (
                <ScrollView
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  decelerationRate="fast"
                  snapToInterval={detailsPageWidth + 12}
                  snapToAlignment="start"
                  contentContainerStyle={styles.atlasDetailsPager}
                >
                  <View style={[styles.atlasDetailsPage, { width: detailsPageWidth }]}>
                    {weatherEntries.length ? (
                      <View style={styles.eventInfoBlock}>
                        <Text style={styles.eventInfoTitle}>{INTEL_COPY[locale].weather}</Text>
                        <View style={styles.eventPillRow}>
                          {weatherEntries.map(([key, value]) => (
                            <View key={key} style={styles.eventPill}>
                              <Text numberOfLines={1} style={styles.eventPillText}>{key.replaceAll("_", " ")}: {String(value)}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}
                    {selectedDetail.note ? (
                      <View style={styles.eventInfoBlock}>
                        <Text style={styles.eventInfoTitle}>{INTEL_COPY[locale].note}</Text>
                        <Text style={styles.sheetBody}>{selectedDetail.note}</Text>
                      </View>
                    ) : null}
                    <View style={styles.eventInfoBlock}>
                      <Text style={styles.eventInfoTitle}>{INTEL_COPY[locale].sourceHypothesis}</Text>
                      <Text style={styles.sheetBody}>{selectedDetail.source_summary || selectedDetail.explanation}</Text>
                    </View>
                  </View>
                  <View style={[styles.atlasDetailsPage, { width: detailsPageWidth }]}>
                    {latestComments.length ? (
                      <View style={styles.eventInfoBlock}>
                        <Text style={styles.eventInfoTitle}>{INTEL_COPY[locale].addComment}</Text>
                        {latestComments.map((comment) => <CommentRow key={comment.id} comment={comment} />)}
                      </View>
                    ) : null}
                    <View style={styles.eventCommentBox}>
                      <Field
                        label={messages[locale].community.author}
                        value={commentAuthor}
                        onChangeText={onAuthorChange}
                        placeholder={messages[locale].community.authorPlaceholder}
                        style={styles.sheetFieldWrap}
                        inputStyle={styles.sheetInput}
                      />
                      <Field
                        label={INTEL_COPY[locale].addComment}
                        value={commentBody}
                        onChangeText={onBodyChange}
                        placeholder={INTEL_COPY[locale].commentPlaceholder}
                        multiline
                        style={styles.sheetFieldWrap}
                        inputStyle={styles.sheetInput}
                      />
                      <View style={styles.verdictPickerRow}>
                        {verdictOptions.map((option) => {
                          const active = commentVerdict === option.key;
                          return (
                            <Pressable
                              key={option.key}
                              onPress={() => onVerdictChange(option.key)}
                              style={[
                                styles.verdictPickerChip,
                                {
                                  borderColor: active ? `${option.color}88` : "rgba(15, 23, 42, 0.08)",
                                  backgroundColor: active ? `${option.color}22` : "rgba(255, 255, 255, 0.35)",
                                },
                              ]}
                            >
                              <Text style={[styles.verdictPickerText, active && { color: option.color }]}>{option.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <ActionButton
                        icon="chat"
                        label={INTEL_COPY[locale].addComment}
                        onPress={onSubmitComment}
                        stretch
                        style={styles.sheetActionButton}
                        textStyle={styles.sheetActionButtonText}
                        iconColor="#ffffff"
                      />
                    </View>
                  </View>
                </ScrollView>
              ) : null}
            </ScrollView>
          )}
        </BlurView>
      </Animated.View>

      <Modal visible={searchVisible} animationType="fade" transparent onRequestClose={() => setSearchVisible(false)}>
        <View style={styles.atlasModalBackdrop}>
          <Pressable style={StyleSheet.absoluteFillObject} onPress={() => setSearchVisible(false)} />
          <View style={styles.atlasSearchPanel}>
            <View style={styles.atlasSearchHeader}>
              <Text style={styles.sheetTitle}>{locale === "ru" ? "Точки на карте" : locale === "kk" ? "Картадағы нүктелер" : "Map points"}</Text>
              <Pressable onPress={() => setSearchVisible(false)} style={styles.atlasSearchClose} accessibilityRole="button" accessibilityLabel="Close map search">
                <AppIcon name="x-mark" size={iconSizes.toolbar} color={palette.foam} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={styles.atlasSearchList}>
              {searchItems.length ? (
                searchItems.map((item) => (
                  <Pressable key={item.id} onPress={() => selectSearchItem(item.id)} style={styles.atlasSearchItem}>
                    <View style={[styles.atlasSearchRisk, { backgroundColor: riskColor(item.dangerLevel) }]}>
                      <Text style={styles.atlasSearchRiskText}>{item.score}</Text>
                    </View>
                    <View style={styles.atlasSearchItemBody}>
                      <Text numberOfLines={1} style={styles.atlasSearchItemTitle}>{item.title}</Text>
                      <Text numberOfLines={1} style={styles.atlasSearchItemMeta}>{item.location}</Text>
                    </View>
                    <AppIcon name="chevron-forward" size={18} color={palette.textMuted} />
                  </Pressable>
                ))
              ) : (
                <Text style={styles.sheetBody}>{messages[locale].atlas.tapHint}</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Pressable onPress={onShareRegion} style={[styles.reportCard, { bottom: reportButtonBottom }]}>
        <AppIcon name="flag" size={iconSizes.hero} color={palette.current} />
        <Text style={styles.reportTitle}>{locale === "ru" ? "Сообщить о проблеме" : locale === "kk" ? "Мәселе туралы хабарлау" : "Report an issue"}</Text>
        <Text style={styles.reportText}>
          {locale === "ru"
            ? "Если данные выглядят неверно, отправьте сигнал, чтобы улучшить точность карты."
            : locale === "kk"
              ? "Деректер дұрыс емес көрінсе, картаның дәлдігін жақсарту үшін белгі беріңіз."
              : "If the data looks wrong, report it to improve map accuracy."}
        </Text>
      </Pressable>
    </View>
  );
}

function CaptureScreen({
  form,
  imageUri,
  analysisResult,
  submitting,
  locale,
  onCloseAnalysis,
  onChange,
  onToggleGps,
  onPickImage,
  onUseCurrentLocation,
  onSubmit,
  refreshing,
  onRefresh,
}: {
  form: ObservationFormState;
  imageUri: string | null;
  analysisResult: ScanDetail | null;
  submitting: boolean;
  locale: Locale;
  onCloseAnalysis: () => void;
  onChange: (key: keyof ObservationFormState, value: string) => void;
  onToggleGps: (value: boolean) => void;
  onPickImage: () => void;
  onUseCurrentLocation: () => void;
  onSubmit: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [expandedSections, setExpandedSections] = useState({
    location: form.location_method === "gps",
    sample: false,
    pipeline: false,
  });
  const coordinateKeyboardType = Platform.OS === "ios" ? "numbers-and-punctuation" : "default";
  const toggleSection = (key: keyof typeof expandedSections) => {
    setExpandedSections((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.captureContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.foam} colors={[palette.foam]} />}
    >
      <LinearGradient colors={["rgba(249, 115, 96, 0.14)", "rgba(20, 184, 166, 0.08)"]} style={styles.captureHero}>
        <Text style={styles.sectionKick}>{messages[locale].capture.newObservation}</Text>
        <Text style={styles.heroTitle}>{messages[locale].capture.captureTitle}</Text>
        <Text style={styles.heroBody}>{messages[locale].capture.captureBody}</Text>
      </LinearGradient>

      <GlassPanel>
        <Text style={styles.cardTitle}>{messages[locale].capture.filterImage}</Text>
        <Pressable onPress={onPickImage} style={styles.uploadZone}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.uploadPreview} />
          ) : (
            <View style={styles.uploadPlaceholder}>
              <AppIcon name="photo-plus" size={iconSizes.display - 8} color={palette.foam} />
              <Text style={styles.uploadTitle}>{messages[locale].capture.attachFilterPhoto}</Text>
              <Text style={styles.uploadBody}>{messages[locale].capture.uploadResidueImage}</Text>
            </View>
          )}
        </Pressable>
      </GlassPanel>

      {analysisResult ? (
        <CaptureAnalysisResult scan={analysisResult} locale={locale} onClose={onCloseAnalysis} />
      ) : null}

      <GlassPanel style={styles.geoQuickPanel}>
        <View style={styles.switchRow}>
          <View>
            <Text style={styles.cardTitle}>{INTEL_COPY[locale].useGps}</Text>
            <Text style={styles.emptyText}>{form.location_method === "gps" ? INTEL_COPY[locale].currentLocation : INTEL_COPY[locale].manualLocation}</Text>
          </View>
          <Switch value={form.location_method === "gps"} onValueChange={onToggleGps} thumbColor={palette.surface} trackColor={{ false: "#334155", true: palette.current }} />
        </View>
        {form.location_method === "gps" ? (
          <ActionButton icon="location" label={messages[locale].capture.useCurrentCoordinates} onPress={onUseCurrentLocation} stretch />
        ) : null}
      </GlassPanel>

      <Field label={messages[locale].capture.fieldTitle} value={form.title} onChangeText={(value) => onChange("title", value)} placeholder={messages[locale].capture.placeholderTitle} />

      <CollapsibleSection
        title={INTEL_COPY[locale].coordinatePanel}
        hint={INTEL_COPY[locale].coordinateHint}
        icon="location"
        expanded={expandedSections.location}
        onToggle={() => toggleSection("location")}
      >
        <Field label={messages[locale].capture.fieldLocationLabel} value={form.location_label} onChangeText={(value) => onChange("location_label", value)} placeholder={messages[locale].capture.placeholderLocationLabel} />
        <View style={styles.fieldRow}>
          <Field compact label={messages[locale].capture.fieldLatitude} value={form.latitude} keyboardType={coordinateKeyboardType} onChangeText={(value) => onChange("latitude", value)} placeholder={messages[locale].capture.placeholderLatitude} autoCorrect={false} autoCapitalize="none" />
          <Field compact label={messages[locale].capture.fieldLongitude} value={form.longitude} keyboardType={coordinateKeyboardType} onChangeText={(value) => onChange("longitude", value)} placeholder={messages[locale].capture.placeholderLongitude} autoCorrect={false} autoCapitalize="none" />
        </View>
      </CollapsibleSection>

      <CollapsibleSection
        title={INTEL_COPY[locale].samplePanel}
        hint={INTEL_COPY[locale].sampleHint}
        icon="beaker"
        expanded={expandedSections.sample}
        onToggle={() => toggleSection("sample")}
      >
        <Field label={messages[locale].capture.fieldCollector} value={form.collector_name} onChangeText={(value) => onChange("collector_name", value)} placeholder={messages[locale].capture.placeholderCollector} />
        <Field label={messages[locale].capture.fieldWaterSource} value={form.water_source_type} onChangeText={(value) => onChange("water_source_type", value)} placeholder={messages[locale].capture.placeholderWaterSource} />
        <Field label={messages[locale].capture.fieldSampledAt} value={form.sampled_at} onChangeText={(value) => onChange("sampled_at", value)} placeholder={messages[locale].capture.placeholderSampledAt} />
        <Field label={messages[locale].capture.fieldNote} value={form.note} onChangeText={(value) => onChange("note", value)} placeholder={messages[locale].capture.placeholderNote} multiline />
      </CollapsibleSection>

      <CollapsibleSection
        title={INTEL_COPY[locale].aiPanel}
        hint={INTEL_COPY[locale].aiHint}
        icon="cpu"
        expanded={expandedSections.pipeline}
        onToggle={() => toggleSection("pipeline")}
      >
        <View style={styles.devList}>
          <DevRow label={messages[locale].capture.visionAdapter} value={messages[locale].capture.visionAdapterValue} />
          <DevRow label={messages[locale].capture.explanationAdapter} value={messages[locale].capture.explanationAdapterValue} />
          <DevRow label={messages[locale].capture.mapsProvider} value={messages[locale].capture.mapsProviderValue} />
        </View>
      </CollapsibleSection>

      <Pressable disabled={submitting} onPress={onSubmit} style={[styles.primaryCta, submitting && styles.primaryCtaDisabled]}>
        <LinearGradient colors={gradients.accent} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryCtaFill}>
          {submitting ? <ActivityIndicator color={palette.onRisk} /> : <AppIcon name="bolt" size={20} color={palette.onRisk} />}
          <Text style={styles.primaryCtaText}>{submitting ? messages[locale].capture.analyzingSample : messages[locale].capture.runScreening}</Text>
        </LinearGradient>
      </Pressable>
    </ScrollView>
  );
}

function CaptureAnalysisResult({ scan, locale, onClose }: { scan: ScanDetail; locale: Locale; onClose: () => void }) {
  const overlayUri = scan.overlay_url ?? scan.image_url ?? undefined;
  const copy =
    locale === "ru"
      ? {
          title: "Результат анализа",
          particles: "Частицы",
          risk: "Риск",
          confidence: "Уверенность",
          detections: "Найденные частицы",
          noDetections: "Частицы не найдены на изображении.",
        }
      : locale === "kk"
        ? {
            title: "Талдау нәтижесі",
            particles: "Бөлшектер",
            risk: "Қауіп",
            confidence: "Сенімділік",
            detections: "Табылған бөлшектер",
            noDetections: "Суреттен бөлшектер табылмады.",
          }
        : {
            title: "Analysis result",
            particles: "Particles",
            risk: "Risk",
            confidence: "Confidence",
            detections: "Detected particles",
            noDetections: "No particles were found in the image.",
          };

  return (
    <GlassPanel style={styles.captureResultPanel}>
      <View style={styles.captureResultHeader}>
        <View>
          <Text style={styles.sectionKick}>{copy.title}</Text>
          <Text numberOfLines={1} style={styles.cardTitle}>{scan.title}</Text>
        </View>
        <View style={[styles.heroStatusBadge, { backgroundColor: riskColor(scan.danger_level) }]}>
          <Text style={styles.heroStatusBadgeText}>{scan.risk_score}/100</Text>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close analysis result"
          style={({ pressed }) => [styles.captureResultClose, pressed && styles.historyDeleteButtonPressed]}
        >
          <AppIcon name="x-mark" size={20} color={palette.textMuted} />
        </Pressable>
      </View>
      {overlayUri ? (
        <Image source={{ uri: overlayUri }} style={styles.captureResultImage} />
      ) : null}
      <View style={styles.sheetMetricRow}>
        <Metric label={copy.particles} value={String(scan.particle_count)} compact style={styles.sheetMetricCard} labelStyle={styles.sheetMetricLabel} valueStyle={styles.sheetMetricValue} />
        <Metric label={copy.risk} value={`${scan.risk_score}/100`} compact style={styles.sheetMetricCard} labelStyle={styles.sheetMetricLabel} valueStyle={[styles.sheetMetricValue, { color: riskColor(scan.danger_level) }]} />
        <Metric label={copy.confidence} value={`${Math.round(scan.confidence_pct)}%`} compact style={styles.sheetMetricCard} labelStyle={styles.sheetMetricLabel} valueStyle={styles.sheetMetricValue} />
      </View>
      <Text style={styles.eventInfoTitle}>{copy.detections}</Text>
      {scan.detections.length ? (
        <View style={styles.detectionList}>
          {scan.detections.map((detection, index) => (
            <View key={detection.id ?? `${detection.label}-${index}`} style={styles.detectionRow}>
              <View style={styles.detectionIndex}>
                <Text style={styles.detectionIndexText}>{index + 1}</Text>
              </View>
              <View style={styles.detectionBody}>
                <Text style={styles.detectionTitle}>{detection.label}</Text>
                <Text style={styles.historyMeta}>{Math.round(detection.confidence * 100)}% · x {Math.round(detection.x)} · y {Math.round(detection.y)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.emptyText}>{copy.noDetections}</Text>
      )}
    </GlassPanel>
  );
}

type CommentVerdict = "note" | "confirm" | "reject";

function CommunityScreen({
  feed,
  locale,
  selectedScanId,
  actorName,
  commentAuthor,
  commentBody,
  commentVerdict,
  onAuthorChange,
  onBodyChange,
  onVerdictChange,
  onSubmitComment,
  refreshing,
  onRefresh,
}: {
  feed: FeedItemOut[];
  locale: Locale;
  selectedScanId: string | null;
  actorName: string;
  commentAuthor: string;
  commentBody: string;
  commentVerdict: CommentVerdict;
  onAuthorChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onVerdictChange: (value: CommentVerdict) => void;
  onSubmitComment: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [feedFilter, setFeedFilter] = useState<"all" | "mine" | "review">("all");
  const copy = { ...SETTINGS_COPY.en, ...SETTINGS_COPY[locale] };
  const toggleComposer = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setComposerOpen((current) => !current);
  };
  const verdictOptions: Array<{ key: CommentVerdict; label: string; color: string }> = [
    { key: "note", label: messages[locale].community.verdictNote, color: palette.textMuted },
    { key: "confirm", label: messages[locale].community.verdictConfirm, color: palette.safe },
    { key: "reject", label: messages[locale].community.verdictReject, color: palette.danger },
  ];
  const filteredFeed = feed.filter((item) => {
    if (feedFilter === "mine") {
      return item.latest_comment?.author_name === actorName || item.scan.collector_name === actorName;
    }
    if (feedFilter === "review") {
      return item.verdict_status === "unreviewed" || item.verdict_status === "contested";
    }
    return true;
  });
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.communityContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.foam} colors={[palette.foam]} />}
    >
      <GlassPanel style={styles.communityIntroPanel}>
        <View style={styles.communityHeaderRow}>
          <View style={styles.communityHeaderCopy}>
            <Text style={styles.cardTitle}>{copy.allCommunity}</Text>
            <Text style={styles.emptyText}>{messages[locale].community.body}</Text>
          </View>
          <AnimatedPressable onPress={toggleComposer} style={styles.communityComposeToggle}>
            <AppIcon name={composerOpen ? "chevron-up" : "pencil"} size={16} color={palette.foam} />
            <Text style={styles.communityComposeToggleText}>{composerOpen ? copy.hideComposer : copy.writeMessage}</Text>
          </AnimatedPressable>
        </View>
        {composerOpen ? (
          <View style={styles.communityComposer}>
            <View style={styles.communityComposerMeta}>
              <Field
                label={messages[locale].community.author}
                value={commentAuthor}
                onChangeText={onAuthorChange}
                placeholder={messages[locale].community.authorPlaceholder}
                compact
                style={styles.communityAuthorField}
              />
              <View style={styles.communitySelectedScanChip}>
                <Text style={styles.communitySelectedScanLabel}>{copy.selectedScan}</Text>
                <Text numberOfLines={1} style={styles.communitySelectedScanValue}>
                  {selectedScanId ? copy.selectedReady : copy.noSelected}
                </Text>
              </View>
            </View>
            <Field
              label={messages[locale].community.commentForSelected}
              value={commentBody}
              onChangeText={onBodyChange}
              placeholder={selectedScanId ? messages[locale].community.commentPlaceholderSelected : messages[locale].community.commentPlaceholderNoScan}
              multiline
              style={styles.communityBodyField}
              inputStyle={styles.communityBodyInput}
            />
            <View style={styles.communityComposerFooter}>
              <View style={[styles.verdictPickerRow, styles.communityVerdictRow]}>
                {verdictOptions.map((option) => {
                  const active = commentVerdict === option.key;
                  return (
                    <AnimatedPressable
                      key={option.key}
                      onPress={() => onVerdictChange(option.key)}
                      style={[
                        styles.verdictPickerChip,
                        styles.communityVerdictChip,
                        { borderColor: active ? `${option.color}aa` : palette.border, backgroundColor: active ? `${option.color}22` : palette.surfaceMuted },
                      ]}
                    >
                      <Text style={[styles.verdictPickerText, active && { color: option.color }]}>{option.label}</Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
              <ActionButton icon="chat" label={messages[locale].community.addNote} onPress={onSubmitComment} style={styles.communitySubmitButton} />
            </View>
          </View>
        ) : null}
      </GlassPanel>

      <View style={styles.communityFilterRow}>
        {[
          { key: "all" as const, label: copy.allFilter },
          { key: "mine" as const, label: copy.mineFilter },
          { key: "review" as const, label: copy.reviewFilter },
        ].map((option) => (
          <AnimatedPressable
            key={option.key}
            onPress={() => setFeedFilter(option.key)}
            style={[styles.timelineChip, feedFilter === option.key && styles.timelineChipActive]}
          >
            <Text style={[styles.timelineChipText, feedFilter === option.key && styles.timelineChipTextActive]}>{option.label}</Text>
          </AnimatedPressable>
        ))}
      </View>

      {refreshing && !feed.length ? (
        <GlassPanel style={styles.feedSkeletonPanel}>
          <Text style={styles.emptyText}>{copy.feedRefreshing}</Text>
          <View style={styles.feedSkeletonRow}>
            <View style={styles.skeletonBlockTall} />
            <View style={styles.feedSkeletonBody}>
              <View style={styles.skeletonLineWide} />
              <View style={styles.skeletonLineMedium} />
              <View style={styles.skeletonStatRow}>
                <View style={styles.skeletonPill} />
                <View style={styles.skeletonPill} />
                <View style={styles.skeletonPill} />
              </View>
            </View>
          </View>
        </GlassPanel>
      ) : null}

      {!filteredFeed.length && !refreshing ? (
        <GlassPanel style={styles.emptyPanel}>
          <Text style={styles.cardTitle}>{copy.allCommunity}</Text>
          <Text style={styles.emptyText}>{messages[locale].community.noComments}</Text>
        </GlassPanel>
      ) : null}

      {filteredFeed.map((item) => (
        <GlassPanel key={item.scan.id}>
          <View style={styles.feedHeader}>
            <View style={[styles.feedAccent, { backgroundColor: riskColor(item.scan.danger_level) }]} />
            <View style={styles.feedHeaderBody}>
              <Text style={styles.feedTitle}>{item.scan.title}</Text>
              <Text style={styles.feedMeta}>{item.scan.location_label} · {fmtDate(item.scan.sampled_at)}</Text>
            </View>
            <Text style={[styles.feedScore, { color: riskColor(item.scan.danger_level) }]}>{item.scan.risk_score}</Text>
          </View>
          <Text style={styles.emptyText}>{item.comment_count} {messages[locale].community.notesCount}</Text>
          <View style={styles.verdictBadgeRow}>
            <View style={[styles.verdictBadge, { borderColor: `${verdictColor(item.verdict_status)}66` }]}> 
              <Text style={[styles.verdictBadgeText, { color: verdictColor(item.verdict_status) }]}>{verdictLabel(item.verdict_status, locale)}</Text>
            </View>
            <Text style={styles.feedVoteMeta}>{item.confirm_count} / {item.reject_count} ({messages[locale].atlas.confirmReject})</Text>
          </View>
          <View style={styles.feedStatRow}>
            <View style={styles.feedStatChip}>
              <AppIcon name="beaker" size={14} color={palette.foam} />
              <Text style={styles.feedStatText}>{item.scan.particle_count}</Text>
            </View>
            <View style={styles.feedStatChip}>
              <AppIcon name="leaf" size={14} color={palette.foam} />
              <Text numberOfLines={1} style={styles.feedStatText}>{item.scan.source_type}</Text>
            </View>
            <View style={styles.feedStatChip}>
              <AppIcon name="clock" size={14} color={palette.foam} />
              <Text style={styles.feedStatText}>{fmtShortDate(item.scan.sampled_at)}</Text>
            </View>
          </View>
          {item.latest_comment ? <CommentRow comment={item.latest_comment} /> : <Text style={styles.emptyText}>{messages[locale].community.noComments}</Text>}
        </GlassPanel>
      ))}
    </ScrollView>
  );
}

function GlassPanel({ children, style }: { children: ReactNode; style?: object }) {
  // IQAir-style card: solid white surface with soft drop shadow.
  // BlurView is kept available for legacy callers but the default is now an
  // opaque rounded card per the light theme.
  return (
    <View style={[styles.glassPanel, style]}>{children}</View>
  );
}

function heroGradientFor(level: "low" | "medium" | "high"): readonly [string, string] {
  if (level === "high") return gradients.heroHigh;
  if (level === "medium") return gradients.heroMedium;
  return gradients.heroLow;
}

function heroTintFor(level: "low" | "medium" | "high"): string {
  if (level === "high") return palette.chipRose;
  if (level === "medium") return palette.chipAmber;
  return palette.chipMint;
}

function RiskFaceIcon({ level, color }: { level: "low" | "medium" | "high"; color: string }) {
  const mouth =
    level === "high"
      ? "M25 50C30 43 44 43 49 50"
      : level === "medium"
        ? "M26 47H48"
        : "M25 45C30 52 44 52 49 45";

  return (
    <Svg width={82} height={82} viewBox="0 0 82 82" fill="none">
      <SvgCircle cx={41} cy={41} r={34} fill={heroTintFor(level)} />
      <SvgCircle cx={41} cy={41} r={28} stroke={color} strokeWidth={3} />
      {level !== "low" ? (
        <>
          <Path d="M27 29L34 32" stroke={color} strokeWidth={3} strokeLinecap="round" />
          <Path d="M55 29L48 32" stroke={color} strokeWidth={3} strokeLinecap="round" />
        </>
      ) : null}
      <SvgCircle cx={31} cy={37} r={3.5} fill={color} />
      <SvgCircle cx={51} cy={37} r={3.5} fill={color} />
      <Path d={mouth} stroke={color} strokeWidth={3.5} strokeLinecap="round" />
    </Svg>
  );
}

function ChatBubble({ children, title, variant }: { children: ReactNode; title: string; variant: "user" | "assistant" }) {
  return (
    <View style={[styles.chatRow, variant === "user" ? styles.chatRowUser : styles.chatRowAssistant]}>
      <View style={[styles.chatBubble, variant === "user" ? styles.chatBubbleUser : styles.chatBubbleAssistant]}>
        <Text style={styles.chatTitle}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

function Metric({
  label,
  value,
  compact,
  style,
  labelStyle,
  valueStyle,
}: {
  label: string;
  value: string;
  compact?: boolean;
  style?: object;
  labelStyle?: object;
  valueStyle?: object;
}) {
  return (
    <View style={[styles.metricCard, compact && styles.metricCardWide, style]}>
      <Text style={[styles.metricLabel, labelStyle]}>{label}</Text>
      <Text numberOfLines={compact ? 2 : 1} style={[styles.metricValue, compact && styles.metricValueCompact, valueStyle]}>{value}</Text>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  compact,
  keyboardType,
  secureTextEntry,
  autoCorrect = true,
  autoCapitalize,
  style,
  inputStyle,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
  compact?: boolean;
  keyboardType?: "default" | "decimal-pad" | "numbers-and-punctuation";
  secureTextEntry?: boolean;
  autoCorrect?: boolean;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  style?: object;
  inputStyle?: object;
}) {
  return (
    <View style={[styles.fieldWrap, compact && styles.fieldCompact, style]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="rgba(141, 162, 184, 0.62)"
        style={[styles.input, multiline && styles.inputMultiline, inputStyle]}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCorrect={autoCorrect}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secureTextEntry}
      />
    </View>
  );
}

function DevRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.devRow}>
      <Text style={styles.devRowLabel}>{label}</Text>
      <Text style={styles.devRowValue}>{value}</Text>
    </View>
  );
}

function TimelineChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.timelineChip, selected && styles.timelineChipActive]}>
      <Text style={[styles.timelineChipText, selected && styles.timelineChipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  stretch,
  style,
  textStyle,
  iconColor,
}: {
  icon: AppIconName;
  label: string;
  onPress: () => void;
  stretch?: boolean;
  style?: object;
  textStyle?: object;
  iconColor?: string;
}) {
  return (
    <AnimatedPressable onPress={onPress} style={[styles.actionButton, stretch && styles.actionButtonStretch, style]}>
      <AppIcon name={icon} size={18} color={iconColor || palette.foam} />
      <Text style={[styles.actionButtonText, textStyle]}>{label}</Text>
    </AnimatedPressable>
  );
}

function CommentRow({ comment }: { comment: CommentItem }) {
  return (
    <View style={styles.commentRow}>
      <View style={styles.commentAvatar}>
        <Text style={styles.commentAvatarText}>{comment.author_name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={styles.commentBody}>
        <View style={styles.commentHeader}>
          <Text style={styles.commentAuthor}>{comment.author_name}</Text>
          <Text style={styles.commentDate}>{fmtDate(comment.created_at)}</Text>
        </View>
        <Text style={styles.commentText}>{comment.body}</Text>
      </View>
    </View>
  );
}

function AppShell() {
  const [displayFontsLoaded] = useDisplayFonts({
    SpaceGrotesk_500Medium,
    SpaceGrotesk_700Bold,
  });
  const [bodyFontsLoaded] = useBodyFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_700Bold,
  });
  const [activeTab, setActiveTab] = useState<TabKey>("map");
  const [locale, setLocale] = useState<Locale>("en");
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [selectedScan, setSelectedScan] = useState<ScanDetail | null>(null);
  const [dashboard, setDashboard] = useState<DashboardOut | null>(null);
  const [heatmap, setHeatmap] = useState<HeatPointOut[]>([]);
  const [timeline, setTimeline] = useState<TimelineBucketOut[]>([]);
  const [feed, setFeed] = useState<FeedItemOut[]>([]);
  const [mapConfig, setMapConfig] = useState<MapConfigOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [flushing, setFlushing] = useState(false);
  const [timelineBucket, setTimelineBucket] = useState("all");
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [form, setForm] = useState<ObservationFormState>(makeEmptyForm());
  const [submitting, setSubmitting] = useState(false);
  const [commentAuthor, setCommentAuthor] = useState("Field reviewer");
  const [commentBody, setCommentBody] = useState("");
  const [commentVerdict, setCommentVerdict] = useState<CommentVerdict>("note");
  const [captureResult, setCaptureResult] = useState<ScanDetail | null>(null);
  const [hiddenScanIds, setHiddenScanIds] = useState<string[]>([]);
  const [pinnedScans, setPinnedScans] = useState<PinnedScanRecord[]>([]);
  const [pendingUnpinScan, setPendingUnpinScan] = useState<ScanSummary | null>(null);
  const { width } = useWindowDimensions();
  const isWide = width >= 980;
  const isCompactPhone = width < 430;
  const showTagline = width >= 360;
  const signedInUser = session?.user ?? null;
  const signedInUserId = signedInUser?.id ?? null;
  const authEnabled = SUPABASE_IS_CONFIGURED;
  const workspaceReady = !authEnabled || Boolean(signedInUser);
  const collectorName = displayNameForUser(signedInUser);
  const connectionMessage = buildConnectionMessage(locale, API_BASE_URL);
  const drawerProgress = useRef(new Animated.Value(0)).current;
  const drawerGestureStartProgress = useRef(0);
  const drawerWidth = Math.min(312, Math.max(264, width * 0.82));
  const refreshInFlightRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const pinnedScanIds = pinnedScans.map((item: PinnedScanRecord) => item.scanId);
  const orderedScans = (() => {
    const pinned = scans
      .filter((scan: ScanSummary) => pinnedScanIds.indexOf(scan.id) >= 0)
      .sort(
        (left: ScanSummary, right: ScanSummary) =>
          pinnedScanIds.indexOf(left.id) - pinnedScanIds.indexOf(right.id),
      );
    const unpinned = scans.filter((scan: ScanSummary) => pinnedScanIds.indexOf(scan.id) === -1);
    return [...pinned, ...unpinned];
  })();

  useEffect(() => {
    if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  const animateDrawerTo = useCallback((nextOpen: boolean, velocity = 0) => {
    if (nextOpen) {
      setDrawerMounted(true);
    }

    Animated.spring(drawerProgress, {
      toValue: nextOpen ? 1 : 0,
      velocity,
      damping: 24,
      stiffness: 240,
      mass: 0.9,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !nextOpen) {
        setDrawerMounted(false);
      }
    });
  }, [drawerProgress]);

  useEffect(() => {
    if (drawerOpen && !isWide) {
      animateDrawerTo(true);
      return;
    }

    if (drawerMounted) {
      animateDrawerTo(false);
    }
  }, [animateDrawerTo, drawerMounted, drawerOpen, isWide]);

  const shellPanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_: GestureResponderEvent, gesture: PanResponderGestureState) =>
        !isWide
        && !drawerOpen
        && gesture.x0 <= 24
        && gesture.dx > 14
        && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
      onPanResponderGrant: () => {
        drawerGestureStartProgress.current = 0;
        setDrawerMounted(true);
        drawerProgress.stopAnimation();
      },
      onPanResponderMove: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
        const nextProgress = Math.max(0, Math.min(1, gesture.dx / drawerWidth));
        drawerProgress.setValue(nextProgress);
      },
      onPanResponderRelease: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
        const projectedProgress = Math.max(0, Math.min(1, gesture.dx / drawerWidth + gesture.vx * 0.18));
        const shouldOpen = projectedProgress > 0.42 || gesture.dx > drawerWidth * 0.24 || gesture.vx > 0.55;
        if (!shouldOpen) {
          animateDrawerTo(false, gesture.vx);
        }
        setDrawerOpen(shouldOpen);
      },
      onPanResponderTerminate: () => {
        animateDrawerTo(false);
        setDrawerOpen(false);
      },
    }),
  ).current;

  const drawerPanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_: GestureResponderEvent, gesture: PanResponderGestureState) =>
        !isWide
        && drawerMounted
        && Math.abs(gesture.dx) > 12
        && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
      onPanResponderGrant: () => {
        drawerProgress.stopAnimation((value: number) => {
          drawerGestureStartProgress.current = typeof value === "number" ? value : 1;
        });
      },
      onPanResponderMove: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
        const nextProgress = Math.max(0, Math.min(1, drawerGestureStartProgress.current + gesture.dx / drawerWidth));
        drawerProgress.setValue(nextProgress);
      },
      onPanResponderRelease: (_: GestureResponderEvent, gesture: PanResponderGestureState) => {
        const projectedProgress = Math.max(0, Math.min(1, drawerGestureStartProgress.current + gesture.dx / drawerWidth + gesture.vx * 0.18));
        const shouldRemainOpen = projectedProgress > 0.58 && !(gesture.dx < -drawerWidth * 0.24) && !(gesture.vx < -0.55);
        if (!shouldRemainOpen) {
          animateDrawerTo(false, gesture.vx);
        }
        setDrawerOpen(shouldRemainOpen);
      },
      onPanResponderTerminate: () => {
        const shouldRemainOpen = drawerGestureStartProgress.current >= 0.5;
        if (!shouldRemainOpen) {
          animateDrawerTo(false);
        }
        setDrawerOpen(shouldRemainOpen);
      },
    }),
  ).current;

  const selectedScanId = selectedScan?.id ?? scans[0]?.id ?? null;

  const loadScanDetail = async (scanId: string) => {
    const data = await fetchScanDetail(API_BASE_URL, scanId, locale);
    setSelectedScan(data);
  };

  useEffect(() => {
    if (!selectedScan?.id) return;
    let cancelled = false;
    const run = async () => {
      try {
        const localized = await fetchScanDetail(API_BASE_URL, selectedScan.id, locale);
        if (cancelled) return;
        setSelectedScan(localized);
        setCaptureResult((current) => current?.id === localized.id ? localized : current);
      } catch {
        // Keep the last known scan detail if the live backend cannot refresh
        // the localized explanation.
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [locale, selectedScan?.id]);

  const loadAll = async (focusScanId?: string) => {
    const data = await fetchWorkspaceData(API_BASE_URL);
    const hiddenIds = await loadHiddenScanIds(signedInUserId);
    const nextPinned = await prunePinnedScans(data.scans.map((scan) => scan.id), signedInUserId);
    const hidden = new Set(hiddenIds);
    const visibleScans = data.scans.filter((scan) => !hidden.has(scan.id));
    const visibleHeatmap = data.heatmap.filter((point) => !hidden.has(point.scan_id));
    const visibleFeed = data.feed.filter((item) => !hidden.has(item.scan.id));
    const visibleDashboard = {
      ...data.dashboard,
      total_scans: visibleScans.length,
      high_risk_scans: visibleScans.filter((scan) => scan.danger_level === "high").length,
      newest_scans: data.dashboard.newest_scans.filter((scan) => !hidden.has(scan.id)),
    };
    setHiddenScanIds(hiddenIds);
    setPinnedScans(nextPinned.filter((item) => !hidden.has(item.scanId)));
    setScans(visibleScans);
    setDashboard(visibleDashboard);
    setHeatmap(visibleHeatmap);
    setTimeline(data.timeline);
    setFeed(visibleFeed);
    setMapConfig(data.mapConfig);
    setOnline(true);

    const targetId = focusScanId && !hidden.has(focusScanId) ? focusScanId : selectedScanId && !hidden.has(selectedScanId) ? selectedScanId : visibleScans[0]?.id;
    let nextSelectedScan: ScanDetail | null = null;
    if (targetId) {
      nextSelectedScan = await fetchScanDetail(API_BASE_URL, targetId, locale);
      setSelectedScan(nextSelectedScan);
    } else {
      setSelectedScan(null);
    }

    // Persist last-known-good workspace so the next cold start can paint
    // instantly even when the backend is unreachable.
    void saveWorkspaceSnapshot(
      {
        scans: visibleScans,
        dashboard: visibleDashboard,
        heatmap: visibleHeatmap,
        timeline: data.timeline,
        feed: visibleFeed,
        mapConfig: data.mapConfig,
        selectedScan: nextSelectedScan,
      },
      signedInUserId,
    );
  };

  const refreshAll = async (focusScanId?: string) => {
    const now = Date.now();
    if (!workspaceReady || loading || flushing || refreshInFlightRef.current) {
      return;
    }
    if (now - lastRefreshAtRef.current < 900) {
      return;
    }

    refreshInFlightRef.current = true;
    lastRefreshAtRef.current = now;
    try {
      setRefreshing(true);
      await loadAll(focusScanId);
    } catch (error) {
      setOnline(false);
      Alert.alert(
        messages[locale].alerts.connectionError,
        error instanceof Error ? error.message : connectionMessage,
      );
    } finally {
      refreshInFlightRef.current = false;
      setRefreshing(false);
    }
  };

  const buildPendingFormData = (scan: PendingScan): FormData => {
    const payload = new FormData();
    payload.append("title", scan.title);
    payload.append("collector_name", scan.collector_name);
    payload.append("note", scan.note);
    payload.append("water_source_type", scan.water_source_type);
    payload.append("location_method", scan.location_method);
    payload.append("location_label", scan.location_label);
    payload.append("latitude", scan.latitude);
    payload.append("longitude", scan.longitude);
    payload.append("sampled_at", scan.sampled_at);
    payload.append("locale", scan.locale ?? locale);
    if (scan.imageUri) {
      payload.append("image", {
        uri: scan.imageUri,
        type: "image/jpeg",
        name: "queued-sample.jpg",
      } as never);
    }
    return payload;
  };

  const flushPendingScans = async () => {
    if (flushing) return;
    setFlushing(true);
    let uploadedAny = false;
    let hitNetworkError = false;
    try {
      const queue = await loadPendingScans(signedInUserId);
      if (queue.length === 0) {
        setPendingCount(0);
        return;
      }
      for (const scan of queue) {
        try {
          await createScan(API_BASE_URL, buildPendingFormData(scan));
          await removePendingScan(scan.id, signedInUserId);
          uploadedAny = true;
        } catch {
          await bumpPendingScanAttempt(scan.id, signedInUserId);
          // Network errors or server outage: bail so we don't hammer the API.
          hitNetworkError = true;
          break;
        }
      }
      const remaining = await loadPendingScans(signedInUserId);
      setPendingCount(remaining.length);
      if (uploadedAny && remaining.length === 0) {
        Alert.alert(
          messages[locale].alerts.queueFlushed,
          messages[locale].alerts.queueFlushedBody,
        );
      }
      if (uploadedAny) {
        try {
          await loadAll();
        } catch {
          // refresh failure is non-fatal; banner state handles it elsewhere.
        }
      }
      if (hitNetworkError) {
        setOnline(false);
      }
    } finally {
      setFlushing(false);
    }
  };

  useEffect(() => {
    const syncAutoRefresh = (state: string) => {
      if (state === "active") {
        void supabase.auth.startAutoRefresh();
      } else {
        void supabase.auth.stopAutoRefresh();
      }
    };

    const appStateSubscription = AppState.addEventListener("change", syncAutoRefresh);
    syncAutoRefresh(AppState.currentState);

    let mounted = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setAuthReady(true);
    });

    const run = async () => {
      try {
        const initialSession = await getInitialSession();
        if (mounted) {
          setSession(initialSession);
        }
      } catch {
        if (mounted) {
          setSession(null);
        }
      } finally {
        if (mounted) {
          setAuthReady(true);
        }
      }
    };

    void run();

    return () => {
      mounted = false;
      subscription.unsubscribe();
      appStateSubscription.remove();
      void supabase.auth.stopAutoRefresh();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;

    if (authEnabled && !signedInUser) {
      setScans([]);
      setSelectedScan(null);
      setDashboard(null);
      setHeatmap([]);
      setTimeline([]);
      setFeed([]);
      setMapConfig(null);
      setImageUri(null);
      setCaptureResult(null);
      setHiddenScanIds([]);
      setPinnedScans([]);
      setForm(makeEmptyForm());
      setCommentAuthor("Field reviewer");
      setLoading(false);
      void clearWorkspaceSnapshot();
      return;
    }

    setCommentAuthor(collectorName);
    setForm((current) => ({
      ...current,
      collector_name:
        !current.collector_name.trim() || current.collector_name === "Volunteer"
          ? collectorName
          : current.collector_name,
    }));
  }, [authEnabled, authReady, signedInUser, collectorName]);

  useEffect(() => {
    if (!authReady || !workspaceReady) {
      setLoading(!authReady);
      return;
    }

    const run = async () => {
      setLoading(true);
      // Hydrate persisted locale, pending queue, and last-known-good workspace
      // BEFORE attempting the live load so the user sees something immediately
      // even on a cold start with the backend offline.
      const [storedLocale, queue, snapshot, hiddenIds, storedPinned] = await Promise.all([
        loadLocale(),
        loadPendingScans(signedInUserId),
        loadWorkspaceSnapshot(signedInUserId),
        loadHiddenScanIds(signedInUserId),
        loadPinnedScans(signedInUserId),
      ]);
      if (storedLocale) setLocale(storedLocale);
      setPendingCount(queue.length);
      setHiddenScanIds(hiddenIds);
      setPinnedScans(storedPinned.filter((item: PinnedScanRecord) => hiddenIds.indexOf(item.scanId) === -1));
      if (snapshot) {
        const hidden = new Set(hiddenIds);
        setScans(snapshot.scans.filter((scan) => !hidden.has(scan.id)));
        setDashboard(snapshot.dashboard);
        setHeatmap(snapshot.heatmap.filter((point) => !hidden.has(point.scan_id)));
        setTimeline(snapshot.timeline);
        setFeed(snapshot.feed.filter((item) => !hidden.has(item.scan.id)));
        setMapConfig(snapshot.mapConfig);
        setSelectedScan(snapshot.selectedScan && !hidden.has(snapshot.selectedScan.id) ? snapshot.selectedScan : null);
      }

      try {
        await loadAll();
        if (queue.length > 0) {
          void flushPendingScans();
        }
      } catch (error) {
        setOnline(false);
        if (!snapshot) {
          Alert.alert(
            messages[locale].alerts.connectionError,
            connectionMessage,
          );
        }
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [authReady, signedInUserId, workspaceReady]);

  // Persist locale changes (skip the first render where locale==='en' is
  // overwritten by hydration on the very next tick).
  useEffect(() => {
    void saveLocale(locale);
  }, [locale]);

  const handleAuthSubmit = async () => {
    if (!authEmail.trim() || !authPassword.trim()) {
      Alert.alert("Missing fields", "Email and password are required.");
      return;
    }

    setAuthSubmitting(true);
    try {
      if (authMode === "signin") {
        await signInWithEmail(authEmail, authPassword);
      } else {
        await signUpWithEmail(authEmail, authPassword, authName);
        Alert.alert("Account created", "If email confirmation is enabled in Supabase, confirm it and then sign in.");
      }
      setAuthPassword("");
    } catch (error) {
      Alert.alert("Authentication failed", error instanceof Error ? error.message : "Unknown error");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await clearWorkspaceSnapshot(signedInUserId);
      await signOutUser();
    } catch (error) {
      Alert.alert("Sign out failed", error instanceof Error ? error.message : "Unknown error");
    }
  };

  const handleSelectScan = async (scanId: string) => {
    try {
      await loadScanDetail(scanId);
      pulseHaptic();
      setActiveTab("assistant");
    } catch (error) {
      Alert.alert(messages[locale].alerts.unableLoadScan, error instanceof Error ? error.message : "Unknown error");
    }
  };

  const performDeleteScan = async (scanId: string) => {
    const remainingScans = scans.filter((scan) => scan.id !== scanId);
    const nextFocusId = selectedScanId === scanId ? remainingScans[0]?.id : selectedScanId ?? remainingScans[0]?.id;

    try {
      setRefreshing(true);
      await deleteScan(API_BASE_URL, scanId);
      const nextHidden = await hideScanLocally(scanId, signedInUserId);
      const nextPinned = await unpinScanLocally(scanId, signedInUserId);
      setHiddenScanIds(nextHidden);
      setPinnedScans(nextPinned);
      setScans(remainingScans);
      if (selectedScanId === scanId) {
        setSelectedScan(null);
      }
      if (captureResult?.id === scanId) {
        setCaptureResult(null);
      }
      pulseHaptic(14);
      await loadAll(nextFocusId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      if (/method not allowed|405/i.test(message)) {
        const nextHidden = await hideScanLocally(scanId, signedInUserId);
        const nextPinned = await unpinScanLocally(scanId, signedInUserId);
        setHiddenScanIds(nextHidden);
        setPinnedScans(nextPinned);
        setScans(remainingScans);
        setHeatmap((current) => current.filter((point) => point.scan_id !== scanId));
        setFeed((current) => current.filter((item) => item.scan.id !== scanId));
        if (selectedScanId === scanId) {
          setSelectedScan(null);
        }
        if (captureResult?.id === scanId) {
          setCaptureResult(null);
        }
        pulseHaptic(14);
        return;
      }
      Alert.alert("Delete failed", message);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDeleteScan = (scanId: string) => {
    Alert.alert(
      "Delete scan",
      "Remove this scan from your history and map?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void performDeleteScan(scanId),
        },
      ],
    );
  };

  const handleTogglePinScan = async (scanId: string) => {
    const target = scans.find((scan) => scan.id === scanId);
    if (!target) return;

    const isPinned = pinnedScanIds.indexOf(scanId) >= 0;
    if (isPinned) {
      setPendingUnpinScan(target);
      return;
    }

    const nextPinned = await pinScanLocally(
      {
        scanId,
        pinnedAt: new Date().toISOString(),
        originalSampledAt: target.sampled_at,
      },
      signedInUserId,
    );
    setPinnedScans(nextPinned);
  };

  const handleCancelUnpinScan = () => {
    setPendingUnpinScan(null);
  };

  const handleConfirmUnpinScan = async () => {
    if (!pendingUnpinScan) return;

    const nextPinned = await unpinScanLocally(pendingUnpinScan.id, signedInUserId);
    setPinnedScans(nextPinned);
    setPendingUnpinScan(null);
  };

  const handleSelectMapScan = async (scanId: string) => {
    try {
      await loadScanDetail(scanId);
      pulseHaptic();
    } catch (error) {
      Alert.alert(messages[locale].alerts.unableLoadScan, error instanceof Error ? error.message : "Unknown error");
    }
  };

  const handlePickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(messages[locale].alerts.permissionRequired, messages[locale].alerts.galleryPermission);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.92,
      allowsEditing: true,
    });
    if (!result.canceled) {
      setImageUri(result.assets[0].uri);
      setCaptureResult(null);
    }
  };

  const handleUseCurrentLocation = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(messages[locale].alerts.permissionRequired, messages[locale].alerts.locationPermission);
      return;
    }
    const result = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    let locationLabel = INTEL_COPY[locale].currentLocation;
    try {
      locationLabel = formatLocationLabel(
        await Location.reverseGeocodeAsync({
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
        }),
        locale,
      );
    } catch {
      locationLabel = INTEL_COPY[locale].currentLocation;
    }
    setForm((current) => ({
      ...current,
      location_method: "gps",
      latitude: result.coords.latitude.toFixed(5),
      longitude: result.coords.longitude.toFixed(5),
      location_label: locationLabel,
    }));
  };

  const queueScanOffline = async (reason: "explicit" | "network", coordinates?: { latitude: string; longitude: string }) => {
    const pending: PendingScan = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      attempts: reason === "network" ? 1 : 0,
      title: form.title,
      collector_name: form.collector_name,
      note: form.note,
      water_source_type: form.water_source_type,
      location_method: form.location_method,
      location_label: form.location_label,
      latitude: coordinates?.latitude ?? form.latitude,
      longitude: coordinates?.longitude ?? form.longitude,
      sampled_at: form.sampled_at,
      locale,
      imageUri,
    };
    const next = await enqueuePendingScan(pending, signedInUserId);
    setPendingCount(next.length);
    setImageUri(null);
    setForm(makeEmptyForm(collectorName));
    Alert.alert(
      messages[locale].alerts.savedOffline,
      messages[locale].alerts.savedOfflineBody,
    );
  };

  const handleSubmitScan = async () => {
    if (!form.title || !form.location_label || !form.sampled_at) {
      Alert.alert(messages[locale].alerts.missingFields, messages[locale].alerts.missingFieldsMessage);
      return;
    }
    const latitude = parseCoordinateInput(form.latitude, -90, 90);
    const longitude = parseCoordinateInput(form.longitude, -180, 180);
    if (latitude === null || longitude === null) {
      Alert.alert(messages[locale].alerts.invalidCoordinates, messages[locale].alerts.invalidCoordinatesMessage);
      return;
    }

    // If we already know the backend is unreachable, queue immediately and
    // skip a guaranteed-to-fail network round trip.
    if (!online) {
      await queueScanOffline("explicit", { latitude, longitude });
      return;
    }

    setSubmitting(true);
    try {
      const payload = new FormData();
      payload.append("title", form.title);
      payload.append("collector_name", form.collector_name);
      payload.append("note", form.note);
      payload.append("water_source_type", form.water_source_type);
      payload.append("location_method", form.location_method);
      payload.append("location_label", form.location_label);
      payload.append("latitude", latitude);
      payload.append("longitude", longitude);
      payload.append("sampled_at", form.sampled_at);
      payload.append("locale", locale);

      if (imageUri) {
        payload.append("image", {
          uri: imageUri,
          type: "image/jpeg",
          name: "sample.jpg",
        } as never);
      }

      const created = await createScan(API_BASE_URL, payload);
      setOnline(true);
      setCaptureResult(created);
      setSelectedScan(created);
      setScans((current) => [created, ...current.filter((scan) => scan.id !== created.id)]);
      setHeatmap((current) => [
        {
          scan_id: created.id,
          latitude: created.latitude,
          longitude: created.longitude,
          weight: created.risk_score / 100,
          danger_level: created.danger_level,
          confirm_count: 0,
          reject_count: 0,
          verdict_status: "unreviewed",
          sampled_at: created.sampled_at,
          title: created.title,
        },
        ...current.filter((point) => point.scan_id !== created.id),
      ]);
      setImageUri(null);
      setForm(makeEmptyForm(collectorName));
      void loadAll(created.id).catch(() => {
        setOnline(false);
      });
      pulseHaptic(12);
      setActiveTab("capture");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // Heuristic: treat fetch failures and aborts as offline events; queue
      // the scan locally so the user does not lose their input.
      const looksLikeNetwork =
        /network|fetch|timeout|abort|failed/i.test(message) || message === "";
      if (looksLikeNetwork) {
        setOnline(false);
        await queueScanOffline("network", { latitude, longitude });
      } else {
        Alert.alert(messages[locale].alerts.submissionFailed, message || "Unknown error");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareSummary = async (scan: ScanDetail) => {
    await Share.share({
      message: `${scan.title}\nRisk: ${scan.risk_score}/100 (${scan.danger_level})\nSource: ${scan.source_type}\n${scan.explanation}`,
    });
  };

  const handleShareRegionPulse = async () => {
    const visiblePoints = timelineBucket === "all"
      ? heatmap
      : heatmap.filter((point) => point.sampled_at.startsWith(timelineBucket));
    const hotspotCount = visiblePoints.filter((point) => point.danger_level === "high").length;
    const meanRisk = visiblePoints.length
      ? Math.round(visiblePoints.reduce((acc, point) => acc + point.weight * 100, 0) / visiblePoints.length)
      : 0;
    const confirmedSignals = visiblePoints.reduce((acc, point) => acc + point.confirm_count, 0);
    const rejectedSignals = visiblePoints.reduce((acc, point) => acc + point.reject_count, 0);

    const pulseTextEn = hotspotCount >= 3 ? "feels heavily stressed" : hotspotCount > 0 ? "shows worrying pressure" : "looks comparatively calm";
    const pulseTextRu = hotspotCount >= 3 ? "находится под сильным стрессом" : hotspotCount > 0 ? "показывает тревожное давление" : "сейчас выглядит сравнительно спокойным";
    const message = [
      messages[locale].share.pulseTitle,
      `EN: My region ${pulseTextEn}.`,
      `RU: Мой регион ${pulseTextRu}.`,
      `• Visible points: ${visiblePoints.length}`,
      `• Estimated average risk: ${meanRisk}/100`,
      `• High-risk hotspots: ${hotspotCount}`,
      `• Community signals: ${confirmedSignals} confirm / ${rejectedSignals} reject`,
      "I hope we can reduce this pollution trend together.",
      messages[locale].share.hashtags,
    ].join("\n");
    try {
      await Share.share({ message });
    } catch {
      Alert.alert(messages[locale].share.compactTitle, `${messages[locale].share.compactHint}\n\n${message}`);
    }
  };

  const shareProtectedExport = async (
    scan: ScanDetail,
    extension: "csv" | "pdf",
    mimeType: string,
  ) => {
    const file = await FileSystem.File.downloadFileAsync(
      `${API_BASE_URL}/scans/${scan.id}/export.${extension}`,
      new FileSystem.File(FileSystem.Paths.cache, `mitair-${scan.id}.${extension}`),
      { headers: await authHeaders(), idempotent: true },
    );

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, {
        mimeType,
        dialogTitle: scan.title,
      });
      return;
    }
    await Share.share({ message: file.uri, url: file.uri });
  };

  const handleOpenCsv = async (scan: ScanDetail) => {
    try {
      await shareProtectedExport(scan, "csv", "text/csv");
    } catch (error) {
      Alert.alert(messages[locale].alerts.openFailed, error instanceof Error ? error.message : messages[locale].alerts.csvOpenFailed);
    }
  };

  const handleOpenPdf = async (scan: ScanDetail) => {
    try {
      await shareProtectedExport(scan, "pdf", "application/pdf");
    } catch (error) {
      Alert.alert(messages[locale].alerts.openFailed, error instanceof Error ? error.message : messages[locale].alerts.pdfOpenFailed);
    }
  };

  const handleSubmitComment = async (stayOnCurrentTab = false) => {
    if (!selectedScanId) {
      Alert.alert(messages[locale].alerts.selectScan, messages[locale].alerts.selectScanMessage);
      return;
    }
    if (!commentBody.trim()) {
      Alert.alert(messages[locale].alerts.commentRequired, messages[locale].alerts.commentRequiredMessage);
      return;
    }

    try {
      await addScanComment(API_BASE_URL, selectedScanId, {
        author_name: commentAuthor,
        body: commentBody,
        verdict: commentVerdict,
      });
      setCommentBody("");
      setCommentVerdict("note");
      await refreshAll(selectedScanId);
      pulseHaptic(12);
      if (!stayOnCurrentTab) {
        setActiveTab("community");
      }
    } catch (error) {
      Alert.alert(messages[locale].alerts.commentFailed, error instanceof Error ? error.message : "Unknown error");
    }
  };

  if (!displayFontsLoaded || !bodyFontsLoaded) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.loadingScreen}>
          <LinearGradient colors={gradients.background} style={StyleSheet.absoluteFillObject} />
          <ActivityIndicator color={palette.foam} size="large" />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!authReady) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.loadingScreen}>
          <TopographicBackdrop />
          <ActivityIndicator color={palette.foam} size="large" />
          <Text style={styles.loadingText}>{messages[locale].loading.booting}</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (authEnabled && !session) {
    return (
      <AuthScreen
        locale={locale}
        mode={authMode}
        name={authName}
        email={authEmail}
        password={authPassword}
        submitting={authSubmitting}
        onModeChange={setAuthMode}
        onNameChange={setAuthName}
        onEmailChange={setAuthEmail}
        onPasswordChange={setAuthPassword}
        onSubmit={() => void handleAuthSubmit()}
      />
    );
  }

  if (loading) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.loadingScreen}>
          <TopographicBackdrop />
          <ActivityIndicator color={palette.foam} size="large" />
          <Text style={styles.loadingText}>{messages[locale].loading.booting}</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        <TopographicBackdrop />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.appFrame}>
          <View style={styles.shell}>
            {isWide ? (
              <NavigationRail
                scans={orderedScans}
                selectedScanId={selectedScanId}
                onSelect={(id) => void handleSelectScan(id)}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                locale={locale}
                onDelete={handleDeleteScan}
                pinnedScanIds={pinnedScanIds}
                onTogglePin={(id) => void handleTogglePinScan(id)}
              />
            ) : null}

            <View style={styles.mainColumn} {...(!isWide ? shellPanResponder.panHandlers : undefined)}>
              <View style={styles.topBar}>
                <View style={[styles.topBarMain, isCompactPhone && styles.topBarMainCompact]}>
                  <View style={styles.topBarPrimaryRow}>
                    {!isWide ? (
                      <AnimatedPressable
                        onPress={() => setDrawerOpen(true)}
                        style={styles.iconButton}
                        accessibilityRole="button"
                        accessibilityLabel={SETTINGS_COPY[locale].title}
                      >
                        <AppIcon name="bars" size={iconSizes.toolbar} color={palette.foam} />
                      </AnimatedPressable>
                    ) : null}
                    <View style={styles.brandRow}>
                      <Logo size={42} />
                      <View style={[styles.topBarText, { marginLeft: 8 }]}>
                        <Text style={{ fontSize: 20, fontFamily: "SpaceGrotesk_700Bold" }}>
                          <Text style={{ color: "#4E9F3D" }}>Eco</Text>
                          <Text style={{ color: "#0077B6" }}>Trace</Text>
                        </Text>
                      </View>
                    </View>
                  </View>
                  <View style={[styles.topBarActionCluster, isCompactPhone && styles.topBarActionClusterCompact]}>
                    {pendingCount > 0 ? (
                      <View style={styles.pendingPill} accessibilityLabel={`${pendingCount} ${messages[locale].banner.pendingScans}`}>
                        <AppIcon name="cloud-upload" size={14} color={palette.warning} />
                        <Text style={styles.pendingPillText}>{pendingCount}</Text>
                      </View>
                    ) : null}
                    <AnimatedPressable
                      onPress={() => void refreshAll()}
                      style={styles.refreshButton}
                      accessibilityRole="button"
                      accessibilityLabel={messages[locale].banner.retry}
                    >
                      {refreshing || flushing ? <ActivityIndicator color={palette.foam} /> : <AppIcon name="arrow-path" size={20} color={palette.foam} />}
                    </AnimatedPressable>
                    {authEnabled ? (
                      <AnimatedPressable
                        onPress={() => void handleSignOut()}
                        style={styles.refreshButton}
                        accessibilityRole="button"
                        accessibilityLabel="Sign out"
                      >
                        <AppIcon name="arrow-left-on-rectangle" size={20} color={palette.foam} />
                      </AnimatedPressable>
                    ) : null}
                  </View>
                </View>
                <View style={[styles.topBarSub, isCompactPhone && styles.topBarSubCompact]}>
                  {showTagline ? (
                    <Text numberOfLines={2} style={[styles.topBarTagline, isCompactPhone && styles.topBarTaglineCompact]}>
                      {messages[locale].top.tagline}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.screenWrap}>
                {activeTab === "assistant" ? (
                  <AssistantWorkspace
                    scan={selectedScan}
                    mapConfig={mapConfig}
                    locale={locale}
                    onShare={handleShareSummary}
                    onShareRegion={() => void handleShareRegionPulse()}
                    onExportCsv={handleOpenCsv}
                    onExportPdf={handleOpenPdf}
                    onDelete={handleDeleteScan}
                    refreshing={refreshing}
                    onRefresh={() => void refreshAll()}
                  />
                ) : null}
                {activeTab === "map" ? (
                  <AtlasScreen
                    points={heatmap}
                    timeline={timeline}
                    selectedBucket={timelineBucket}
                    onSelectBucket={setTimelineBucket}
                    scans={scans}
                    selectedScanId={selectedScanId}
                    selectedScanDetail={selectedScan}
                    onSelectScan={(id) => void handleSelectMapScan(id)}
                    mapConfig={mapConfig}
                    locale={locale}
                    onShareRegion={() => void handleShareRegionPulse()}
                    commentAuthor={commentAuthor}
                    commentBody={commentBody}
                    commentVerdict={commentVerdict}
                    onAuthorChange={setCommentAuthor}
                    onBodyChange={setCommentBody}
                    onVerdictChange={setCommentVerdict}
                    onSubmitComment={() => void handleSubmitComment(true)}
                    refreshing={refreshing}
                    onRefresh={() => void refreshAll(selectedScanId ?? undefined)}
                  />
                ) : null}
                {activeTab === "capture" ? (
                  <CaptureScreen
                    form={form}
                    imageUri={imageUri}
                    analysisResult={captureResult}
                    submitting={submitting}
                    locale={locale}
                    onCloseAnalysis={() => setCaptureResult(null)}
                    onChange={(key, value) => setForm((current) => ({ ...current, [key]: value }))}
                    onToggleGps={(value) => {
                      if (value) {
                        void handleUseCurrentLocation();
                      } else {
                        setForm((current) => ({ ...current, location_method: "manual" }));
                      }
                    }}
                    onPickImage={() => void handlePickImage()}
                    onUseCurrentLocation={() => void handleUseCurrentLocation()}
                    onSubmit={() => void handleSubmitScan()}
                    refreshing={refreshing}
                    onRefresh={() => void refreshAll()}
                  />
                ) : null}
                {activeTab === "community" ? (
                  <CommunityScreen
                    feed={feed}
                    locale={locale}
                    selectedScanId={selectedScanId}
                    actorName={collectorName}
                    commentAuthor={commentAuthor}
                    commentBody={commentBody}
                    commentVerdict={commentVerdict}
                    onAuthorChange={setCommentAuthor}
                    onBodyChange={setCommentBody}
                    onVerdictChange={setCommentVerdict}
                    onSubmitComment={() => void handleSubmitComment()}
                    refreshing={refreshing}
                    onRefresh={() => void refreshAll(selectedScanId ?? undefined)}
                  />
                ) : null}
              </View>

              {!isWide ? (
                <View style={styles.bottomNav}>
                  {([
                    ["assistant", "sparkles"],
                    ["map", "map"],
                    ["capture", "camera"],
                    ["community", "users"],
                  ] satisfies Array<[TabKey, AppIconName]>).map(([tab, icon]) => {
                    const selected = activeTab === tab;
                    return (
                      <AnimatedPressable key={tab} onPress={() => setActiveTab(tab)} style={styles.bottomNavButton}>
                        <AppIcon name={icon} size={iconSizes.nav} color={selected ? palette.foam : palette.textMuted} />
                        <Text style={[styles.bottomNavLabel, selected && styles.bottomNavLabelActive]}>{messages[locale].tabs[tab]}</Text>
                      </AnimatedPressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>
        </KeyboardAvoidingView>

        <UnpinConfirmationDialog
          visible={Boolean(pendingUnpinScan)}
          scan={pendingUnpinScan}
          onCancel={handleCancelUnpinScan}
          onConfirm={() => void handleConfirmUnpinScan()}
        />

        <Modal visible={drawerMounted && !isWide} animationType="none" transparent onRequestClose={() => setDrawerOpen(false)}>
          <Animated.View style={[styles.drawerBackdrop, { opacity: drawerProgress }]}> 
            <Pressable style={StyleSheet.absoluteFillObject} onPress={() => setDrawerOpen(false)} />
            <Animated.View
              {...drawerPanResponder.panHandlers}
              style={[
                styles.drawerRailWrap,
                {
                  width: drawerWidth,
                  opacity: drawerProgress,
                  transform: [
                    {
                      translateX: drawerProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-(drawerWidth + spacing.xl), 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <SettingsSheet
                locale={locale}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                scans={orderedScans}
                selectedScanId={selectedScanId}
                onSelect={(id) => void handleSelectScan(id)}
                onDelete={handleDeleteScan}
                pinnedScanIds={pinnedScanIds}
                onTogglePin={(id) => void handleTogglePinScan(id)}
                onClose={() => setDrawerOpen(false)}
                onSignOut={() => void handleSignOut()}
                signedInEmail={signedInUser?.email ?? null}
                collectorName={collectorName}
                onLocaleChange={setLocale}
              />
            </Animated.View>
          </Animated.View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

export default function App() {
  return <AppShell />;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f2f4f7",
  },
  authShell: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xl,
    gap: spacing.lg,
  },
  authHero: {
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 18,
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.24)",
  },
  authCard: {
    gap: 14,
  },
  authModeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  authModeChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceMuted,
    borderRadius: 18,
    paddingVertical: 10,
    alignItems: "center",
  },
  authModeChipActive: {
    backgroundColor: palette.current,
    borderColor: palette.current,
  },
  authModeChipText: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 13,
  },
  authModeChipTextActive: {
    color: palette.onRisk,
  },
  authHint: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    lineHeight: 18,
    marginTop: -6,
  },
  authToggle: {
    alignItems: "center",
    paddingTop: 4,
  },
  authToggleText: {
    color: palette.foam,
    fontFamily: "DMSans_500Medium",
  },
  appFrame: {
    flex: 1,
  },
  shell: {
    flex: 1,
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
  },
  rail: {
    width: 312,
    maxWidth: "100%",
  },
  railInDrawer: {
    flex: 1,
    width: "100%",
  },
  drawerRailWrap: {
    flex: 1,
    width: 346,
    maxWidth: "92%",
  },
  settingsSheet: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceRaised,
    padding: 12,
    ...cardShadow,
  },
  settingsHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 12,
  },
  settingsHeaderCopy: {
    flex: 1,
    gap: 4,
  },
  settingsHeaderTitle: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 13,
    lineHeight: 18,
  },
  settingsCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  settingsContent: {
    gap: 12,
    paddingBottom: 18,
  },
  settingsPanel: {
    gap: 12,
  },
  settingsInfoList: {
    gap: 10,
  },
  settingsInfoRow: {
    gap: 4,
  },
  settingsInfoLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  settingsInfoValue: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  settingsLocaleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  settingsNavList: {
    gap: 8,
  },
  settingsNavButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  settingsNavButtonActive: {
    borderColor: "rgba(14, 165, 233, 0.32)",
    backgroundColor: palette.chipSky,
  },
  settingsNavLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 14,
  },
  settingsNavLabelActive: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
  },
  settingsHistoryList: {
    gap: 8,
  },
  settingsHistoryCard: {
    marginBottom: 0,
  },
  settingsSignOutButton: {
    justifyContent: "center",
  },
  mapPlaceholder: {
    width: "100%",
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    ...cardShadow,
    justifyContent: "center",
  },
  mapPlaceholderRing: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(14, 165, 233, 0.22)",
  },
  mapPlaceholderBody: {
    paddingHorizontal: 24,
    alignItems: "center",
    gap: 8,
    maxWidth: 360,
  },
  mapPlaceholderBadge: {
    width: 42,
    height: 42,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(125, 211, 252, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.28)",
    marginBottom: 4,
  },
  mapPlaceholderTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    textAlign: "center",
  },
  mapPlaceholderText: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  railInner: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.glass,
    padding: 12,
    overflow: "hidden",
  },
  brandBlock: {
    gap: 6,
    marginBottom: 12,
  },
  brandEyebrow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandEyebrowText: {
    color: palette.mist,
    fontFamily: "DMSans_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontSize: 11,
  },
  brandPulse: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: palette.reef,
  },
  brandTitle: {
    color: palette.text,
    fontSize: 24,
    fontFamily: "SpaceGrotesk_700Bold",
  },
  brandText: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  navList: {
    gap: 10,
    marginBottom: spacing.md,
  },
  navButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  navButtonActive: {
    backgroundColor: palette.chipSky,
    borderWidth: 1,
    borderColor: "rgba(14, 165, 233, 0.32)",
  },
  navLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
  },
  navLabelActive: {
    color: palette.text,
  },
  historyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  sectionKick: {
    color: palette.mist,
    fontFamily: "DMSans_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1.5,
    fontSize: 11,
  },
  historyCount: {
    color: palette.foam,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
  },
  historyList: {
    gap: 10,
    paddingBottom: spacing.md,
  },
  historySection: {
    gap: 8,
  },
  historySectionTitle: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.9,
    paddingHorizontal: 2,
  },
  historyCard: {
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: "hidden",
    ...cardShadow,
  },
  historyCardActive: {
    borderColor: "rgba(14, 165, 233, 0.34)",
    backgroundColor: palette.chipSky,
  },
  historySelectPressable: {
    flex: 1,
  },
  historySelectArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "stretch",
  },
  historyAccent: {
    width: 6,
  },
  historyBody: {
    flex: 1,
    padding: 12,
    gap: 4,
  },
  historyTitle: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 15,
  },
  historyMeta: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
  },
  historyFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
  },
  historyDate: {
    color: palette.mist,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  historyScore: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 15,
  },
  historyDeleteButton: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderLeftColor: "rgba(15, 23, 42, 0.08)",
    backgroundColor: "rgba(255, 255, 255, 0.48)",
  },
  historyPinButton: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderLeftColor: "rgba(15, 23, 42, 0.08)",
    backgroundColor: "rgba(255, 255, 255, 0.52)",
  },
  historyPinButtonPinned: {
    borderLeftColor: "rgba(239, 68, 68, 0.16)",
    backgroundColor: "rgba(254, 226, 226, 0.72)",
  },
  historyPinButtonPressed: {
    backgroundColor: "rgba(14, 165, 233, 0.14)",
  },
  historyPinButtonPinnedPressed: {
    backgroundColor: "rgba(248, 113, 113, 0.18)",
  },
  historyDeleteButtonPressed: {
    backgroundColor: "rgba(248, 113, 113, 0.14)",
  },
  unpinModalBackdrop: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: "rgba(15, 23, 42, 0.34)",
    paddingHorizontal: 18,
    paddingVertical: 28,
  },
  unpinDialog: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.18)",
    backgroundColor: palette.surface,
    padding: 18,
    gap: 10,
    ...cardShadow,
  },
  unpinDialogIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(254, 226, 226, 0.86)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.2)",
    marginBottom: 2,
  },
  unpinDialogEyebrow: {
    color: palette.danger,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  unpinDialogTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 22,
    lineHeight: 27,
  },
  unpinDialogBody: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 14,
    lineHeight: 20,
  },
  unpinDialogActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  unpinDialogActionsStack: {
    flexDirection: "column",
  },
  unpinStackedAction: {
    flex: 0,
    width: "100%",
  },
  unpinCancelButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceRaised,
  },
  unpinConfirmButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    backgroundColor: palette.danger,
  },
  unpinActionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.99 }],
  },
  unpinCancelText: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 15,
  },
  unpinConfirmText: {
    color: "#ffffff",
    fontFamily: "DMSans_700Bold",
    fontSize: 15,
  },
  devBadge: {
    marginTop: "auto",
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceMuted,
    gap: 4,
  },
  devBadgeLabel: {
    color: palette.mist,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  devBadgeValue: {
    color: palette.text,
    fontFamily: "DMSans_400Regular",
    lineHeight: 18,
  },
  mainColumn: {
    flex: 1,
    gap: 8,
  },
  topBar: {
    flexDirection: "column",
    gap: 8,
    borderRadius: 0,
    paddingHorizontal: 2,
    paddingVertical: 6,
    borderWidth: 0,
    backgroundColor: "transparent",
    overflow: "hidden",
  },
  topBarMain: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  topBarMainCompact: {
    alignItems: "center",
    flexWrap: "nowrap",
  },
  topBarPrimaryRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  topBarActionCluster: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    flexShrink: 0,
  },
  topBarActionClusterCompact: {
    width: "auto",
    justifyContent: "flex-end",
  },
  brandRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  brandEmblem: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.current,
    borderWidth: 1,
    borderColor: palette.current,
  },
  topBarSub: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  topBarSubCompact: {
    alignItems: "flex-start",
    flexDirection: "column",
  },
  topBarMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    flexShrink: 1,
  },
  topBarMetaRowCompact: {
    width: "100%",
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
  },
  topBarTagline: {
    flex: 1,
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
    lineHeight: 17,
  },
  topBarTaglineCompact: {
    width: "100%",
  },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.38)",
    backgroundColor: "rgba(245, 158, 11, 0.12)",
  },
  offlineBannerCompact: {
    alignItems: "flex-start",
    flexWrap: "nowrap",
  },
  offlineBannerBody: {
    flex: 1,
    gap: 2,
  },
  offlineBannerTitle: {
    color: palette.warning,
    fontFamily: "DMSans_700Bold",
    fontSize: 13,
  },
  offlineBannerText: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    lineHeight: 16,
  },
  offlineBannerCta: {
    color: palette.warning,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  offlineBannerCtaCompact: {
    marginTop: 8,
  },
  pendingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.38)",
    backgroundColor: "rgba(245, 158, 11, 0.12)",
  },
  pendingPillText: {
    color: palette.warning,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  topBarText: {
    flex: 1,
    minWidth: 0,
  },
  localeSwitchRow: {
    flexDirection: "row",
    gap: 6,
    marginRight: 8,
  },
  localeSwitchRowCompact: {
    flexWrap: "wrap",
    marginRight: 0,
  },
  userChip: {
    maxWidth: 230,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  userChipCompact: {
    maxWidth: 238,
    flex: 1,
  },
  userChipText: {
    flexShrink: 1,
    color: palette.text,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  localeChip: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: palette.surface,
  },
  localeChipActive: {
    borderColor: palette.current,
    backgroundColor: palette.chipSky,
  },
  localeChipText: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
  },
  localeChipTextActive: {
    color: palette.current,
  },
  topBarEyebrow: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  topBarTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 19,
    lineHeight: 22,
  },
  refreshButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  summaryRow: {
    gap: spacing.sm,
    paddingRight: spacing.md,
    paddingLeft: 2,
  },
  summaryCard: {
    width: 128,
    gap: 6,
  },
  summaryValue: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 28,
  },
  summaryLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  screenWrap: {
    flex: 1,
  },
  workspaceContent: {
    gap: spacing.md,
    paddingBottom: 120,
  },
  heroShell: {
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    ...cardShadow,
  },
  heroHeaderText: {
    flex: 1,
    gap: 4,
    paddingRight: spacing.sm,
  },
  heroLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  heroSubLocation: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 13,
    flexShrink: 1,
  },
  heroSubCopy: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  heroStatusBadge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  heroStatusBadgeText: {
    color: palette.onRisk,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  heroRiskRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.md,
    marginTop: spacing.lg,
    flexWrap: "wrap",
  },
  heroRiskCard: {
    flex: 1,
    minWidth: 190,
    borderRadius: 20,
    backgroundColor: palette.surface,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    justifyContent: "center",
    ...cardShadow,
  },
  heroRiskScoreLine: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
  },
  heroRiskNumber: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 56,
    lineHeight: 60,
  },
  heroRiskUnit: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 16,
    marginBottom: 12,
  },
  heroRiskLabel: {
    fontFamily: "DMSans_700Bold",
    fontSize: 16,
    marginTop: 2,
  },
  heroRiskCaption: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
    marginTop: 3,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  heroFaceColumn: {
    width: 148,
    borderRadius: 14,
    backgroundColor: palette.glassSoft,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.md,
    gap: 5,
  },
  heroFaceText: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  heroSourceValue: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
    textAlign: "center",
  },
  heroHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  heroTitle: {
    color: palette.text,
    fontSize: 24,
    fontFamily: "SpaceGrotesk_700Bold",
    maxWidth: 520,
    lineHeight: 28,
  },
  heroBody: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  scorePill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  scorePillText: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 15,
  },
  metricStrip: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
    flexWrap: "wrap",
  },
  metricCard: {
    minWidth: 96,
    padding: 10,
    borderRadius: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 4,
  },
  metricCardWide: {
    flex: 1,
    minWidth: 140,
  },
  metricLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  metricValue: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
  },
  metricValueCompact: {
    fontSize: 16,
  },
  glassPanel: {
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    overflow: "hidden",
  },
  chatRow: {
    flexDirection: "row",
  },
  chatRowUser: {
    justifyContent: "flex-end",
  },
  chatRowAssistant: {
    justifyContent: "flex-start",
  },
  chatBubble: {
    maxWidth: "92%",
    borderRadius: 20,
    padding: 12,
    gap: spacing.sm,
    overflow: "hidden",
  },
  chatBubbleUser: {
    backgroundColor: palette.chipSky,
    borderWidth: 1,
    borderColor: "rgba(14, 165, 233, 0.20)",
  },
  chatBubbleAssistant: {
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  chatTitle: {
    color: palette.current,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1.2,
  },
  messageText: {
    color: palette.text,
    fontFamily: "DMSans_400Regular",
    lineHeight: 22,
    fontSize: 15,
  },
  messageMeta: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  dualGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  mediaPanel: {
    flex: 1,
    minWidth: 260,
  },
  mapCard: {
    flex: 1,
    minWidth: 260,
  },
  cardTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 17,
    marginBottom: 8,
  },
  overlayPreview: {
    width: "100%",
    height: 280,
    borderRadius: 12,
    backgroundColor: palette.surfaceMuted,
  },
  overlayFallback: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.border,
  },
  overlayFallbackText: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
  },
  inlineMap: {
    width: "100%",
    height: 280,
    borderRadius: 12,
  },
  breakdownRow: {
    gap: 8,
    marginBottom: spacing.md,
  },
  breakdownHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  breakdownLabel: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  breakdownValue: {
    color: palette.mist,
    fontFamily: "SpaceGrotesk_700Bold",
  },
  breakdownBarTrack: {
    height: 10,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: palette.surfaceMuted,
  },
  breakdownBarFill: {
    height: "100%",
    borderRadius: 999,
  },
  breakdownReason: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  recommendationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 10,
  },
  recommendationText: {
    flex: 1,
    color: palette.text,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceRaised,
  },
  actionButtonStretch: {
    justifyContent: "center",
  },
  actionButtonText: {
    color: palette.foam,
    fontFamily: "DMSans_500Medium",
  },
  deleteActionButton: {
    borderColor: "rgba(248, 113, 113, 0.28)",
    backgroundColor: "rgba(248, 113, 113, 0.08)",
  },
  deleteActionButtonText: {
    color: palette.danger,
  },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 14,
  },
  commentAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(125, 211, 252, 0.18)",
  },
  commentAvatarText: {
    color: palette.foam,
    fontFamily: "SpaceGrotesk_700Bold",
  },
  commentBody: {
    flex: 1,
    gap: 4,
  },
  commentHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  commentAuthor: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
  },
  commentDate: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
  },
  commentText: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  atlasWrap: {
    flex: 1,
    minHeight: 0,
    position: "relative",
  },
  mapHero: {
    flex: 1,
    minHeight: 0,
    borderRadius: 0,
    overflow: "hidden",
    borderWidth: 0,
  },
  mapView: {
    flex: 1,
  },
  atlasOverlay: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 30,
    elevation: 30,
  },
  mapSearchBar: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  mapSearchText: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 14,
  },
  mapMiniActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  mapMiniAction: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  mapMiniActionActive: {
    borderColor: palette.current,
    backgroundColor: palette.chipSky,
  },
  atlasFilterTray: {
    position: "absolute",
    top: 70,
    left: 12,
    right: 12,
    zIndex: 31,
    elevation: 31,
  },
  atlasLayerTray: {
    top: 126,
  },
  layerTrayHeader: {
    marginBottom: 8,
  },
  layerTrayTitle: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 13,
  },
  atlasOverlayHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  atlasOverlayCopy: {
    flex: 1,
    minWidth: 0,
  },
  atlasTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    marginTop: 4,
    lineHeight: 25,
  },
  atlasBody: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
    marginTop: 8,
    maxWidth: 420,
  },
  atlasCountPill: {
    minWidth: 48,
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 8,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  atlasCountValue: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
  },
  atlasCountLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 10,
  },
  layerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 12,
  },
  layerChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(103, 232, 249, 0.20)",
    backgroundColor: "rgba(8, 19, 33, 0.72)",
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  layerChipText: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
  },
  intelMap: {
    flex: 1,
    backgroundColor: "#eef1e8",
    overflow: "hidden",
  },
  mapParkNorth: {
    position: "absolute",
    top: -40,
    left: -40,
    width: "92%",
    height: "32%",
    backgroundColor: "#dff1cf",
    borderRadius: 140,
    transform: [{ rotate: "-8deg" }],
  },
  mapParkSouth: {
    position: "absolute",
    bottom: -60,
    right: -60,
    width: "86%",
    height: "32%",
    backgroundColor: "#d7edc7",
    borderRadius: 140,
    transform: [{ rotate: "12deg" }],
  },
  intelRiver: {
    position: "absolute",
    top: "35%",
    left: "-10%",
    width: "130%",
    height: 72,
    borderRadius: 40,
    backgroundColor: "#8fd6e8",
    transform: [{ rotate: "-14deg" }],
    opacity: 0.95,
  },
  mapRoadMajor: {
    position: "absolute",
    width: "128%",
    height: 8,
    borderRadius: 10,
    backgroundColor: "#c8cdd4",
    borderWidth: 1,
    borderColor: "#aeb6c1",
  },
  mapRoad: {
    position: "absolute",
    width: "120%",
    height: 3,
    borderRadius: 4,
    backgroundColor: "#d7dbe1",
  },
  mapRoadVertical: {
    position: "absolute",
    width: 4,
    height: "118%",
    borderRadius: 4,
    backgroundColor: "#d5d9df",
  },
  mapCityLabel: {
    position: "absolute",
    top: "42%",
    alignSelf: "center",
    color: "#2a3038",
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 30,
  },
  mapAttribution: {
    position: "absolute",
    left: 10,
    bottom: 116,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  mapAttributionText: {
    color: "#2d3748",
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  mapToolStack: {
    position: "absolute",
    right: 12,
    top: 74,
    gap: 12,
  },
  mapToolButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  hotspotPressable: {
    position: "absolute",
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
  },
  hotspotAura: {
    position: "absolute",
    borderWidth: 1,
  },
  hotspotDot: {
    minWidth: 36,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.90)",
    alignItems: "center",
    justifyContent: "center",
    ...cardShadow,
  },
  hotspotDotSelected: {
    transform: [{ scale: 1.12 }],
  },
  hotspotLabel: {
    position: "absolute",
    top: 16,
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
    overflow: "hidden",
  },
  hotspotLabelRight: {
    left: undefined,
  },
  mapStationCard: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 18,
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: "hidden",
    ...cardShadow,
  },
  mapStationLocation: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  mapStationLocationText: {
    flex: 1,
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  mapStationRisk: {
    minHeight: 78,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 16,
  },
  mapScoreTile: {
    width: 58,
    height: 58,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.08)",
  },
  mapScoreNumber: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 24,
  },
  mapScoreUnit: {
    color: palette.text,
    fontFamily: "DMSans_500Medium",
    fontSize: 10,
  },
  mapRiskStatus: {
    flex: 1,
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 22,
  },
  mapStationSource: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    backgroundColor: palette.surface,
  },
  mapStationSourceText: {
    color: palette.text,
    fontFamily: "DMSans_500Medium",
    fontSize: 14,
  },
  timelineRow: {
    gap: spacing.sm,
    paddingRight: spacing.md,
  },
  timelineChip: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  timelineChipActive: {
    borderColor: palette.current,
    backgroundColor: palette.chipSky,
  },
  timelineChipText: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
  },
  timelineChipTextActive: {
    color: palette.text,
  },
  atlasCards: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  atlasCard: {
    flex: 1,
    minWidth: 220,
  },
  atlasMetric: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 34,
    marginTop: 2,
  },
  mapBottomSheetFrame: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    zIndex: 25,
  },
  mapBottomSheet: {
    flex: 1,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.74)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.5)",
    elevation: 6,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.10,
    shadowRadius: 18,
    overflow: "hidden",
    padding: 12,
    paddingTop: 8,
  },
  mapBottomSheetContent: {
    gap: 8,
    paddingBottom: 6,
  },
  atlasDetailsPager: {
    gap: 10,
    paddingBottom: 2,
    paddingRight: 4,
  },
  atlasDetailsPage: {
    gap: 8,
    borderRadius: 14,
    padding: 2,
  },
  sheetHeaderTouch: {
    width: "100%",
  },
  sheetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 2,
  },
  sheetHeaderCopy: {
    flex: 1,
    minWidth: 0,
    paddingRight: 4,
  },
  sheetModeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
    justifyContent: "flex-end",
    maxWidth: 176,
  },
  sheetModeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  sheetModeChipActive: {
    borderColor: "rgba(14, 165, 233, 0.28)",
    backgroundColor: "rgba(186, 230, 253, 0.8)",
  },
  sheetModeText: {
    color: "#64748b",
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
  },
  sheetModeTextActive: {
    color: "#0f172a",
  },
  sheetDragHint: {
    minWidth: 58,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: "rgba(255, 255, 255, 0.62)",
  },
  sheetDragHintText: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 10,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(15, 23, 42, 0.12)",
    marginBottom: 7,
  },
  sheetTitle: {
    color: "#0f172a",
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 16,
    lineHeight: 20,
    marginBottom: 5,
  },
  sheetCompactMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    overflow: "hidden",
  },
  sheetCompactMetaChip: {
    minHeight: 24,
    maxWidth: 132,
    borderRadius: 999,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255, 255, 255, 0.5)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
  },
  sheetCompactMetaValue: {
    color: "#0f172a",
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 12,
  },
  sheetCompactMetaText: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 11,
  },
  sheetMetricRow: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "nowrap",
    marginTop: 2,
    marginBottom: 2,
  },
  sheetMetricCard: {
    flex: 1,
    padding: 7,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.45)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.6)",
    gap: 2,
    alignItems: "center",
  },
  sheetMetricLabel: {
    color: "rgba(15, 23, 42, 0.55)",
    fontFamily: "DMSans_500Medium",
    fontSize: 9,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  sheetMetricValue: {
    color: "#0f172a",
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 13,
  },
  sheetBody: {
    color: "#334155",
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    lineHeight: 16,
  },
  eventInfoBlock: {
    gap: 5,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(15, 23, 42, 0.06)",
  },
  eventInfoTitle: {
    color: palette.mist,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  eventPillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  eventPill: {
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: "rgba(255, 255, 255, 0.5)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.7)",
  },
  eventPillText: {
    color: "#1e293b",
    fontFamily: "DMSans_500Medium",
    fontSize: 10,
  },
  eventCommentBox: {
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: "rgba(15, 23, 42, 0.06)",
    paddingTop: 8,
    marginTop: 8,
  },
  sheetFieldWrap: {
    marginBottom: 4,
  },
  sheetInput: {
    backgroundColor: "rgba(255, 255, 255, 0.45)",
    borderColor: "rgba(15, 23, 42, 0.08)",
  },
  sheetActionButton: {
    backgroundColor: palette.current,
    borderColor: "transparent",
    borderRadius: 14,
    paddingVertical: 10,
    shadowColor: palette.current,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 2,
    marginTop: 4,
  },
  sheetActionButtonText: {
    color: "#ffffff",
    fontFamily: "SpaceGrotesk_700Bold",
  },
  atlasModalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(15, 23, 42, 0.22)",
    padding: 10,
  },
  atlasSearchPanel: {
    maxHeight: "72%",
    borderRadius: 16,
    padding: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...cardShadow,
  },
  atlasSearchHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 10,
  },
  atlasSearchClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surfaceRaised,
    borderWidth: 1,
    borderColor: palette.border,
  },
  atlasSearchList: {
    maxHeight: 360,
  },
  atlasSearchItem: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  atlasSearchRisk: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  atlasSearchRiskText: {
    color: palette.onRisk,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 16,
  },
  atlasSearchItemBody: {
    flex: 1,
    minWidth: 0,
  },
  atlasSearchItemTitle: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  atlasSearchItemMeta: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    marginTop: 2,
  },
  reportCard: {
    position: "absolute",
    right: 12,
    bottom: 282,
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    padding: 0,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    zIndex: 24,
    elevation: 24,
  },
  reportTitle: {
    display: "none",
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 17,
  },
  reportText: {
    display: "none",
    color: palette.text,
    fontFamily: "DMSans_400Regular",
    fontSize: 15,
    lineHeight: 22,
  },
  callout: {
    width: 180,
    padding: 6,
  },
  calloutTitle: {
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
    color: palette.ink,
  },
  calloutText: {
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    color: "#204257",
  },
  calloutStatus: {
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
    marginTop: 2,
  },
  captureContent: {
    gap: spacing.md,
    paddingBottom: 140,
  },
  captureHero: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(249, 115, 96, 0.14)",
  },
  uploadZone: {
    minHeight: 250,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: "hidden",
    backgroundColor: palette.uploadSurface,
  },
  uploadPreview: {
    width: "100%",
    height: 250,
  },
  uploadPlaceholder: {
    minHeight: 250,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  uploadTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 20,
  },
  uploadBody: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  captureResultPanel: {
    gap: 12,
  },
  captureResultHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  captureResultClose: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: "rgba(255, 255, 255, 0.64)",
  },
  captureResultImage: {
    width: "100%",
    height: 250,
    borderRadius: 12,
    backgroundColor: palette.uploadSurface,
  },
  detectionList: {
    gap: 8,
  },
  detectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: "rgba(255, 255, 255, 0.54)",
  },
  detectionIndex: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.chipAmber,
  },
  detectionIndexText: {
    color: palette.warning,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 13,
  },
  detectionBody: {
    flex: 1,
  },
  detectionTitle: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 14,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: 12,
  },
  geoQuickPanel: {
    gap: 2,
  },
  collapsiblePanel: {
    padding: 0,
  },
  collapsibleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: spacing.md,
  },
  collapsibleTitleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  collapsibleIcon: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(34, 211, 238, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(34, 211, 238, 0.22)",
  },
  collapsibleCopy: {
    flex: 1,
    minWidth: 0,
  },
  collapsibleTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 17,
  },
  collapsibleHint: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  collapsibleBody: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  fieldWrap: {
    marginBottom: 14,
  },
  fieldCompact: {
    flex: 1,
    marginBottom: 0,
  },
  fieldRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: 14,
  },
  fieldLabel: {
    color: palette.mist,
    fontFamily: "DMSans_500Medium",
    marginBottom: 8,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  input: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.inputSurface,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: palette.text,
    fontFamily: "DMSans_400Regular",
    fontSize: 15,
  },
  inputMultiline: {
    minHeight: 110,
    textAlignVertical: "top",
  },
  devList: {
    gap: 12,
  },
  devRow: {
    gap: 4,
    paddingVertical: 2,
  },
  devRowLabel: {
    color: palette.mist,
    fontFamily: "DMSans_700Bold",
    fontSize: 13,
  },
  devRowValue: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  primaryCta: {
    borderRadius: 24,
    overflow: "hidden",
  },
  primaryCtaDisabled: {
    opacity: 0.75,
  },
  primaryCtaFill: {
    paddingVertical: 18,
    borderRadius: 24,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  primaryCtaText: {
    color: palette.onRisk,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 16,
  },
  communityContent: {
    gap: spacing.md,
    paddingBottom: 140,
  },
  communityFilterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  communityIntroPanel: {
    gap: 14,
  },
  communityHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  communityHeaderCopy: {
    flex: 1,
    gap: 4,
  },
  communityComposeToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  communityComposeToggleText: {
    color: palette.foam,
    fontFamily: "DMSans_500Medium",
    fontSize: 13,
  },
  communityComposer: {
    gap: 12,
    paddingTop: 2,
  },
  communityComposerMeta: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  communityAuthorField: {
    flex: 1,
  },
  communitySelectedScanChip: {
    minWidth: 108,
    maxWidth: 132,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceMuted,
    gap: 3,
  },
  communitySelectedScanLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 11,
    textTransform: "uppercase",
  },
  communitySelectedScanValue: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 12,
  },
  communityBodyField: {
    marginBottom: 0,
  },
  communityBodyInput: {
    minHeight: 88,
  },
  communityComposerFooter: {
    gap: 10,
  },
  communityVerdictRow: {
    marginBottom: 0,
  },
  communityVerdictChip: {
    paddingVertical: 7,
  },
  communitySubmitButton: {
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  feedSkeletonPanel: {
    gap: 12,
  },
  feedSkeletonRow: {
    flexDirection: "row",
    gap: 12,
  },
  feedSkeletonBody: {
    flex: 1,
    gap: 8,
    justifyContent: "center",
  },
  skeletonBlockTall: {
    width: 10,
    borderRadius: 999,
    backgroundColor: palette.surfaceMuted,
    minHeight: 72,
  },
  skeletonLineWide: {
    height: 14,
    borderRadius: 8,
    backgroundColor: palette.surfaceMuted,
    width: "78%",
  },
  skeletonLineMedium: {
    height: 12,
    borderRadius: 8,
    backgroundColor: palette.surfaceMuted,
    width: "54%",
  },
  skeletonStatRow: {
    flexDirection: "row",
    gap: 8,
  },
  skeletonPill: {
    height: 28,
    width: 72,
    borderRadius: 999,
    backgroundColor: palette.surfaceMuted,
  },
  feedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  feedAccent: {
    width: 10,
    height: 42,
    borderRadius: 999,
  },
  feedHeaderBody: {
    flex: 1,
  },
  feedTitle: {
    color: palette.text,
    fontFamily: "DMSans_700Bold",
    fontSize: 16,
  },
  feedMeta: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
  },
  feedScore: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 24,
  },
  verdictBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  verdictPickerLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
    marginTop: 4,
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  verdictPickerRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  verdictPickerChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  verdictPickerText: {
    color: palette.textMuted,
    fontFamily: "DMSans_700Bold",
    fontSize: 11,
  },
  verdictBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: palette.surfaceRaised,
  },
  verdictBadgeText: {
    fontFamily: "DMSans_500Medium",
    fontSize: 12,
  },
  feedVoteMeta: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    fontSize: 12,
  },
  feedStatRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 6,
  },
  feedStatChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceRaised,
    maxWidth: "100%",
  },
  feedStatText: {
    color: palette.text,
    fontFamily: "DMSans_500Medium",
    fontSize: 11,
  },
  bottomNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.bottomNav,
  },
  bottomNavButton: {
    alignItems: "center",
    gap: 4,
    minWidth: 70,
  },
  bottomNavLabel: {
    color: palette.textMuted,
    fontFamily: "DMSans_500Medium",
    fontSize: 11,
    textTransform: "capitalize",
  },
  bottomNavLabelActive: {
    color: palette.text,
  },
  drawerBackdrop: {
    flex: 1,
    backgroundColor: palette.drawerScrim,
    justifyContent: "flex-start",
    paddingTop: spacing.xl,
    paddingLeft: spacing.sm,
    paddingBottom: spacing.xl,
  },
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surfaceRaised,
    gap: spacing.md,
  },
  loadingText: {
    color: palette.text,
    fontFamily: "DMSans_500Medium",
  },
  emptyPanel: {
    alignItems: "flex-start",
  },
  emptyTitle: {
    color: palette.text,
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 24,
    marginBottom: 8,
  },
  emptyText: {
    color: palette.textMuted,
    fontFamily: "DMSans_400Regular",
    lineHeight: 20,
  },
  skyWash: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 390,
  },
  airCurrent: {
    position: "absolute",
    width: 360,
    height: 360,
    borderRadius: 180,
    borderWidth: 1,
    borderColor: "rgba(14, 116, 144, 0.08)",
    backgroundColor: "rgba(255, 255, 255, 0.18)",
  },
  airCurrentFine: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 1,
    borderColor: "rgba(14, 116, 144, 0.06)",
  },
  ring: {
    position: "absolute",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.ring,
  },
});
