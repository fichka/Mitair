import {
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_700Bold,
  useFonts as useBodyFonts,
} from "@expo-google-fonts/dm-sans";
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_700Bold,
  useFonts as useDisplayFonts,
} from "@expo-google-fonts/space-grotesk";
import type { Session } from "@supabase/supabase-js";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import {
  displayNameForUser,
  getInitialSession,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  supabase,
} from "../auth";
import { API_BASE_URL, SUPABASE_IS_CONFIGURED } from "../config";
import {
  fetchCityDetail,
  fetchHistory,
  fetchIncidentImpact,
  fetchPointDetail,
  fetchSafeRoutes,
  fetchSchoolNotifications,
  fetchSchools,
  fetchSchoolStatus,
  fetchWorldOverview,
  notifySchoolParents,
} from "./api";
import { demoWorldOverview } from "./data";
import type { MapLayer } from "./mapHtml";
import { loadOnboardingProfile, Onboarding } from "./Onboarding";
import {
  countSimilarReports,
  createId,
  defaultProductState,
  fetchVoteTally,
  loadProductState,
  persistSchoolNotification,
  saveProductState,
  uploadReportImage,
  writeReportVote,
  type CommunityReport,
  type ProductProfile,
  type ProductState,
  type SavedPlace,
  type SmartAlert,
} from "./productStore";
import {
  AlertModal,
  AlertsScreen,
  AnalyticsScreen,
  AuthModal,
  CityDetailModal,
  CommunityScreen,
  CopilotScreen,
  ForecastScreen,
  MapScreen,
  OverviewScreen,
  ProfileScreen,
  ReportModal,
  RoutesScreen,
  SavedPlacesScreen,
  SchoolScreen,
} from "./ProductScreens";
import type {
  AirTab,
  CityDetail,
  HistoryResponse,
  IncidentImpact,
  PointDetail,
  GeocodedPlace,
  SafeRoute,
  School,
  SchoolNotification,
  SchoolStatus,
  Station,
  WorldOverview,
} from "./types";
import { aqiColor, Button, colors, fonts, Icon, type IconName } from "./ui";

const desktopNavigation: Array<[AirTab, string, IconName]> = [
  ["overview", "Overview", "overview"],
  ["map", "Map", "map"],
  ["forecast", "Forecast", "forecast"],
  ["routes", "Routes", "routes"],
  ["copilot", "AI Copilot", "copilot"],
  ["community", "Community", "community"],
  ["analytics", "Analytics", "analytics"],
  ["school", "School Safety", "school"],
];
const mobileNavigation: Array<[AirTab, string, IconName]> = [
  ["overview", "Home", "overview"],
  ["map", "Map", "map"],
  ["copilot", "Copilot", "copilot"],
  ["community", "Community", "community"],
  ["profile", "Profile", "profile"],
];

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <View style={[styles.brand, compact && styles.brandCompact]}>
      <View style={styles.brandMark}>
        <Icon name="wind" color="#FFFFFF" size={22} />
      </View>
      {!compact ? (
        <View>
          <Text style={styles.brandName}>Mitair</Text>
          <Text style={styles.brandSub}>AI · ENVIRONMENTAL SAFETY</Text>
        </View>
      ) : null}
    </View>
  );
}

function DesktopNav({
  active,
  onNavigate,
}: {
  active: AirTab;
  onNavigate: (tab: AirTab) => void;
}) {
  return (
    <View style={styles.sideNav}>
      <Brand />
      <ScrollView
        horizontal
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.sideNavScroll}
      >
        {desktopNavigation.map(([tab, label, icon]) => (
          <Pressable
            key={tab}
            accessibilityRole="button"
            accessibilityState={{ selected: active === tab }}
            accessibilityLabel={label}
            style={[
              styles.navItem,
              active === tab && styles.navItemActive,
            ]}
            onPress={() => onNavigate(tab)}
          >
            <Icon
              name={icon}
              color={active === tab ? colors.blueDark : colors.muted}
            />
            <Text
              style={[
                styles.navLabel,
                active === tab && styles.navLabelActive,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.sideFooter}>
        <View style={styles.liveRow}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>Live</Text>
        </View>
      </View>
    </View>
  );
}

function MobileNav({
  active,
  onNavigate,
}: {
  active: AirTab;
  onNavigate: (tab: AirTab) => void;
}) {
  return (
    <View style={styles.bottomNav}>
      {mobileNavigation.map(([tab, label, icon]) => (
        <Pressable
          key={tab}
          accessibilityRole="button"
          accessibilityState={{ selected: active === tab }}
          accessibilityLabel={label}
          style={styles.bottomItem}
          onPress={() => onNavigate(tab)}
        >
          <View
            style={[
              styles.bottomIcon,
              active === tab && styles.bottomIconActive,
            ]}
          >
            <Icon
              name={icon}
              size={20}
              color={active === tab ? colors.blueDark : colors.muted}
            />
          </View>
          <Text
            style={[
              styles.bottomLabel,
              active === tab && styles.bottomLabelActive,
            ]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function TopBar({
  selected,
  profile,
  world,
  compact,
  onSelect,
  onLocation,
  onProfile,
  onAlerts,
}: {
  selected: Station;
  profile: ProductProfile;
  world: WorldOverview;
  compact: boolean;
  onSelect: (station: Station) => void;
  onLocation: () => void;
  onProfile: () => void;
  onAlerts: () => void;
}) {
  const [query, setQuery] = useState("");
  const results = query.trim()
    ? world.points
        .filter((point) =>
          `${point.name} ${point.country}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .slice(0, 5)
    : [];
  return (
    <View style={styles.topWrap}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Use current location"
          style={[
            styles.locationButton,
            compact && styles.locationButtonCompact,
          ]}
          onPress={onLocation}
        >
          <View
            style={[
              styles.locationAqi,
              { backgroundColor: aqiColor(selected.aqi) },
            ]}
          >
            <Text style={styles.locationAqiText}>{selected.aqi}</Text>
          </View>
          <View style={styles.locationCopy}>
            <Text style={styles.locationName}>
              {selected.city ?? selected.name}
            </Text>
            <Text numberOfLines={1} style={styles.locationMeta}>
              {selected.country ?? selected.district} ·{" "}
              {selected.source ?? "global estimate"}
            </Text>
          </View>
          <Icon name="location" size={17} color={colors.blueDark} />
        </Pressable>
        {!compact ? (
          <View style={styles.globalSearch}>
            <Icon name="search" color={colors.muted} size={19} />
            <TextInput
              accessibilityLabel="Global search"
              value={query}
              onChangeText={setQuery}
              placeholder="Search cities worldwide"
              placeholderTextColor={colors.soft}
              style={styles.globalSearchInput}
            />
          </View>
        ) : null}
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open alerts"
            style={styles.topIconButton}
            onPress={onAlerts}
          >
            <Icon name="bell" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            style={styles.topAvatar}
            onPress={onProfile}
          >
            <Text style={styles.topAvatarText}>
              {profile.name.slice(0, 2).toUpperCase()}
            </Text>
          </Pressable>
        </View>
      </View>
      {!compact && results.length ? (
        <View style={styles.globalResults}>
          {results.map((point) => (
            <Pressable
              key={point.id}
              accessibilityRole="button"
              style={styles.globalResult}
              onPress={() => {
                onSelect(point);
                setQuery("");
              }}
            >
              <View>
                <Text style={styles.globalResultName}>{point.name}</Text>
                <Text style={styles.globalResultCountry}>{point.country}</Text>
              </View>
              <View
                style={[
                  styles.globalResultAqi,
                  { backgroundColor: aqiColor(point.aqi) },
                ]}
              >
                <Text style={styles.globalResultAqiText}>{point.aqi}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function pointToStation(point: PointDetail): Station {
  return {
    id: 999999,
    name: point.label,
    city: point.label,
    district: point.country,
    country: point.country,
    latitude: point.latitude,
    longitude: point.longitude,
    aqi: point.current.aqi,
    pm25: point.current.pm25,
    pm10: point.current.pm10,
    trend: 0,
    temperature: point.current.temperature,
    humidity: point.current.humidity,
    wind_kph: point.current.wind_kph,
    weather_label: point.current.weather_label,
    source: point.data_quality.source,
    label: point.current.label,
  };
}

function pointToCityDetail(point: PointDetail, placeName?: string): CityDetail {
  const station = pointToStation(point);
  const hourly = point.hourly ?? [];
  return {
    ...station,
    name: placeName ?? station.name,
    city: placeName ?? station.city,
    slug: "",
    country: point.country,
    label: point.current.label,
    updated_at: point.updated_at,
    world_rank: 0,
    world_city_count: 0,
    pollutants: {
      pm2_5: point.current.pm25,
      pm10: point.current.pm10,
    },
    weather: {
      temperature_2m: point.current.temperature,
      relative_humidity_2m: point.current.humidity,
      wind_speed_10m: point.current.wind_kph,
    },
    hourly,
    daily: [],
    forecast: {
      h1: hourly[1]?.pm25 ?? point.current.pm25,
      h6: hourly[6]?.pm25 ?? point.current.pm25,
      h12: hourly[12]?.pm25 ?? point.current.pm25,
      h24: hourly[23]?.pm25 ?? point.current.pm25,
    },
    forecast_source: "Open-Meteo CAMS global coordinate forecast",
  };
}

// Best-effort image URI -> base64 (strips the data: prefix). Cross-platform
// (FileReader exists on web and React Native); returns null on any failure so
// the incident classifier gracefully falls back to note-only classification.
async function uriToBase64(uri?: string): Promise<string | null> {
  if (!uri) return null;
  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        resolve(result.includes(",") ? result.split(",")[1] : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export default function MitairApp() {
  const { width } = useWindowDimensions();
  const desktop = width >= 980;
  const [bodyFontsLoaded] = useBodyFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_700Bold,
  });
  const [displayFontsLoaded] = useDisplayFonts({
    SpaceGrotesk_500Medium,
    SpaceGrotesk_700Bold,
  });
  const [active, setActive] = useState<AirTab>("overview");
  const [world, setWorld] = useState<WorldOverview>(demoWorldOverview);
  const [selected, setSelected] = useState<Station>(
    demoWorldOverview.points.find((point) => point.slug === "london") ??
      demoWorldOverview.points[0],
  );
  const [detail, setDetail] = useState<CityDetail | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [routes, setRoutes] = useState<SafeRoute[]>([]);
  const [routeMode, setRouteMode] = useState<
    "walking" | "running" | "cycling" | "school"
  >("walking");
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [product, setProduct] = useState<ProductState>(defaultProductState);
  const [session, setSession] = useState<Session | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const [cityOpen, setCityOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [toast, setToast] = useState("");
  const [mapLayer, setMapLayer] = useState<MapLayer>("aqi");
  const [mapTime, setMapTime] = useState<0 | 1 | 3 | 6 | 12 | 24>(0);
  const [mapImpact, setMapImpact] = useState<IncidentImpact | null>(null);
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolStatuses, setSchoolStatuses] = useState<Record<string, SchoolStatus>>({});
  const [schoolNotifications, setSchoolNotifications] = useState<SchoolNotification[]>([]);
  const [exposureReductions, setExposureReductions] = useState<number[]>([]);
  const contentRef = useRef<ScrollView>(null);
  const autoLocationStartedRef = useRef(false);

  const notify = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(""), 4200);
  };
  const updateProduct = (next: ProductState) => {
    setProduct(next);
    saveProductState(next).catch(() =>
      notify("Changes are visible now but could not be saved on this device."),
    );
  };

  const loadWorld = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const next = await fetchWorldOverview(API_BASE_URL);
      setWorld(next);
      setOffline(!next.is_live);
      setSelected(
        (current) =>
          next.points.find((point) => point.slug === current.slug) ??
          next.points.find((point) => point.slug === "london") ??
          next.points[0],
      );
    } catch {
      setOffline(true);
      setWorld(demoWorldOverview);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    Promise.all([
      loadProductState(),
      loadOnboardingProfile(),
      getInitialSession(),
    ])
      .then(([state, onboarding, initialSession]) => {
        setProduct(state);
        setOnboardingOpen(!onboarding.completed);
        setSession(initialSession);
        if (onboarding.name)
          setProduct((current) => ({
            ...current,
            profile: { ...current.profile, name: onboarding.name },
          }));
      })
      .catch(() => undefined);
    loadWorld();
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession) {
          setAuthOpen(false);
          setAuthError("");
        }
      },
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!selected.slug) {
      return;
    }
    let activeRequest = true;
    setDetail(null);
    fetchCityDetail(API_BASE_URL, selected.slug)
      .then((payload) => {
        if (activeRequest) setDetail(payload);
      })
      .catch(() => undefined);
    return () => {
      activeRequest = false;
    };
  }, [selected.slug]);

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      setHistory(
        await fetchHistory(
          API_BASE_URL,
          selected.latitude,
          selected.longitude,
          7,
        ),
      );
    } catch {
      setHistory(null);
      notify(
        "Historical data could not update. Current and forecast data are still available.",
      );
    } finally {
      setHistoryLoading(false);
    }
  };
  useEffect(() => {
    if (active === "analytics") loadHistory();
  }, [active, selected.id]);
  useEffect(() => {
    const timer = setTimeout(
      () => contentRef.current?.scrollTo({ y: 0, animated: false }),
      60,
    );
    return () => clearTimeout(timer);
  }, [active]);

  const locateMe = async ({
    requestPermission = true,
    announce = true,
  }: { requestPermission?: boolean; announce?: boolean } = {}) => {
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && requestPermission)
        permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        if (announce) {
          notify(
            "Location is off. Search for a city or enable location in system settings.",
          );
        }
        return;
      }
      if (announce) notify("Finding local air conditions…");
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point = await fetchPointDetail(
        API_BASE_URL,
        position.coords.latitude,
        position.coords.longitude,
      );
      const station = pointToStation(point);
      setWorld((current) => ({
        ...current,
        points: [
          station,
          ...current.points.filter((item) => item.id !== station.id),
        ],
      }));
      setSelected(station);
      setDetail(pointToCityDetail(point));
      setActive("overview");
      if (announce) notify("Showing a coordinate estimate near your current location.");
    } catch {
      notify(
        "Location or local air data is temporarily unavailable. Global city search still works.",
      );
    }
  };

  useEffect(() => {
    if (loading || autoLocationStartedRef.current) return;
    Location.getForegroundPermissionsAsync()
      .then((permission) => {
        if (!permission.granted || autoLocationStartedRef.current) return;
        autoLocationStartedRef.current = true;
        return locateMe({ requestPermission: false, announce: false });
      })
      .catch(() => undefined);
  }, [loading, onboardingOpen]);

  const selectGlobalPlace = async (place: GeocodedPlace) => {
    notify(`Loading worldwide forecast for ${place.name}…`);
    try {
      const point = await fetchPointDetail(
        API_BASE_URL,
        place.latitude,
        place.longitude,
      );
      const station: Station = {
        ...pointToStation(point),
        id: -Math.abs(Number.parseInt(place.id.replace(/\D/g, "").slice(-8), 10) || Date.now()),
        name: place.name,
        city: place.name,
        country: place.label,
        district: place.category,
      };
      setWorld((current) => ({
        ...current,
        points: [station, ...current.points.filter((item) => item.id !== station.id)],
      }));
      setSelected(station);
      setDetail(pointToCityDetail(point, place.name));
      notify(`24-hour global CAMS prediction loaded for ${place.name}.`);
    } catch {
      notify("This place was found, but its air forecast could not load yet.");
    }
  };

  const requireAccount = (action: () => void) => {
    if (session) action();
    else {
      setAuthOpen(true);
      notify(
        "Sign in to sync this personal feature across Android and the web.",
      );
    }
  };
  const saveCurrentPlace = () =>
    requireAccount(() => {
      if (
        product.places.some(
          (place) =>
            Math.abs(place.latitude - selected.latitude) < 0.001 &&
            Math.abs(place.longitude - selected.longitude) < 0.001,
        )
      ) {
        notify("This place is already saved.");
        return;
      }
      const place: SavedPlace = {
        id: createId("place"),
        name: selected.city ?? selected.name,
        type: "custom",
        city: selected.city ?? selected.name,
        country: selected.country ?? selected.district,
        latitude: selected.latitude,
        longitude: selected.longitude,
        radiusKm: 2,
        alertThreshold: 100,
        aqi: selected.aqi,
        pm25: selected.pm25,
        updatedAt: new Date().toISOString(),
      };
      updateProduct({ ...product, places: [place, ...product.places] });
      notify(`${place.name} is now saved.`);
    });
  const openAlert = () => requireAccount(() => setAlertOpen(true));
  const openReport = () => requireAccount(() => setReportOpen(true));

  const planRoutes = async (
    start: { latitude: number; longitude: number },
    end: { latitude: number; longitude: number },
  ) => {
    setRouteLoading(true);
    setRouteError("");
    try {
      const response = await fetchSafeRoutes(
        API_BASE_URL,
        start,
        end,
        routeMode,
      );
      setRoutes(response.routes);
      if (!response.routes.length)
        setRouteError("No route alternatives were returned for this area");
    } catch (error) {
      setRoutes([]);
      setRouteError(
        error instanceof Error
          ? error.message
          : "Route provider is unavailable",
      );
    } finally {
      setRouteLoading(false);
    }
  };

  // A report the incident engine corroborates with >=70% confidence is promoted
  // to "AI Supported" — same gate the backend uses to mark a summary "Verified".
  const AI_SUPPORT_CONFIDENCE = 0.7;

  const runImpactAnalysis = async (report: CommunityReport) => {
    // Reports within ~2km and the last 60 minutes corroborate this one.
    // P3: prefer a real cross-user count from Supabase; fall back to device-local.
    const localSimilar = product.reports.filter(
      (item) =>
        item.id !== report.id &&
        Math.abs(item.latitude - report.latitude) < 0.02 &&
        Math.abs(item.longitude - report.longitude) < 0.02 &&
        Date.now() - new Date(item.createdAt).getTime() < 60 * 60 * 1000,
    ).length;
    const remoteSimilar = await countSimilarReports(
      report.latitude,
      report.longitude,
    ).catch(() => null);
    const similar = remoteSimilar ?? localSimilar;
    // B1: send the photo pixels so the classifier sees the image, not just the note.
    const image_base64 = await uriToBase64(report.imageUri);
    try {
      const impact = await fetchIncidentImpact(API_BASE_URL, report.id, {
        latitude: report.latitude,
        longitude: report.longitude,
        category: report.category,
        note: report.note,
        image_base64,
        similar_report_count: similar,
        nearby_places: product.places.map((place) => ({
          name: place.name,
          type: place.type,
          latitude: place.latitude,
          longitude: place.longitude,
        })),
      });
      setProduct((current) => {
        const next = {
          ...current,
          reports: current.reports.map((item) =>
            item.id === report.id
              ? {
                  ...item,
                  impact,
                  status:
                    impact.confidence >= AI_SUPPORT_CONFIDENCE
                      ? "AI Supported"
                      : item.status,
                }
              : item,
          ),
        };
        saveProductState(next).catch(() => undefined);
        return next;
      });
      notify("Impact prediction ready. Open the report to view the spread.");
    } catch {
      notify("The report was saved, but impact prediction could not run.");
    }
  };

  const submitReport = (draft: {
    category: string;
    note: string;
    anonymous: boolean;
    imageUri?: string;
  }) => {
    const report: CommunityReport = {
      id: createId("report"),
      category: draft.category,
      note: draft.note,
      city: selected.city ?? selected.name,
      latitude: selected.latitude,
      longitude: selected.longitude,
      anonymous: draft.anonymous,
      author: draft.anonymous ? "Anonymous" : product.profile.name,
      createdAt: new Date().toISOString(),
      confirmations: 0,
      rejects: 0,
      status: "Unverified",
      imageUri: draft.imageUri,
    };
    updateProduct({ ...product, reports: [report, ...product.reports] });
    setReportOpen(false);
    setActive("community");
    notify("Report submitted as Unverified and queued for community review.");
    // Run impact analysis after the photo upload settles (or immediately if none).
    const upload = draft.imageUri
      ? uploadReportImage(report.id, draft.imageUri)
          .then((mediaPath) => {
            if (!mediaPath) return;
            setProduct((current) => {
              const next = {
                ...current,
                reports: current.reports.map((item) =>
                  item.id === report.id ? { ...item, mediaPath } : item,
                ),
              };
              saveProductState(next).catch(() => undefined);
              return next;
            });
          })
          .catch(() =>
            notify("The report was saved, but its photo could not be uploaded."),
          )
      : Promise.resolve();
    upload.finally(() => {
      runImpactAnalysis(report).catch(() => undefined);
    });
  };
  const voteReport = (id: string, verdict: "confirm" | "reject") =>
    requireAccount(() => {
      updateProduct({
        ...product,
        reports: product.reports.map((report) =>
          report.id === id
            ? {
                ...report,
                confirmations:
                  report.confirmations + (verdict === "confirm" ? 1 : 0),
                rejects: report.rejects + (verdict === "reject" ? 1 : 0),
                status:
                  verdict === "confirm" && report.confirmations + 1 >= 3
                    ? "Community Confirmed"
                    : report.status,
              }
            : report,
        ),
      });
      // P3: durable one-vote-per-user record, then reconcile counts from the
      // Supabase aggregate (all users) instead of the optimistic local +1.
      writeReportVote(id, verdict)
        .then(() => fetchVoteTally(id))
        .then((tally) => {
          if (!tally) return;
          setProduct((current) => {
            const next = {
              ...current,
              reports: current.reports.map((report) =>
                report.id === id
                  ? {
                      ...report,
                      confirmations: tally.confirmations,
                      rejects: tally.rejects,
                      status:
                        tally.confirmations >= 3 && report.status === "Unverified"
                          ? "Community Confirmed"
                          : report.status,
                    }
                  : report,
              ),
            };
            saveProductState(next).catch(() => undefined);
            return next;
          });
        })
        .catch(() => undefined);
      notify(
        verdict === "confirm"
          ? "Confirmation recorded."
          : "Your “not there” signal was recorded.",
      );
    });
  const submitAlert = async (draft: {
    placeId: string;
    label: string;
    threshold: number;
    kind: SmartAlert["kind"];
  }) => {
    const alert: SmartAlert = {
      id: createId("alert"),
      enabled: true,
      ...draft,
    };
    updateProduct({ ...product, alerts: [alert, ...product.alerts] });
    setAlertOpen(false);
    const permission = await Notifications.requestPermissionsAsync().catch(
      () => ({ granted: false }) as Notifications.NotificationPermissionsStatus,
    );
    notify(
      permission.granted
        ? "Alert rule saved. Production push evaluation runs from the deployed backend."
        : "Alert saved. Enable notification permission to receive push delivery.",
    );
  };

  const handleEmailAuth = async (
    mode: "signin" | "signup",
    email: string,
    password: string,
  ) => {
    setAuthBusy(true);
    setAuthError("");
    try {
      if (mode === "signup")
        await signUpWithEmail(email, password, product.profile.name);
      else await signInWithEmail(email, password);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Authentication failed",
      );
    } finally {
      setAuthBusy(false);
    }
  };
  const handleGoogle = async () => {
    setAuthBusy(true);
    setAuthError("");
    try {
      await signInWithGoogle(product.profile.name);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Google sign-in failed",
      );
    } finally {
      setAuthBusy(false);
    }
  };
  const selectStation = (station: Station) => {
    setSelected(station);
    setHistory(null);
    setRoutes([]);
  };
  const navigate = (tab: AirTab) => setActive(tab);
  const selectedSchoolKey = `${selected.city ?? selected.name}-community-school`;

  // Load schools (real airguardian_schools table, else demo fallback) once.
  useEffect(() => {
    fetchSchools(API_BASE_URL)
      .then(setSchools)
      .catch(() => setSchools([]));
  }, []);

  // Hydrate the durable parent-notification feed for followed schools.
  useEffect(() => {
    if (!product.followedSchools.length) return;
    fetchSchoolNotifications(product.followedSchools)
      .then((records) => {
        if (records.length) setSchoolNotifications(records);
      })
      .catch(() => undefined);
  }, [product.followedSchools]);

  // Active incident plumes from any report that has been analyzed.
  const activeZones = useMemo(
    () => product.reports.filter((report) => report.impact).flatMap((report) => report.impact!.zones),
    [product.reports],
  );
  // Stable signature so the status effect only refires when the plumes change.
  const activeZonesKey = useMemo(
    () => activeZones.map((zone) => `${zone.horizon_minutes}:${zone.centroid_lat.toFixed(3)}:${zone.centroid_lon.toFixed(3)}`).join("|"),
    [activeZones],
  );

  // Recompute status for followed backend schools whenever the plumes change.
  useEffect(() => {
    const followedBackend = schools.filter((school) =>
      product.followedSchools.includes(school.school_key),
    );
    if (!followedBackend.length) {
      setSchoolStatuses({});
      return;
    }
    let alive = true;
    Promise.all(
      followedBackend.map((school) =>
        fetchSchoolStatus(API_BASE_URL, school, activeZones)
          .then((status) => [school.school_key, status] as const)
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!alive) return;
      setSchoolStatuses(Object.fromEntries(entries.filter(Boolean) as Array<readonly [string, SchoolStatus]>));
    });
    return () => {
      alive = false;
    };
  }, [schools, product.followedSchools, activeZonesKey]);

  const toggleFollowSchool = (schoolKey: string) =>
    requireAccount(() => {
      const has = product.followedSchools.includes(schoolKey);
      updateProduct({
        ...product,
        followedSchools: has
          ? product.followedSchools.filter((key) => key !== schoolKey)
          : [...product.followedSchools, schoolKey],
      });
      notify(has ? "School unfollowed." : "School is now followed.");
    });

  const notifySchool = async (
    schoolKey: string,
    message: string,
    reportId?: string,
  ) => {
    try {
      const record = await notifySchoolParents(API_BASE_URL, schoolKey, {
        message,
        triggered_by_report_id: reportId ?? null,
      });
      // B3: persist so the feed is durable / cross-device.
      persistSchoolNotification(record).catch(() => undefined);
      setSchoolNotifications((prev) => [record, ...prev]);
      notify("Parents notified (simulated demo channel).");
    } catch {
      notify("The parent notification could not be sent.");
    }
  };

  const notifySchoolForReport = (report: CommunityReport) => {
    const target =
      schools.find(
        (school) =>
          (schoolStatuses[school.school_key]?.status ?? "Normal") !== "Normal",
      ) ??
      schools.find((school) => school.school_key === "green-valley-school") ??
      schools[0];
    if (!target) {
      notify("No monitored school is available to notify yet.");
      return;
    }
    notifySchool(
      target.school_key,
      report.impact?.summary_text ?? "An air-quality incident was reported nearby.",
      report.id,
    );
  };

  // Followed schools whose day status is not Normal — surfaced on Overview.
  const schoolAlerts = useMemo(
    () => Object.values(schoolStatuses).filter((status) => status.status !== "Normal"),
    [schoolStatuses],
  );

  const screen = useMemo(() => {
    const shared = { selected, detail };
    switch (active) {
      case "overview":
        return (
          <OverviewScreen
            {...shared}
            profile={product.profile}
            places={product.places}
            reports={product.reports}
            schoolAlerts={schoolAlerts}
            onNavigate={navigate}
            onDetails={() => setCityOpen(true)}
            onSave={saveCurrentPlace}
            onAlert={openAlert}
            onCopilot={() => navigate("copilot")}
            onExposureReduction={(pct) =>
              setExposureReductions((prev) => [...prev, pct])
            }
          />
        );
      case "map":
        return (
          <MapScreen
            apiBaseUrl={API_BASE_URL}
            world={world}
            selected={selected}
            layer={mapLayer}
            timeOffset={mapTime}
            onLayer={setMapLayer}
            onTime={setMapTime}
            onSelect={selectStation}
            onSelectPlace={selectGlobalPlace}
            onDetails={(station) => {
              selectStation(station);
              setCityOpen(true);
            }}
            onSave={saveCurrentPlace}
            onForecast={() => navigate("forecast")}
            onCopilot={() => navigate("copilot")}
            onAlert={openAlert}
            onRoute={() => navigate("routes")}
            impact={mapImpact}
          />
        );
      case "forecast":
        return (
          <ForecastScreen
            {...shared}
            onAlert={openAlert}
            onRoute={() => navigate("routes")}
          />
        );
      case "routes":
        return (
          <RoutesScreen
            apiBaseUrl={API_BASE_URL}
            selected={selected}
            routes={routes}
            loading={routeLoading}
            error={routeError}
            mode={routeMode}
            onMode={setRouteMode}
            onPlan={planRoutes}
            onSave={(route) =>
              requireAccount(() =>
                notify(`${route.label} route saved to this profile.`),
              )
            }
            onAlert={openAlert}
          />
        );
      case "copilot":
        return (
          <CopilotScreen
            apiBaseUrl={API_BASE_URL}
            selected={selected}
            profile={product.profile}
            onNavigate={navigate}
            notify={notify}
          />
        );
      case "community":
        return (
          <CommunityScreen
            reports={product.reports}
            city={selected.city ?? selected.name}
            canPost={Boolean(session)}
            onCreate={openReport}
            onVote={voteReport}
            onViewImpact={(report) => {
              setMapImpact(report.impact ?? null);
              selectStation({
                ...selected,
                id: -Math.abs(Number(report.id.replace(/\D/g, "").slice(-6)) || Date.now()),
                name: report.category,
                city: report.city,
                latitude: report.latitude,
                longitude: report.longitude,
              });
              navigate("map");
              notify("Showing the predicted impact area on the map.");
            }}
            onFindSaferRoute={() => {
              navigate("routes");
              notify("Plan a route that avoids the incident zone.");
            }}
            onNotifySchool={(report) => notifySchoolForReport(report)}
          />
        );
      case "analytics":
        return (
          <AnalyticsScreen
            selected={selected}
            history={history}
            loading={historyLoading}
            onReload={loadHistory}
            world={world}
            apiBaseUrl={API_BASE_URL}
            exposureReductions={exposureReductions}
            reports={product.reports}
            plan={product.profile.plan}
          />
        );
      case "school":
        return (
          <SchoolScreen
            {...shared}
            followed={product.followedSchools.includes(selectedSchoolKey)}
            onFollow={() =>
              requireAccount(() => {
                const followed =
                  product.followedSchools.includes(selectedSchoolKey);
                updateProduct({
                  ...product,
                  followedSchools: followed
                    ? product.followedSchools.filter(
                        (item) => item !== selectedSchoolKey,
                      )
                    : [...product.followedSchools, selectedSchoolKey],
                });
                notify(
                  followed
                    ? "School follow removed."
                    : "School is now followed.",
                );
              })
            }
            onAlert={openAlert}
            reports={product.reports}
            schools={schools}
            schoolStatuses={schoolStatuses}
            followedSchoolKeys={product.followedSchools}
            notifications={schoolNotifications}
            onToggleFollowSchool={toggleFollowSchool}
            onNotifySchool={notifySchool}
          />
        );
      case "saved":
        return (
          <SavedPlacesScreen
            places={product.places}
            selected={selected}
            canEdit={Boolean(session)}
            onAdd={saveCurrentPlace}
            onDelete={(id) =>
              requireAccount(() =>
                updateProduct({
                  ...product,
                  places: product.places.filter((place) => place.id !== id),
                  alerts: product.alerts.filter(
                    (alert) => alert.placeId !== id,
                  ),
                }),
              )
            }
            onOpen={(place) => {
              setSelected({
                ...selected,
                id: Number(place.id.replace(/\D/g, "").slice(-6)) || Date.now(),
                name: place.name,
                city: place.city,
                country: place.country,
                district: place.country,
                latitude: place.latitude,
                longitude: place.longitude,
                aqi: place.aqi,
                pm25: place.pm25,
                trend: 0,
                source: "Saved snapshot",
              });
              navigate("overview");
            }}
          />
        );
      case "alerts":
        return (
          <AlertsScreen
            alerts={product.alerts}
            places={product.places}
            canEdit={Boolean(session)}
            onCreate={openAlert}
            onToggle={(id) =>
              requireAccount(() =>
                updateProduct({
                  ...product,
                  alerts: product.alerts.map((alert) =>
                    alert.id === id
                      ? { ...alert, enabled: !alert.enabled }
                      : alert,
                  ),
                }),
              )
            }
            onDelete={(id) =>
              requireAccount(() =>
                updateProduct({
                  ...product,
                  alerts: product.alerts.filter((alert) => alert.id !== id),
                }),
              )
            }
          />
        );
      case "profile":
        return (
          <ProfileScreen
            session={session}
            profile={product.profile}
            onProfile={(profile) => updateProduct({ ...product, profile })}
            onAuth={() => setAuthOpen(true)}
            onSignOut={() =>
              signOutUser().catch((error) => notify(error.message))
            }
            onNavigate={navigate}
          />
        );
    }
  }, [
    active,
    selected,
    detail,
    product,
    session,
    world,
    mapLayer,
    mapTime,
    mapImpact,
    schools,
    schoolStatuses,
    schoolNotifications,
    schoolAlerts,
    exposureReductions,
    routes,
    routeLoading,
    routeError,
    routeMode,
    history,
    historyLoading,
  ]);

  if (!bodyFontsLoaded || !displayFontsLoaded)
    return (
      <SafeAreaView style={styles.loading}>
        <ActivityIndicator size="large" color={colors.blue} />
        <Text style={styles.loadingText}>Preparing Mitair…</Text>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.shell}>
        {desktop ? (
          <DesktopNav
            active={active}
            onNavigate={navigate}
          />
        ) : null}
        <View style={styles.main}>
          <TopBar
            selected={selected}
            profile={product.profile}
            world={world}
            compact={!desktop}
            onSelect={(station) => {
              selectStation(station);
              navigate("overview");
            }}
            onLocation={() => locateMe()}
            onProfile={() => navigate("profile")}
            onAlerts={() => navigate("alerts")}
          />
          {offline ? (
            <View style={styles.offlineBanner}>
              <Icon name="warning" size={17} color={colors.sensitive} />
              <Text style={styles.offlineText}>
                You’re offline or the provider is unavailable. Showing the last
                bundled global snapshot.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => loadWorld(true)}
              >
                <Text style={styles.offlineAction}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
          <ScrollView
            ref={contentRef}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => loadWorld(true)}
                tintColor={colors.blue}
              />
            }
            contentContainerStyle={[
              styles.content,
              desktop && styles.contentDesktop,
            ]}
          >
            {loading ? (
              <View style={styles.skeletonRow}>
                <View style={styles.skeletonMain} />
                <View style={styles.skeletonSide} />
              </View>
            ) : (
              screen
            )}
            <View style={styles.footer}>
              <Brand />
              <Text style={styles.footerText}>
                Mitair turns environmental data into daily decisions.
                Guidance is not medical diagnosis.
              </Text>
            </View>
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Report pollution"
            style={[styles.reportFab, !desktop && styles.reportFabMobile]}
            onPress={openReport}
          >
            <Icon name="plus" color="#FFFFFF" />
            <Text style={styles.reportFabText}>Report</Text>
          </Pressable>
          {!desktop ? (
            <MobileNav active={active} onNavigate={navigate} />
          ) : null}
        </View>
      </View>
      {toast ? (
        <View
          accessibilityRole="alert"
          style={[styles.toast, !desktop && styles.toastMobile]}
        >
          <Icon name="check" size={18} color="#FFFFFF" />
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
      <CityDetailModal
        visible={cityOpen}
        selected={selected}
        detail={detail}
        onClose={() => setCityOpen(false)}
        onSave={saveCurrentPlace}
        onForecast={() => {
          setCityOpen(false);
          navigate("forecast");
        }}
        onCopilot={() => {
          setCityOpen(false);
          navigate("copilot");
        }}
      />
      <ReportModal
        visible={reportOpen}
        city={selected.city ?? selected.name}
        latitude={selected.latitude}
        longitude={selected.longitude}
        author={product.profile.name}
        onClose={() => setReportOpen(false)}
        onSubmit={submitReport}
      />
      <AlertModal
        visible={alertOpen}
        places={product.places}
        selected={selected}
        onClose={() => setAlertOpen(false)}
        onSubmit={submitAlert}
      />
      <AuthModal
        visible={authOpen}
        configured={SUPABASE_IS_CONFIGURED}
        busy={authBusy}
        error={authError}
        onClose={() => setAuthOpen(false)}
        onGoogle={handleGoogle}
        onEmail={handleEmailAuth}
      />
      <Onboarding
        visible={onboardingOpen}
        initialName={
          product.profile.name === "Explorer" ? "" : product.profile.name
        }
        onFinish={async (name, healthTags) => {
          updateProduct({
            ...product,
            profile: { ...product.profile, name, healthTags },
          });
          setOnboardingOpen(false);
        }}
        onGoogle={async (name, healthTags) => {
          updateProduct({
            ...product,
            profile: { ...product.profile, name, healthTags },
          });
          if (SUPABASE_IS_CONFIGURED) await signInWithGoogle(name);
          else setAuthOpen(true);
          setOnboardingOpen(false);
        }}
        onEmail={async (name, healthTags) => {
          updateProduct({
            ...product,
            profile: { ...product.profile, name, healthTags },
          });
          setOnboardingOpen(false);
          setAuthOpen(true);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: colors.canvas,
  },
  loadingText: { fontFamily: fonts.bold, color: colors.muted, fontSize: 12 },
  shell: { flex: 1, flexDirection: "column" },
  main: { flex: 1, minWidth: 0 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandCompact: { justifyContent: "center" },
  brandMark: {
    width: 40,
    height: 40,
    borderRadius: 15,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  brandName: { fontFamily: fonts.display, color: colors.ink, fontSize: 19 },
  brandSub: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 7,
    letterSpacing: 1.1,
    marginTop: 1,
  },
  sideNav: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    backgroundColor: "#FBFCF8",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(16,44,61,.07)",
    paddingHorizontal: 24,
    paddingVertical: 10,
  },
  sideNavScroll: { flexGrow: 1, gap: 4, alignItems: "center" },
  navItem: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    borderRadius: 15,
  },
  navItemActive: { backgroundColor: "#DDEFEA" },
  navLabel: { fontFamily: fonts.medium, color: colors.muted, fontSize: 12 },
  navLabelActive: { fontFamily: fonts.bold, color: colors.blueDark },
  sideFooter: {
    backgroundColor: "#EAF5EA",
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  liveRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.good,
  },
  liveText: { fontFamily: fonts.bold, color: colors.ink, fontSize: 10 },
  sideFooterText: { display: "none" },
  topWrap: { zIndex: 10, backgroundColor: "transparent" },
  topBar: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(242,246,243,.94)",
  },
  locationButton: {
    minWidth: 210,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  locationButtonCompact: { minWidth: 0, flex: 1 },
  locationCopy: { flexShrink: 1 },
  locationAqi: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  locationAqiText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 13,
  },
  locationName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  locationMeta: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 8,
    marginTop: 2,
    maxWidth: 150,
  },
  globalSearch: {
    flex: 1,
    maxWidth: 560,
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 0,
    borderRadius: 18,
    paddingHorizontal: 13,
    backgroundColor: "#E6EEEA",
  },
  globalSearchInput: {
    flex: 1,
    height: 44,
    fontFamily: fonts.body,
    color: colors.ink,
    fontSize: 13,
    outlineStyle: "none",
  } as never,
  topActions: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  topIconButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: "#E6EEEA",
    alignItems: "center",
    justifyContent: "center",
  },
  topAvatar: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  topAvatarText: { fontFamily: fonts.display, color: "#FFFFFF", fontSize: 12 },
  globalResults: {
    position: "absolute",
    top: 66,
    left: "28%",
    right: "16%",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 15,
    paddingHorizontal: 12,
    shadowColor: colors.ink,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  globalResult: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  globalResultName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  globalResultCountry: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 8,
  },
  globalResultAqi: {
    minWidth: 38,
    borderRadius: 10,
    paddingVertical: 5,
    alignItems: "center",
  },
  globalResultAqiText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 10,
  },
  offlineBanner: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FFF7E9",
    paddingHorizontal: 14,
  },
  offlineText: { fontFamily: fonts.body, color: colors.text, fontSize: 10 },
  offlineAction: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 10,
  },
  content: {
    width: "100%",
    maxWidth: 1280,
    alignSelf: "center",
    padding: 14,
    paddingBottom: 120,
  },
  contentDesktop: { paddingHorizontal: 32, paddingTop: 22, paddingBottom: 60 },
  skeletonRow: { flexDirection: "row", gap: 16 },
  skeletonMain: {
    flex: 2,
    height: 420,
    borderRadius: 24,
    backgroundColor: colors.line,
  },
  skeletonSide: {
    flex: 1,
    height: 420,
    borderRadius: 24,
    backgroundColor: "#E7EEF0",
  },
  bottomNav: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 7,
    height: 70,
    borderRadius: 22,
    backgroundColor: "rgba(251,252,248,.96)",
    borderWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 5,
    shadowColor: colors.ink,
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 7 },
  },
  bottomItem: { flex: 1, alignItems: "center", justifyContent: "center" },
  bottomIcon: {
    width: 36,
    height: 30,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomIconActive: { backgroundColor: "#DDEFEA" },
  bottomLabel: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 8,
    marginTop: 2,
  },
  bottomLabelActive: { fontFamily: fonts.bold, color: colors.blueDark },
  reportFab: {
    position: "absolute",
    right: 22,
    bottom: 22,
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: colors.unhealthy,
    borderRadius: 18,
    paddingHorizontal: 16,
    shadowColor: colors.ink,
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
  },
  reportFabMobile: { bottom: 87, right: 15 },
  reportFabText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 12 },
  toast: {
    position: "absolute",
    left: "50%",
    bottom: 24,
    width: 460,
    maxWidth: "88%",
    transform: [{ translateX: -230 }],
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: colors.ink,
    borderRadius: 15,
    padding: 14,
    shadowColor: colors.ink,
    shadowOpacity: 0.2,
    shadowRadius: 16,
  },
  toastMobile: {
    left: 16,
    right: 16,
    bottom: 166,
    width: "auto",
    transform: [],
  },
  toastText: {
    flex: 1,
    fontFamily: fonts.medium,
    color: "#FFFFFF",
    fontSize: 11,
    lineHeight: 16,
  },
  footer: {
    alignItems: "center",
    gap: 9,
    marginTop: 28,
    paddingTop: 24,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerText: {
    fontFamily: fonts.body,
    color: colors.soft,
    fontSize: 9,
    textAlign: "center",
  },
});
