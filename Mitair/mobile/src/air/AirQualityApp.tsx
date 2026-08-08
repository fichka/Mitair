import { DMSans_400Regular, DMSans_500Medium, DMSans_700Bold, useFonts as useBodyFonts } from "@expo-google-fonts/dm-sans";
import { SpaceGrotesk_500Medium, SpaceGrotesk_700Bold, useFonts as useDisplayFonts } from "@expo-google-fonts/space-grotesk";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import * as HeroOutline from "react-native-heroicons/outline";
import type { Session } from "@supabase/supabase-js";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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
import Svg, { Circle as SvgCircle } from "react-native-svg";

import { displayNameForUser, getInitialSession, setUserDisplayName, signInWithEmail, signInWithGoogle, signOutUser, signUpWithEmail, supabase } from "../auth";
import { API_BASE_URL, SUPABASE_IS_CONFIGURED } from "../config";
import { AirMap } from "./AirMap";
import { askAirAssistant, fetchAirQualityOverview, fetchCityDetail, fetchWorldOverview } from "./api";
import { demoOverview, demoWorldOverview, newsItems } from "./data";
import type { MapLayer } from "./mapHtml";
import { loadOnboardingProfile, Onboarding, saveOnboardingProfile } from "./Onboarding";
import type { AirQualityOverview, CityDetail, Station, WorldOverview } from "./types";

type AirTab = "home" | "map" | "exposure" | "explore";

const colors = {
  ink: "#17324A",
  text: "#243E54",
  muted: "#6C8191",
  soft: "#93A7B3",
  blue: "#2D96D5",
  blueDark: "#1679B4",
  sky: "#EAF6FC",
  canvas: "#F4F8FA",
  card: "#FFFFFF",
  line: "#DFE8ED",
  good: "#77CA4F",
  moderate: "#F6C445",
  sensitive: "#F59A42",
  unhealthy: "#EF6B68",
};

const bodyFont = { regular: "DMSans_400Regular", medium: "DMSans_500Medium", bold: "DMSans_700Bold" };
const displayFont = { medium: "SpaceGrotesk_500Medium", bold: "SpaceGrotesk_700Bold" };

type IconName =
  | "home" | "map" | "exposure" | "explore" | "location" | "bell" | "chevron"
  | "sparkles" | "wind" | "droplet" | "temperature" | "clock" | "user" | "close"
  | "send" | "search" | "layers" | "shield" | "heart" | "arrow" | "logout" | "microphone" | "stop";

type HeroIcon = ComponentType<{ color?: string; size?: number; strokeWidth?: number }>;
const outlineIcons = HeroOutline as unknown as Record<string, HeroIcon | undefined>;
const iconMap: Record<IconName, HeroIcon | undefined> = {
  home: outlineIcons.HomeIcon,
  map: outlineIcons.MapIcon,
  exposure: outlineIcons.ChartBarIcon,
  explore: outlineIcons.GlobeAltIcon,
  location: outlineIcons.MapPinIcon,
  bell: outlineIcons.BellIcon,
  chevron: outlineIcons.ChevronRightIcon,
  sparkles: outlineIcons.SparklesIcon,
  wind: outlineIcons.WindIcon,
  droplet: outlineIcons.BeakerIcon,
  temperature: outlineIcons.SunIcon,
  clock: outlineIcons.ClockIcon,
  user: outlineIcons.UserCircleIcon,
  close: outlineIcons.XMarkIcon,
  send: outlineIcons.PaperAirplaneIcon,
  search: outlineIcons.MagnifyingGlassIcon,
  layers: outlineIcons.Squares2X2Icon,
  shield: outlineIcons.ShieldCheckIcon,
  heart: outlineIcons.HeartIcon,
  arrow: outlineIcons.ArrowTrendingUpIcon,
  logout: outlineIcons.ArrowRightOnRectangleIcon,
  microphone: outlineIcons.MicrophoneIcon,
  stop: outlineIcons.StopIcon,
};

function Icon({ name, size = 21, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  const Component = iconMap[name] ?? outlineIcons.SparklesIcon;
  return Component ? <Component size={size} color={color} strokeWidth={2} /> : null;
}

function aqiColor(aqi: number): string {
  if (aqi <= 50) return colors.good;
  if (aqi <= 100) return colors.moderate;
  if (aqi <= 150) return colors.sensitive;
  return colors.unhealthy;
}

function aqiLabel(aqi: number): string {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Sensitive groups";
  return "Unhealthy";
}

function formatHour(value: string): string {
  return new Intl.DateTimeFormat("en", { hour: "numeric", hour12: true, timeZone: "Asia/Almaty" }).format(new Date(value));
}

function Surface({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.surface, style]}>{children}</View>;
}

function SectionHeader({ eyebrow, title, action, onPress }: { eyebrow?: string; title: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleWrap}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action ? (
        <Pressable onPress={onPress} accessibilityRole="button" style={styles.textButton}>
          <Text style={styles.textButtonLabel}>{action}</Text><Icon name="chevron" size={15} color={colors.blueDark} />
        </Pressable>
      ) : null}
    </View>
  );
}

function AqiDial({ aqi, size = 154 }: { aqi: number; size?: number }) {
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(aqi / 200, 1);
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} viewBox="0 0 154 154" style={StyleSheet.absoluteFill}>
        <SvgCircle cx="77" cy="77" r={radius} stroke="rgba(255,255,255,0.38)" strokeWidth="12" fill="none" />
        <SvgCircle
          cx="77" cy="77" r={radius} stroke="#FFFFFF" strokeWidth="12" fill="none"
          strokeLinecap="round" strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - progress)} transform="rotate(-90 77 77)"
        />
      </Svg>
      <Text style={styles.dialNumber}>{aqi}</Text>
      <Text style={styles.dialUnit}>US AQI</Text>
    </View>
  );
}

function TopBar({ overview, onProfile, onLocation }: { overview: AirQualityOverview; onProfile: () => void; onLocation: () => void }) {
  return (
    <View style={styles.topBar}>
      <Pressable accessibilityRole="button" style={styles.locationButton} onPress={onLocation}>
        <View style={styles.locationIcon}><Icon name="location" size={17} color={colors.blueDark} /></View>
        <View>
          <Text style={styles.locationName}>{overview.location.name}</Text>
          <Text style={styles.locationSub}>{overview.current.name} · live station</Text>
        </View>
        <Icon name="chevron" size={16} color={colors.muted} />
      </Pressable>
      <View style={styles.topActions}>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={styles.roundButton}><Icon name="bell" size={20} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" style={styles.avatar} onPress={onProfile}><Text style={styles.avatarText}>ET</Text></Pressable>
      </View>
    </View>
  );
}

function ForecastRibbon({ overview }: { overview: AirQualityOverview }) {
  return (
    <Surface style={styles.ribbonCard}>
      <SectionHeader eyebrow="NEXT 24 HOURS" title="Your clean-air window" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.ribbonScroll}>
        {overview.hourly.map((item, index) => {
          const height = 24 + Math.min(item.aqi, 110) * 0.38;
          return (
            <View key={item.time} style={styles.forecastHour}>
              <Text style={[styles.forecastTime, index === 0 && styles.forecastTimeNow]}>{index === 0 ? "Now" : formatHour(item.time)}</Text>
              <View style={styles.forecastTrack}>
                <View style={[styles.forecastBar, { height, backgroundColor: aqiColor(item.aqi) }]} />
              </View>
              <Text style={styles.forecastAqi}>{item.aqi}</Text>
              <Text style={styles.forecastTemp}>{item.temperature}°</Text>
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.ribbonNote}>
        <View style={[styles.statusDot, { backgroundColor: colors.good }]} />
        <Text style={styles.ribbonNoteText}>Best outdoor conditions expected between 6–10 AM</Text>
      </View>
    </Surface>
  );
}

function ModelForecast({ overview }: { overview: AirQualityOverview }) {
  const horizons = [
    ["1 hour", overview.model_forecast.h1], ["6 hours", overview.model_forecast.h6],
    ["12 hours", overview.model_forecast.h12], ["24 hours", overview.model_forecast.h24],
  ] as const;
  return (
    <Surface>
      <SectionHeader eyebrow="MITAIR MODEL" title="PM2.5 forecast" />
      <View style={styles.modelGrid}>
        {horizons.map(([label, value]) => (
          <View key={label} style={styles.modelCell}>
            <Text style={styles.modelLabel}>{label}</Text>
            <Text style={styles.modelValue}>{value.toFixed(1)}</Text>
            <Text style={styles.modelUnit}>µg/m³</Text>
          </View>
        ))}
      </View>
      <View style={styles.modelFooter}>
        <Icon name="sparkles" size={17} color={colors.blueDark} />
        <Text style={styles.modelFooterText}>Residual LightGBM · refreshed hourly · 1/6/12/24h direct models</Text>
      </View>
    </Surface>
  );
}

function HomeScreen({ overview, world, desktop, onMap }: { overview: AirQualityOverview; world: WorldOverview; desktop: boolean; onMap: () => void }) {
  return (
    <View style={styles.screenGap}>
      <LinearGradient colors={["#5CB1DF", "#2C8AC4"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.heroCard, !desktop && styles.heroCardMobile]}>
        <View style={[styles.heroCopy, !desktop && styles.heroCopyMobile]}>
          <Text style={styles.heroEyebrow}>AIR AROUND YOU</Text>
          <Text style={styles.heroTitle}>Breathing looks{desktop ? " " : "\n"}comfortable now.</Text>
          <Text style={styles.heroBody}>Air is moderate. Sensitive people can enjoy normal plans and watch for symptoms near busy roads.</Text>
          <View style={styles.heroPill}><View style={[styles.statusDot, { backgroundColor: "white" }]} /><Text style={styles.heroPillText}>Updated just now</Text></View>
        </View>
        <AqiDial aqi={overview.current.aqi} />
      </LinearGradient>

      <View style={[styles.metricStrip, desktop && styles.metricStripDesktop]}>
        <View style={styles.metric}><Icon name="temperature" color={colors.sensitive} /><Text style={styles.metricValue}>{overview.current.temperature}°</Text><Text style={styles.metricLabel}>Temperature</Text></View>
        <View style={styles.metricDivider} />
        <View style={styles.metric}><Icon name="droplet" color={colors.blue} /><Text style={styles.metricValue}>{overview.current.humidity}%</Text><Text style={styles.metricLabel}>Humidity</Text></View>
        <View style={styles.metricDivider} />
        <View style={styles.metric}><Icon name="wind" color={colors.good} /><Text style={styles.metricValue}>{overview.current.wind_kph}</Text><Text style={styles.metricLabel}>km/h wind</Text></View>
      </View>

      <ForecastRibbon overview={overview} />
      <View style={[styles.twoColumns, desktop && styles.twoColumnsDesktop]}>
        <View style={styles.column}><ModelForecast overview={overview} /></View>
        <View style={styles.column}>
          <Surface>
            <SectionHeader eyebrow="HEALTH NOTE" title="Make today easier" />
            <View style={styles.adviceRow}>
              <View style={styles.adviceIcon}><Icon name="heart" color={colors.blueDark} /></View>
              <View style={styles.flex}><Text style={styles.adviceTitle}>Choose your route, not just your time</Text><Text style={styles.adviceBody}>Side streets can reduce traffic exposure even when the city-wide AQI looks comfortable.</Text></View>
            </View>
            <Pressable style={styles.primarySoftButton}><Text style={styles.primarySoftButtonText}>Build an outdoor plan</Text><Icon name="chevron" size={16} color={colors.blueDark} /></Pressable>
          </Surface>
        </View>
      </View>
      <Surface>
        <SectionHeader eyebrow="GLOBAL NETWORK" title="Air around the world" action="Open map" onPress={onMap} />
        <AirMap stations={world.points} onSelect={() => onMap()} compact />
      </Surface>
    </View>
  );
}

function MapScreen({ world, selected, desktop, onSelect, onDetails }: { world: WorldOverview; selected: Station; desktop: boolean; onSelect: (station: Station) => void; onDetails: (station: Station) => void }) {
  const [layer, setLayer] = useState<MapLayer>("aqi");
  const [search, setSearch] = useState("");
  const filtered = search.trim() ? world.points.filter((point) => `${point.name} ${point.country}`.toLowerCase().includes(search.trim().toLowerCase())) : world.points;
  const layers: Array<{ key: MapLayer; label: string }> = [{ key: "aqi", label: "AQI" }, { key: "temperature", label: "Temperature" }, { key: "wind", label: "Wind" }, { key: "precipitation", label: "Rain" }];
  return (
    <View style={styles.screenGap}>
      <View style={styles.pageIntro}><Text style={styles.pageTitle}>World air map</Text><Text style={styles.pageBody}>{world.is_live ? "Live" : "Fallback"} air quality and weather across {world.points.length} global city nodes. OpenAQ station ingestion can be enabled on the backend.</Text></View>
      <View style={styles.mapSearch}><Icon name="search" size={18} color={colors.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search city or country" placeholderTextColor={colors.soft} style={styles.mapSearchInput} /></View>
      {search.trim() ? <View style={styles.searchResults}>{filtered.slice(0, 6).map((point) => <Pressable key={point.id} style={styles.searchResult} onPress={() => { onSelect(point); setSearch(""); }}><View><Text style={styles.stationRowName}>{point.name}</Text><Text style={styles.stationRowMeta}>{point.country}</Text></View><View style={[styles.aqiChip, { backgroundColor: aqiColor(point.aqi) }]}><Text style={styles.aqiChipText}>{point.aqi}</Text></View></Pressable>)}</View> : null}
      <View style={styles.layerTabs}>{layers.map((item) => <Pressable key={item.key} onPress={() => setLayer(item.key)} style={[styles.layerTab, layer === item.key && styles.layerTabActive]}><Text style={[styles.layerTabText, layer === item.key && styles.layerTabTextActive]}>{item.label}</Text></Pressable>)}</View>
      <View style={[styles.mapLayout, desktop && styles.mapLayoutDesktop]}>
        <View style={styles.mapColumn}>
          <AirMap stations={world.points} selectedId={selected.id} onSelect={onSelect} onDetails={onDetails} layer={layer} />
        </View>
        <View style={styles.stationPanel}>
          <Surface>
            <View style={styles.stationHeader}><View style={styles.flex}><Text style={styles.eyebrow}>SELECTED CITY</Text><Text style={styles.stationName}>{selected.name}</Text><Text style={styles.stationDistrict}>{selected.country}</Text></View><View style={[styles.aqiBadgeLarge, { backgroundColor: aqiColor(selected.aqi) }]}><Text style={styles.aqiBadgeNumber}>{selected.aqi}</Text><Text style={styles.aqiBadgeUnit}>AQI</Text></View></View>
            <View style={styles.stationStats}><View><Text style={styles.stationStatValue}>{selected.pm25}</Text><Text style={styles.stationStatLabel}>PM2.5 µg/m³</Text></View><View><Text style={styles.stationStatValue}>{Math.round(selected.temperature ?? 0)}°</Text><Text style={styles.stationStatLabel}>temperature</Text></View><View><Text style={styles.stationStatValue}>{Math.round(selected.wind_kph ?? 0)}</Text><Text style={styles.stationStatLabel}>km/h wind</Text></View></View>
            <View style={[styles.conditionPill, { backgroundColor: `${aqiColor(selected.aqi)}2B` }]}><View style={[styles.statusDot, { backgroundColor: aqiColor(selected.aqi) }]} /><Text style={styles.conditionText}>{aqiLabel(selected.aqi)} · world rank #{selected.rank ?? "—"}</Text></View>
            <Pressable style={styles.cityDetailsButton} onPress={() => onDetails(selected)}><Text style={styles.cityDetailsButtonText}>View city details</Text><Icon name="chevron" size={17} color="white" /></Pressable>
          </Surface>
          <Surface>
            <SectionHeader title="Global ranking" />
            {world.ranking.slice(0, 7).map((station) => <Pressable key={station.id} onPress={() => onSelect(station)} style={styles.stationRow}><View><Text style={styles.stationRowName}>#{station.rank} · {station.name}</Text><Text style={styles.stationRowMeta}>{station.country}</Text></View><View style={[styles.aqiChip, { backgroundColor: aqiColor(station.aqi) }]}><Text style={styles.aqiChipText}>{station.aqi}</Text></View></Pressable>)}
          </Surface>
        </View>
      </View>
    </View>
  );
}

function ExposureRing({ value }: { value: number }) {
  const segments = Array.from({ length: 24 });
  return (
    <View style={styles.exposureRing}>
      {segments.map((_, index) => <View key={index} style={[styles.exposureTick, { transform: [{ rotate: `${index * 15}deg` }, { translateY: -89 }], backgroundColor: index < value ? (index < 14 ? colors.good : colors.moderate) : colors.line }]} />)}
      <View style={styles.exposureCore}><Text style={styles.exposureNumber}>{value}</Text><Text style={styles.exposureUnit}>clean hours</Text></View>
    </View>
  );
}

function ExposureScreen({ overview, desktop }: { overview: AirQualityOverview; desktop: boolean }) {
  return (
    <View style={styles.screenGap}>
      <View style={styles.pageIntro}><Text style={styles.pageTitle}>Today’s exposure</Text><Text style={styles.pageBody}>A personal view of when and where your air is easiest to breathe.</Text></View>
      <View style={[styles.twoColumns, desktop && styles.twoColumnsDesktop]}>
        <View style={styles.column}><Surface style={styles.exposureCard}><View style={styles.segmented}><Text style={[styles.segment, styles.segmentActive]}>All</Text><Text style={styles.segment}>Home</Text><Text style={styles.segment}>Work</Text><Text style={styles.segment}>Outdoor</Text></View><ExposureRing value={16} /><Text style={styles.exposureSummary}>Two thirds of today is forecast to stay comfortable.</Text></Surface></View>
        <View style={[styles.column, styles.screenGap]}>
          <Surface><SectionHeader eyebrow="YOUR PLACES" title="Where you breathe" /><View style={styles.placeCard}><View style={[styles.placeAccent, { backgroundColor: colors.good }]} /><View style={styles.flex}><Text style={styles.placeName}>Home · Almaly</Text><Text style={styles.placeMeta}>AQI {overview.current.aqi} · moderate</Text></View><Icon name="chevron" size={17} color={colors.muted} /></View><View style={styles.placeCard}><View style={[styles.placeAccent, { backgroundColor: colors.moderate }]} /><View style={styles.flex}><Text style={styles.placeName}>Work · Bostandyk</Text><Text style={styles.placeMeta}>AQI 44 · good</Text></View><Icon name="chevron" size={17} color={colors.muted} /></View><Pressable style={styles.addPlace}><Text style={styles.addPlaceText}>+ Add a place</Text></Pressable></Surface>
          <Surface><SectionHeader eyebrow="PROTECTION" title="What helps today" /><View style={styles.protectionRow}><View style={styles.protectionIcon}><Icon name="shield" color={colors.good} /></View><View style={styles.flex}><Text style={styles.adviceTitle}>No special protection needed</Text><Text style={styles.adviceBody}>Ventilate your home before traffic builds. Sensitive people can keep an N95 nearby for long trips.</Text></View></View></Surface>
        </View>
      </View>
    </View>
  );
}

function ExploreScreen({ world, desktop, onDetails }: { world: WorldOverview; desktop: boolean; onDetails: (station: Station) => void }) {
  const [exploreTab, setExploreTab] = useState<"ranking" | "news" | "resources">("ranking");
  return (
    <View style={styles.screenGap}>
      <View style={styles.pageIntro}><Text style={styles.pageTitle}>Explore the air</Text><Text style={styles.pageBody}>Compare cities, understand the science and make practical choices.</Text></View>
      <View style={styles.exploreTabs}>{(["ranking", "news", "resources"] as const).map((item) => <Pressable key={item} onPress={() => setExploreTab(item)} style={[styles.exploreTab, exploreTab === item && styles.exploreTabActive]}><Text style={[styles.exploreTabText, exploreTab === item && styles.exploreTabTextActive]}>{item[0].toUpperCase() + item.slice(1)}</Text></Pressable>)}</View>
      {exploreTab === "ranking" ? <Surface><SectionHeader eyebrow="LIVE WORLD RANKING" title="Air quality right now" /><View style={[styles.rankingHeader, desktop && styles.rankingHeaderDesktop]}><Text style={styles.rankingHeaderText}>#</Text><Text style={[styles.rankingHeaderText, styles.flex]}>MAJOR CITIES</Text><Text style={styles.rankingHeaderText}>US AQI</Text></View>{world.ranking.map((item) => <Pressable key={item.slug ?? item.name} onPress={() => onDetails(item)} style={styles.rankingRow}><Text style={styles.rankingRank}>{item.rank}</Text><View style={styles.flex}><Text style={styles.rankingCity}>{item.name}</Text><Text style={styles.rankingCountry}>{item.country}</Text></View><View style={[styles.rankingAqi, { backgroundColor: aqiColor(item.aqi) }]}><Text style={styles.rankingAqiText}>{item.aqi}</Text></View></Pressable>)}</Surface> : null}
      {exploreTab === "news" ? <View style={[styles.cardGrid, desktop && styles.cardGridDesktop]}>{newsItems.map((item) => <Surface key={item.title} style={styles.newsCard}><View style={[styles.newsVisual, { backgroundColor: item.color }]}><Icon name="arrow" size={34} color={colors.ink} /></View><Text style={styles.newsTag}>{item.tag}</Text><Text style={styles.newsTitle}>{item.title}</Text><Text style={styles.newsSummary}>{item.summary}</Text><Text style={styles.readMore}>Read story →</Text></Surface>)}</View> : null}
      {exploreTab === "resources" ? <View style={[styles.cardGrid, desktop && styles.cardGridDesktop]}>{[
        ["AQI basics", "Learn what each color and number means for your health."],
        ["PM2.5 explained", "Why particles smaller than 2.5 microns matter."],
        ["Model transparency", "See validation dates, MAE and the four direct forecast horizons."],
        ["For schools", "Plan safer arrival, sports and ventilation windows."],
      ].map(([title, body]) => <Surface key={title} style={styles.resourceCard}><View style={styles.resourceIcon}><Icon name="sparkles" color={colors.blueDark} /></View><Text style={styles.newsTitle}>{title}</Text><Text style={styles.newsSummary}>{body}</Text><Text style={styles.readMore}>Open guide →</Text></Surface>)}</View> : null}
    </View>
  );
}

function CityDetailModal({ visible, station, detail, loading, onClose }: { visible: boolean; station: Station | null; detail: CityDetail | null; loading: boolean; onClose: () => void }) {
  if (!station) return null;
  const forecast = detail?.forecast ?? { h1: station.pm25, h6: station.pm25, h12: station.pm25, h24: station.pm25 };
  const weather = detail?.weather ?? {};
  const pollutants = detail?.pollutants ?? {};
  const daily = detail?.daily ?? [];
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle={Platform.OS === "web" ? "pageSheet" : "fullScreen"}>
      <SafeAreaView style={styles.cityModalSafe}>
        <ScrollView contentContainerStyle={styles.cityModalContent}>
          <View style={styles.cityModalTop}><Pressable style={styles.roundButton} onPress={onClose}><Icon name="close" /></Pressable><View style={styles.cityLivePill}><View style={[styles.statusDot, { backgroundColor: colors.good }]} /><Text style={styles.cityLiveText}>{detail ? "Live providers" : "Loading live data"}</Text></View></View>
          <LinearGradient colors={["#B9DBEE", "#E7F4FA"]} style={styles.cityWeatherHero}>
            <Text style={styles.cityCountry}>{station.country}</Text><Text style={styles.cityHeroName}>{station.name}</Text><Text style={styles.cityHeroTemp}>{Math.round(Number(weather.temperature_2m ?? station.temperature ?? 0))}°</Text><Text style={styles.cityHeroWeather}>{station.weather_label ?? "Current conditions"} · feels like {Math.round(Number(weather.apparent_temperature ?? station.temperature ?? 0))}°</Text>
          </LinearGradient>
          {loading ? <ActivityIndicator color={colors.blue} style={{ marginVertical: 30 }} /> : null}
          <View style={styles.cityDetailGrid}>
            <Surface style={styles.cityAqiCard}><Text style={styles.eyebrow}>AIR QUALITY</Text><View style={styles.cityAqiLine}><Text style={styles.cityAqiNumber}>{station.aqi}</Text><View><Text style={styles.cityAqiLabel}>{aqiLabel(station.aqi)}</Text><Text style={styles.cityRank}>#{detail?.world_rank ?? station.rank ?? "—"} of {detail?.world_city_count ?? "—"} tracked world cities</Text></View></View><View style={styles.aqiScale}>{[colors.good, colors.moderate, colors.sensitive, colors.unhealthy, "#A85AB8"].map((color) => <View key={color} style={[styles.aqiScalePart, { backgroundColor: color }]} />)}</View><Text style={styles.cityCardBody}>Current conditions are sourced from global atmospheric data and refreshed regularly.</Text></Surface>
            <Surface style={styles.cityWeatherMetrics}><Text style={styles.eyebrow}>WEATHER NOW</Text><View style={styles.cityMetricRows}><View style={styles.cityMetric}><Text style={styles.cityMetricValue}>{Math.round(Number(weather.relative_humidity_2m ?? station.humidity ?? 0))}%</Text><Text style={styles.cityMetricLabel}>Humidity</Text></View><View style={styles.cityMetric}><Text style={styles.cityMetricValue}>{Math.round(Number(weather.wind_speed_10m ?? station.wind_kph ?? 0))}</Text><Text style={styles.cityMetricLabel}>km/h wind</Text></View><View style={styles.cityMetric}><Text style={styles.cityMetricValue}>{Number(weather.uv_index ?? 0).toFixed(1)}</Text><Text style={styles.cityMetricLabel}>UV index</Text></View></View></Surface>
          </View>
          <Surface><SectionHeader eyebrow="FORECAST" title="PM2.5 next 24 hours" /><View style={styles.detailForecastGrid}>{([1, 6, 12, 24] as const).map((hour) => <View key={hour} style={styles.detailForecastCell}><Text style={styles.modelLabel}>{hour}h</Text><Text style={styles.detailForecastValue}>{forecast[`h${hour}` as keyof typeof forecast].toFixed(1)}</Text><Text style={styles.modelUnit}>µg/m³</Text></View>)}</View><Text style={styles.forecastSource}>{detail?.forecast_source ?? "Loading forecast source"}</Text></Surface>
          <Surface><SectionHeader eyebrow="POLLUTANTS" title="What is in the air" /><View style={styles.pollutantGrid}>{[["PM2.5", pollutants.pm2_5 ?? station.pm25], ["PM10", pollutants.pm10 ?? 0], ["NO₂", pollutants.nitrogen_dioxide ?? 0], ["O₃", pollutants.ozone ?? 0]].map(([label, value]) => <View key={String(label)} style={styles.pollutantCell}><Text style={styles.pollutantValue}>{Number(value).toFixed(1)}</Text><Text style={styles.pollutantLabel}>{label} · µg/m³</Text></View>)}</View></Surface>
          {daily.length ? <Surface><SectionHeader eyebrow="7-DAY WEATHER" title="Plan the week" />{daily.map((day) => <View key={day.date} style={styles.dailyRow}><Text style={styles.dailyDay}>{new Intl.DateTimeFormat("en", { weekday: "short" }).format(new Date(`${day.date}T12:00:00`))}</Text><Text style={styles.dailyWeather}>{day.precipitation_probability > 45 ? "🌧" : day.weather_code <= 2 ? "☀️" : "☁️"}</Text><Text style={styles.dailyRain}>{Math.round(day.precipitation_probability)}%</Text><Text style={styles.dailyTemps}>{Math.round(day.temperature_min)}°  ·  {Math.round(day.temperature_max)}°</Text></View>)}</Surface> : null}
          <Text style={styles.cityDataSource}>Data: {station.source ?? "Open-Meteo CAMS"}. City rank compares the live global nodes currently tracked by Mitair.</Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const tabs: Array<{ key: AirTab; label: string; icon: IconName }> = [
  { key: "home", label: "My air", icon: "home" }, { key: "map", label: "Map", icon: "map" },
  { key: "exposure", label: "Exposure", icon: "exposure" }, { key: "explore", label: "Explore", icon: "explore" },
];

function Navigation({ active, onChange, desktop }: { active: AirTab; onChange: (tab: AirTab) => void; desktop: boolean }) {
  if (desktop) {
    return <View style={styles.sideNav}><View style={styles.brandMark}><Text style={styles.brandMarkText}>E</Text></View><View style={styles.brandCopy}><Text style={styles.brandName}>Mitair</Text><Text style={styles.brandSub}>AIR INTELLIGENCE</Text></View><View style={styles.sideNavItems}>{tabs.map((tab) => <Pressable key={tab.key} accessibilityRole="button" onPress={() => onChange(tab.key)} style={[styles.sideNavItem, active === tab.key && styles.sideNavItemActive]}><Icon name={tab.icon} color={active === tab.key ? colors.blueDark : colors.muted} /><Text style={[styles.sideNavLabel, active === tab.key && styles.sideNavLabelActive]}>{tab.label}</Text></Pressable>)}</View><View style={styles.sideNavFooter}><Text style={styles.sideNavFooterTitle}>Almaty model</Text><Text style={styles.sideNavFooterText}>4 horizons · live</Text><View style={styles.liveLine}><View style={[styles.statusDot, { backgroundColor: colors.good }]} /><Text style={styles.liveText}>Healthy</Text></View></View></View>;
  }
  return <View style={styles.bottomNav}>{tabs.map((tab) => <Pressable key={tab.key} accessibilityRole="button" onPress={() => onChange(tab.key)} style={styles.bottomNavItem}><View style={[styles.bottomNavIcon, active === tab.key && styles.bottomNavIconActive]}><Icon name={tab.icon} size={20} color={active === tab.key ? colors.blueDark : colors.muted} /></View><Text style={[styles.bottomNavLabel, active === tab.key && styles.bottomNavLabelActive]}>{tab.label}</Text></Pressable>)}</View>;
}

function AssistantModal({ visible, onClose, overview }: { visible: boolean; onClose: () => void; overview: AirQualityOverview }) {
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<Array<{ from: "guide" | "user"; text: string }>>([{ from: "guide", text: `${overview.location.name} is at AQI ${overview.current.aqi}. Ask me about exercise, children, masks or ventilation.` }]);
  const [sending, setSending] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  useSpeechRecognitionEvent("start", () => { setRecognizing(true); setVoiceError(""); });
  useSpeechRecognitionEvent("end", () => setRecognizing(false));
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript;
    if (transcript) setMessage(transcript);
  });
  useSpeechRecognitionEvent("error", (event) => { setRecognizing(false); if (event.error !== "aborted") setVoiceError(event.message || "Voice input is unavailable"); });
  const toggleVoice = async () => {
    if (recognizing) { ExpoSpeechRecognitionModule.stop(); return; }
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setVoiceError("Speech recognition is not available on this device or browser."); return; }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) { setVoiceError("Microphone permission is required for voice input."); return; }
    ExpoSpeechRecognitionModule.start({ lang: Intl.DateTimeFormat().resolvedOptions().locale || "en-US", interimResults: true, continuous: false, maxAlternatives: 1 });
  };
  const send = async (quick?: string) => {
    const value = (quick ?? message).trim(); if (!value || sending) return;
    setMessages((items) => [...items, { from: "user", text: value }]); setMessage(""); setSending(true);
    try { const answer = await askAirAssistant(API_BASE_URL, value, overview.current.aqi); setMessages((items) => [...items, { from: "guide", text: answer }]); }
    catch { setMessages((items) => [...items, { from: "guide", text: "Air is moderate. Normal plans are reasonable; use a quieter route and reduce exertion if symptoms appear." }]); }
    finally { setSending(false); }
  };
  return <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}><KeyboardAvoidingView style={styles.modalScrim} behavior={Platform.OS === "ios" ? "padding" : undefined}><Pressable style={styles.modalScrimPress} onPress={onClose} /><View style={styles.assistantSheet}><View style={styles.sheetHandle} /><View style={styles.assistantHeader}><View style={styles.assistantTitleRow}><View style={styles.assistantLogo}><Icon name="sparkles" size={20} color="white" /></View><View><Text style={styles.assistantTitle}>Air guide</Text><Text style={styles.assistantStatus}>{recognizing ? "Listening… speak naturally" : "Mitair guidance · text or voice"}</Text></View></View><Pressable style={styles.roundButton} onPress={onClose}><Icon name="close" /></Pressable></View><ScrollView style={styles.chatScroll} contentContainerStyle={styles.chatContent}>{messages.map((item, index) => <View key={`${item.from}-${index}`} style={[styles.bubble, item.from === "user" ? styles.userBubble : styles.guideBubble]}><Text style={[styles.bubbleText, item.from === "user" && styles.userBubbleText]}>{item.text}</Text></View>)}{sending ? <ActivityIndicator color={colors.blue} style={styles.chatSpinner} /> : null}</ScrollView><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>{["Safe to run?", "Children outside?", "Do I need a mask?"].map((prompt) => <Pressable key={prompt} style={styles.quickChip} onPress={() => send(prompt)}><Text style={styles.quickChipText}>{prompt}</Text></Pressable>)}</ScrollView>{voiceError ? <Text style={styles.voiceError}>{voiceError}</Text> : null}<View style={styles.chatInputRow}><TextInput value={message} onChangeText={setMessage} placeholder={recognizing ? "Listening…" : "Ask about today’s air…"} placeholderTextColor={colors.soft} style={styles.chatInput} onSubmitEditing={() => send()} returnKeyType="send" /><Pressable accessibilityRole="button" accessibilityLabel={recognizing ? "Stop voice input" : "Start voice input"} style={[styles.voiceButton, recognizing && styles.voiceButtonActive]} onPress={toggleVoice}><Icon name={recognizing ? "stop" : "microphone"} size={19} color={recognizing ? "white" : colors.blueDark} /></Pressable><Pressable style={styles.sendButton} onPress={() => send()}><Icon name="send" size={19} color="white" /></Pressable></View></View></KeyboardAvoidingView></Modal>;
}

function ProfileModal({ visible, onClose, session }: { visible: boolean; onClose: () => void; session: Session | null }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin"); const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async () => { setError(""); setBusy(true); try { if (mode === "signin") await signInWithEmail(email, password); else await signUpWithEmail(email, password, name); onClose(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Sign-in failed"); } finally { setBusy(false); } };
  return <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}><View style={styles.profileScrim}><Pressable style={styles.modalScrimPress} onPress={onClose} /><View style={styles.profileCard}><View style={styles.assistantHeader}><View><Text style={styles.eyebrow}>YOUR MITAIR</Text><Text style={styles.profileTitle}>{session ? displayNameForUser(session.user) : "Save your places"}</Text></View><Pressable style={styles.roundButton} onPress={onClose}><Icon name="close" /></Pressable></View>{session ? <View><View style={styles.profileIdentity}><View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{displayNameForUser(session.user).slice(0, 2).toUpperCase()}</Text></View><View><Text style={styles.placeName}>{displayNameForUser(session.user)}</Text><Text style={styles.placeMeta}>{session.user.email}</Text></View></View><View style={styles.settingsRow}><Text style={styles.settingsLabel}>Language</Text><Text style={styles.settingsValue}>English · EN</Text></View><View style={styles.settingsRow}><Text style={styles.settingsLabel}>Forecast notifications</Text><Text style={styles.settingsValue}>On</Text></View><Pressable style={styles.logoutButton} onPress={async () => { await signOutUser(); onClose(); }}><Icon name="logout" size={18} color={colors.unhealthy} /><Text style={styles.logoutText}>Sign out</Text></Pressable></View> : <View>{!SUPABASE_IS_CONFIGURED ? <View style={styles.demoNotice}><Text style={styles.demoNoticeTitle}>Demo mode</Text><Text style={styles.demoNoticeText}>Add Supabase public environment variables to enable Google and email accounts. Every air-quality screen works without sign-in.</Text></View> : <><Pressable style={styles.googleAuthButton} disabled={busy} onPress={async () => { setBusy(true); setError(""); try { await signInWithGoogle(name); onClose(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Google sign-in failed"); } finally { setBusy(false); } }}><Text style={styles.googleAuthMark}>G</Text><Text style={styles.googleAuthText}>Continue with Google</Text></Pressable><View style={styles.authDivider}><View style={styles.authDividerLine} /><Text style={styles.authDividerText}>or email</Text><View style={styles.authDividerLine} /></View>{mode === "signup" ? <TextInput value={name} onChangeText={setName} placeholder="Display name" style={styles.authInput} /> : null}<TextInput value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" style={styles.authInput} /><TextInput value={password} onChangeText={setPassword} placeholder="Password" secureTextEntry style={styles.authInput} />{error ? <Text style={styles.authError}>{error}</Text> : null}<Pressable style={styles.authButton} onPress={submit} disabled={busy}><Text style={styles.authButtonText}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</Text></Pressable><Pressable onPress={() => setMode(mode === "signin" ? "signup" : "signin")}><Text style={styles.authToggle}>{mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}</Text></Pressable></>}</View>}</View></View></Modal>;
}

export default function AirQualityApp() {
  const { width } = useWindowDimensions();
  const desktop = width >= 980;
  const [active, setActive] = useState<AirTab>("home");
  const [baseOverview, setBaseOverview] = useState(demoOverview);
  const [world, setWorld] = useState<WorldOverview>(demoWorldOverview);
  const [selected, setSelected] = useState<Station>(demoWorldOverview.points[0]);
  const [cityDetail, setCityDetail] = useState<CityDetail | null>(null);
  const [cityDetailOpen, setCityDetailOpen] = useState(false);
  const [cityLoading, setCityLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const [onboardingName, setOnboardingName] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [bodyLoaded] = useBodyFonts({ DMSans_400Regular, DMSans_500Medium, DMSans_700Bold }); const [displayLoaded] = useDisplayFonts({ SpaceGrotesk_500Medium, SpaceGrotesk_700Bold });
  const loadCity = async (station: Station, open = false) => {
    setSelected(station); if (open) setCityDetailOpen(true); if (!station.slug) return;
    setCityLoading(true);
    try { setCityDetail(await fetchCityDetail(API_BASE_URL, station.slug)); }
    catch { setCityDetail(null); }
    finally { setCityLoading(false); }
  };
  const load = async () => {
    setRefreshing(true);
    const [overviewResult, worldResult] = await Promise.allSettled([fetchAirQualityOverview(API_BASE_URL), fetchWorldOverview(API_BASE_URL)]);
    const nextOverview = overviewResult.status === "fulfilled" ? overviewResult.value : demoOverview;
    const nextWorld = worldResult.status === "fulfilled" ? worldResult.value : demoWorldOverview;
    setBaseOverview(nextOverview); setWorld(nextWorld);
    const previousSlug = selected.slug;
    const nextSelected = nextWorld.points.find((point) => point.slug === previousSlug) ?? nextWorld.points[0];
    if (nextSelected) { setSelected(nextSelected); if (nextSelected.slug) fetchCityDetail(API_BASE_URL, nextSelected.slug).then(setCityDetail).catch(() => setCityDetail(null)); }
    setRefreshing(false);
  };
  useEffect(() => {
    load();
    loadOnboardingProfile().then((profile) => { setOnboardingName(profile.name); setOnboardingOpen(!profile.completed); });
    getInitialSession().then(setSession).catch(() => setSession(null));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession && onboardingName && displayNameForUser(nextSession.user) !== onboardingName) setUserDisplayName(onboardingName).catch(() => undefined);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => { if (session && onboardingName && displayNameForUser(session.user) !== onboardingName) setUserDisplayName(onboardingName).catch(() => undefined); }, [session, onboardingName]);
  const overview = useMemo<AirQualityOverview>(() => ({
    ...baseOverview,
    updated_at: cityDetail?.updated_at ?? world.updated_at,
    location: { name: selected.name, country: selected.country ?? selected.district, latitude: selected.latitude, longitude: selected.longitude },
    current: {
      ...baseOverview.current,
      ...selected,
      label: aqiLabel(selected.aqi),
      temperature: Math.round(selected.temperature ?? baseOverview.current.temperature),
      humidity: Math.round(selected.humidity ?? baseOverview.current.humidity),
      wind_kph: Math.round(selected.wind_kph ?? baseOverview.current.wind_kph),
      primary_pollutant: "PM2.5",
    },
    model_forecast: cityDetail?.forecast ?? baseOverview.model_forecast,
    hourly: cityDetail?.hourly?.length ? cityDetail.hourly.slice(0, 12).map((item) => ({ time: item.time, aqi: item.aqi, pm25: item.pm25, temperature: item.temperature, wind_kph: item.wind_kph })) : baseOverview.hourly,
    stations: world.points,
    ranking: world.ranking.map((point, index) => ({ rank: point.rank ?? index + 1, city: point.name, country: point.country ?? "", aqi: point.aqi, label: aqiLabel(point.aqi) })),
  }), [baseOverview, world, selected, cityDetail]);
  const screen = useMemo(() => {
    if (active === "map") return <MapScreen world={world} selected={selected} desktop={desktop} onSelect={(station) => loadCity(station)} onDetails={(station) => loadCity(station, true)} />;
    if (active === "exposure") return <ExposureScreen overview={overview} desktop={desktop} />;
    if (active === "explore") return <ExploreScreen world={world} desktop={desktop} onDetails={(station) => loadCity(station, true)} />;
    return <HomeScreen overview={overview} world={world} desktop={desktop} onMap={() => setActive("map")} />;
  }, [active, overview, world, selected, desktop]);
  if (!bodyLoaded || !displayLoaded) return <View style={styles.loading}><ActivityIndicator color={colors.blue} /><Text style={styles.loadingText}>Reading the sky…</Text></View>;
  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><View style={styles.appShell}>{desktop ? <Navigation active={active} onChange={setActive} desktop /> : null}<View style={styles.main}><ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.blue} />} contentContainerStyle={[styles.scrollContent, desktop && styles.scrollContentDesktop]}><TopBar overview={overview} onProfile={() => setProfileOpen(true)} onLocation={() => setActive("map")} />{screen}<View style={styles.footer}><Text style={styles.footerBrand}>Mitair Air</Text><Text style={styles.footerText}>Global forecasts inform decisions; they are not medical advice.</Text></View></ScrollView><Pressable accessibilityRole="button" accessibilityLabel="Open air guide" onPress={() => setAssistantOpen(true)} style={styles.floatingGuide}><Icon name="sparkles" color="white" /><Text style={styles.floatingGuideText}>Ask air guide</Text></Pressable>{!desktop ? <Navigation active={active} onChange={setActive} desktop={false} /> : null}</View></View><AssistantModal visible={assistantOpen} onClose={() => setAssistantOpen(false)} overview={overview} /><ProfileModal visible={profileOpen} onClose={() => setProfileOpen(false)} session={session} /><CityDetailModal visible={cityDetailOpen} station={selected} detail={cityDetail} loading={cityLoading} onClose={() => setCityDetailOpen(false)} /><Onboarding visible={onboardingOpen} initialName={onboardingName} onFinish={async (name) => { setOnboardingName(name); setOnboardingOpen(false); }} onGoogle={async (name) => { setOnboardingName(name); if (!SUPABASE_IS_CONFIGURED) { setOnboardingOpen(false); setProfileOpen(true); return; } await signInWithGoogle(name); setOnboardingOpen(false); }} onEmail={async (name) => { setOnboardingName(name); await saveOnboardingProfile(name, true); setOnboardingOpen(false); setProfileOpen(true); }} /></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas }, appShell: { flex: 1, flexDirection: "row" }, main: { flex: 1 }, flex: { flex: 1 }, screenGap: { gap: 18 }, scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 150, maxWidth: 1240, width: "100%", alignSelf: "center" }, scrollContentDesktop: { paddingHorizontal: 34, paddingTop: 26, paddingBottom: 70 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas, gap: 12 }, loadingText: { fontFamily: bodyFont.medium, color: colors.muted },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24 }, locationButton: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46 }, locationIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.sky, alignItems: "center", justifyContent: "center" }, locationName: { fontFamily: displayFont.bold, fontSize: 18, color: colors.ink }, locationSub: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12, marginTop: 1 }, topActions: { flexDirection: "row", gap: 9 }, roundButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }, avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink }, avatarText: { color: "white", fontFamily: displayFont.bold, fontSize: 13 },
  surface: { backgroundColor: colors.card, borderRadius: 26, borderWidth: 1, borderColor: colors.line, padding: 20, shadowColor: "#17324A", shadowOpacity: 0.045, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } }, sectionHeader: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 17, gap: 12 }, sectionTitleWrap: { flex: 1 }, eyebrow: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 10, letterSpacing: 1.35, marginBottom: 5 }, sectionTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 23, lineHeight: 28 }, textButton: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 4 }, textButtonLabel: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 13 },
  heroCard: { borderRadius: 30, padding: 24, minHeight: 252, flexDirection: "row", alignItems: "center", justifyContent: "space-between", overflow: "hidden" }, heroCopy: { flex: 1, paddingRight: 10, maxWidth: 560 }, heroEyebrow: { fontFamily: bodyFont.bold, color: "rgba(255,255,255,0.78)", fontSize: 10, letterSpacing: 1.4 }, heroTitle: { fontFamily: displayFont.bold, color: "white", fontSize: 30, lineHeight: 34, marginTop: 9 }, heroBody: { fontFamily: bodyFont.regular, color: "rgba(255,255,255,0.88)", fontSize: 14, lineHeight: 21, marginTop: 10, maxWidth: 460 }, heroPill: { flexDirection: "row", alignItems: "center", gap: 7, alignSelf: "flex-start", backgroundColor: "rgba(14,86,126,0.24)", borderRadius: 16, paddingHorizontal: 11, paddingVertical: 7, marginTop: 16 }, heroPillText: { color: "white", fontFamily: bodyFont.medium, fontSize: 11 }, statusDot: { width: 7, height: 7, borderRadius: 4 }, dialNumber: { fontFamily: displayFont.bold, color: "white", fontSize: 48, lineHeight: 52 }, dialUnit: { fontFamily: bodyFont.bold, color: "rgba(255,255,255,0.78)", fontSize: 10, letterSpacing: 1.2 },
  heroCardMobile: { flexDirection: "column", alignItems: "center", minHeight: 470, paddingHorizontal: 24, paddingVertical: 25 }, heroCopyMobile: { width: "100%", paddingRight: 0, flex: 0 },
  metricStrip: { flexDirection: "row", backgroundColor: colors.card, borderRadius: 22, paddingVertical: 16, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line }, metricStripDesktop: { paddingVertical: 19 }, metric: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 }, metricDivider: { width: 1, backgroundColor: colors.line, marginVertical: 4 }, metricValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 18 }, metricLabel: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10 },
  ribbonCard: { paddingBottom: 16 },
  ribbonScroll: { paddingHorizontal: 20, gap: 10 }, forecastHour: { alignItems: "center", width: 48 }, forecastTime: { fontFamily: bodyFont.medium, color: colors.muted, fontSize: 10 }, forecastTimeNow: { color: colors.blueDark, fontFamily: bodyFont.bold }, forecastTrack: { height: 78, width: 16, borderRadius: 8, backgroundColor: colors.canvas, marginTop: 8, justifyContent: "flex-end", overflow: "hidden" }, forecastBar: { width: 16, borderRadius: 8 }, forecastAqi: { fontFamily: displayFont.bold, fontSize: 13, color: colors.ink, marginTop: 6 }, forecastTemp: { fontFamily: bodyFont.regular, fontSize: 10, color: colors.muted, marginTop: 2 }, ribbonNote: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, marginTop: 15, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line }, ribbonNoteText: { fontFamily: bodyFont.medium, color: colors.text, fontSize: 12 },
  twoColumns: { gap: 18 }, twoColumnsDesktop: { flexDirection: "row", alignItems: "flex-start" }, column: { flex: 1, minWidth: 0 }, modelGrid: { flexDirection: "row", flexWrap: "wrap", borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: colors.line }, modelCell: { width: "50%", padding: 16, backgroundColor: colors.canvas, borderWidth: 0.5, borderColor: colors.line }, modelLabel: { fontFamily: bodyFont.medium, color: colors.muted, fontSize: 11 }, modelValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 27, marginTop: 4 }, modelUnit: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10 }, modelFooter: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }, modelFooterText: { flex: 1, fontFamily: bodyFont.regular, color: colors.muted, fontSize: 11, lineHeight: 16 }, adviceRow: { flexDirection: "row", gap: 13 }, adviceIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.sky, alignItems: "center", justifyContent: "center" }, adviceTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 16, lineHeight: 21 }, adviceBody: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 5 }, primarySoftButton: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 20, backgroundColor: colors.sky, borderRadius: 14, paddingHorizontal: 15, paddingVertical: 13 }, primarySoftButtonText: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 13 },
  pageIntro: { marginBottom: 2, maxWidth: 680 }, pageTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 31, lineHeight: 37 }, pageBody: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 6 }, mapLayout: { gap: 18 }, mapLayoutDesktop: { flexDirection: "row", alignItems: "flex-start" }, mapColumn: { flex: 1.7, minWidth: 0 }, stationPanel: { flex: 0.8, gap: 18 }, mapToolbar: { flexDirection: "row", gap: 9, marginTop: 10 }, mapTool: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14 }, mapToolText: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 12 }, stationHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, stationName: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 25 }, stationDistrict: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12, marginTop: 3 }, aqiBadgeLarge: { width: 70, height: 70, borderRadius: 24, alignItems: "center", justifyContent: "center" }, aqiBadgeNumber: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 26 }, aqiBadgeUnit: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 8, letterSpacing: 1 }, stationStats: { flexDirection: "row", gap: 40, marginTop: 20, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.line }, stationStatValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 22 }, stationStatLabel: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 2 }, conditionPill: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 17, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 13 }, conditionText: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 12 }, stationRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line }, stationRowName: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 13 }, stationRowMeta: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 2 }, aqiChip: { minWidth: 42, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 6, alignItems: "center" }, aqiChipText: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 12 },
  exposureCard: { alignItems: "center" }, segmented: { alignSelf: "stretch", flexDirection: "row", backgroundColor: colors.canvas, borderRadius: 13, padding: 4, marginBottom: 25 }, segment: { flex: 1, textAlign: "center", fontFamily: bodyFont.medium, color: colors.muted, fontSize: 11, paddingVertical: 8, borderRadius: 10, overflow: "hidden" }, segmentActive: { backgroundColor: colors.blue, color: "white" }, exposureRing: { width: 220, height: 220, alignItems: "center", justifyContent: "center", marginVertical: 10 }, exposureTick: { position: "absolute", width: 7, height: 20, borderRadius: 4 }, exposureCore: { width: 130, height: 130, borderRadius: 65, backgroundColor: colors.sky, alignItems: "center", justifyContent: "center" }, exposureNumber: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 42 }, exposureUnit: { fontFamily: bodyFont.bold, color: colors.muted, fontSize: 10, letterSpacing: 0.8 }, exposureSummary: { fontFamily: bodyFont.medium, color: colors.text, fontSize: 13, textAlign: "center", lineHeight: 19, marginTop: 10 }, placeCard: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, borderTopWidth: 1, borderTopColor: colors.line }, placeAccent: { width: 10, height: 42, borderRadius: 5 }, placeName: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 14 }, placeMeta: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 11, marginTop: 3 }, addPlace: { alignItems: "center", paddingVertical: 12, marginTop: 8, backgroundColor: colors.sky, borderRadius: 13 }, addPlaceText: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 12 }, protectionRow: { flexDirection: "row", gap: 13 }, protectionIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: "#ECF8E7", alignItems: "center", justifyContent: "center" },
  exploreTabs: { flexDirection: "row", backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 4 }, exploreTab: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 12 }, exploreTabActive: { backgroundColor: colors.blue }, exploreTabText: { fontFamily: bodyFont.bold, color: colors.muted, fontSize: 12 }, exploreTabTextActive: { color: "white" }, rankingHeader: { flexDirection: "row", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 10 }, rankingHeaderDesktop: { paddingHorizontal: 6 }, rankingHeaderText: { fontFamily: bodyFont.bold, color: colors.soft, fontSize: 9, letterSpacing: 0.9 }, rankingRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }, rankingRank: { width: 20, fontFamily: displayFont.medium, color: colors.muted, fontSize: 13 }, rankingCity: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 14 }, rankingCountry: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 2 }, rankingAqi: { minWidth: 48, alignItems: "center", paddingVertical: 7, borderRadius: 11 }, rankingAqiText: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 13 }, cardGrid: { gap: 16 }, cardGridDesktop: { flexDirection: "row", flexWrap: "wrap" }, newsCard: { flex: 1, minWidth: 260 }, newsVisual: { height: 110, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 15 }, newsTag: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" }, newsTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 18, lineHeight: 23, marginTop: 7 }, newsSummary: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 7 }, readMore: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 12, marginTop: 14 }, resourceCard: { flex: 1, minWidth: 280 }, resourceIcon: { width: 46, height: 46, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.sky },
  sideNav: { width: 230, backgroundColor: colors.card, borderRightWidth: 1, borderRightColor: colors.line, padding: 24 }, brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" }, brandMarkText: { fontFamily: displayFont.bold, color: "white", fontSize: 23 }, brandCopy: { marginTop: 11 }, brandName: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 20 }, brandSub: { fontFamily: bodyFont.bold, color: colors.blueDark, fontSize: 8, letterSpacing: 1.4, marginTop: 2 }, sideNavItems: { marginTop: 42, gap: 7 }, sideNavItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 13, paddingVertical: 12, borderRadius: 14 }, sideNavItemActive: { backgroundColor: colors.sky }, sideNavLabel: { fontFamily: bodyFont.medium, color: colors.muted, fontSize: 14 }, sideNavLabelActive: { color: colors.blueDark, fontFamily: bodyFont.bold }, sideNavFooter: { marginTop: "auto", borderRadius: 16, padding: 14, backgroundColor: colors.canvas }, sideNavFooterTitle: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 12 }, sideNavFooterText: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 3 }, liveLine: { flexDirection: "row", gap: 6, alignItems: "center", marginTop: 10 }, liveText: { fontFamily: bodyFont.bold, color: colors.good, fontSize: 10 }, bottomNav: { position: "absolute", left: 10, right: 10, bottom: 8, height: 72, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.98)", borderWidth: 1, borderColor: colors.line, flexDirection: "row", alignItems: "center", paddingHorizontal: 6, shadowColor: colors.ink, shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } }, bottomNavItem: { flex: 1, alignItems: "center", justifyContent: "center" }, bottomNavIcon: { width: 36, height: 30, borderRadius: 12, alignItems: "center", justifyContent: "center" }, bottomNavIconActive: { backgroundColor: colors.sky }, bottomNavLabel: { fontFamily: bodyFont.medium, color: colors.muted, fontSize: 9, marginTop: 2 }, bottomNavLabelActive: { color: colors.blueDark, fontFamily: bodyFont.bold },
  floatingGuide: { position: "absolute", right: 20, bottom: 94, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.ink, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, shadowColor: colors.ink, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 7 } }, floatingGuideText: { fontFamily: bodyFont.bold, color: "white", fontSize: 12 },
  modalScrim: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(18,40,58,0.42)" }, modalScrimPress: { ...StyleSheet.absoluteFillObject }, assistantSheet: { width: "100%", maxWidth: 680, alignSelf: "center", height: "78%", maxHeight: 720, backgroundColor: colors.card, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18 }, sheetHandle: { width: 42, height: 5, borderRadius: 3, backgroundColor: colors.line, alignSelf: "center", marginBottom: 14 }, assistantHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, assistantTitleRow: { flexDirection: "row", alignItems: "center", gap: 11 }, assistantLogo: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" }, assistantTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 18 }, assistantStatus: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 2 }, chatScroll: { flex: 1, marginTop: 14 }, chatContent: { gap: 10, paddingBottom: 12 }, bubble: { maxWidth: "86%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 11 }, guideBubble: { alignSelf: "flex-start", backgroundColor: colors.canvas, borderBottomLeftRadius: 5 }, userBubble: { alignSelf: "flex-end", backgroundColor: colors.blue, borderBottomRightRadius: 5 }, bubbleText: { fontFamily: bodyFont.regular, color: colors.text, fontSize: 13, lineHeight: 19 }, userBubbleText: { color: "white" }, chatSpinner: { alignSelf: "flex-start", margin: 10 }, quickRow: { gap: 8, paddingVertical: 8 }, quickChip: { borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 }, quickChipText: { fontFamily: bodyFont.medium, color: colors.text, fontSize: 11 }, chatInputRow: { flexDirection: "row", gap: 8, marginTop: 5 }, chatInput: { flex: 1, height: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 15, fontFamily: bodyFont.regular, color: colors.ink }, sendButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
  profileScrim: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(18,40,58,0.42)", padding: 16 }, profileCard: { width: "100%", maxWidth: 460, backgroundColor: colors.card, borderRadius: 28, padding: 22 }, profileTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 24 }, profileIdentity: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 22 }, profileAvatar: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" }, profileAvatarText: { fontFamily: displayFont.bold, color: "white", fontSize: 16 }, settingsRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 15, borderTopWidth: 1, borderTopColor: colors.line }, settingsLabel: { fontFamily: bodyFont.medium, color: colors.ink, fontSize: 13 }, settingsValue: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12 }, logoutButton: { marginTop: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: "#F4CECD", borderRadius: 14, paddingVertical: 12 }, logoutText: { fontFamily: bodyFont.bold, color: colors.unhealthy, fontSize: 12 }, demoNotice: { backgroundColor: colors.sky, borderRadius: 16, padding: 16, marginTop: 20 }, demoNoticeTitle: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 16 }, demoNoticeText: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 5 }, authInput: { height: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 14, marginTop: 12, fontFamily: bodyFont.regular, color: colors.ink }, authError: { fontFamily: bodyFont.regular, color: colors.unhealthy, fontSize: 11, marginTop: 8 }, authButton: { backgroundColor: colors.blue, borderRadius: 14, alignItems: "center", paddingVertical: 14, marginTop: 15 }, authButtonText: { fontFamily: bodyFont.bold, color: "white", fontSize: 13 }, authToggle: { fontFamily: bodyFont.medium, color: colors.blueDark, textAlign: "center", fontSize: 12, marginTop: 14 },
  mapSearch: { flexDirection: "row", alignItems: "center", gap: 9, height: 50, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 14 }, mapSearchInput: { flex: 1, height: 48, fontFamily: bodyFont.regular, fontSize: 14, color: colors.ink }, searchResults: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 14, marginTop: -10 }, searchResult: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line }, layerTabs: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, layerTab: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 9 }, layerTabActive: { backgroundColor: colors.ink, borderColor: colors.ink }, layerTabText: { fontFamily: bodyFont.bold, color: colors.muted, fontSize: 11 }, layerTabTextActive: { color: "white" }, cityDetailsButton: { marginTop: 16, height: 45, borderRadius: 14, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.blue }, cityDetailsButtonText: { fontFamily: bodyFont.bold, color: "white", fontSize: 13 },
  voiceButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.sky, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#CAE4F2" }, voiceButtonActive: { backgroundColor: colors.unhealthy, borderColor: colors.unhealthy }, voiceError: { fontFamily: bodyFont.regular, color: colors.unhealthy, fontSize: 10, marginBottom: 4 },
  googleAuthButton: { height: 50, borderWidth: 1, borderColor: colors.line, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 18 }, googleAuthMark: { fontFamily: displayFont.bold, color: "#4285F4", fontSize: 18 }, googleAuthText: { fontFamily: bodyFont.bold, color: colors.ink, fontSize: 13 }, authDivider: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }, authDividerLine: { flex: 1, height: 1, backgroundColor: colors.line }, authDividerText: { fontFamily: bodyFont.regular, color: colors.soft, fontSize: 10 },
  cityModalSafe: { flex: 1, backgroundColor: colors.canvas }, cityModalContent: { padding: 16, gap: 16, width: "100%", maxWidth: 940, alignSelf: "center", paddingBottom: 40 }, cityModalTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, cityLivePill: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: colors.card, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 8 }, cityLiveText: { fontFamily: bodyFont.bold, color: colors.muted, fontSize: 10 }, cityWeatherHero: { minHeight: 260, borderRadius: 30, alignItems: "center", justifyContent: "center", padding: 24 }, cityCountry: { fontFamily: bodyFont.bold, color: "rgba(23,50,74,.62)", fontSize: 11, textTransform: "uppercase", letterSpacing: 1.2 }, cityHeroName: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 40, lineHeight: 46, textAlign: "center", marginTop: 5 }, cityHeroTemp: { fontFamily: displayFont.medium, color: colors.ink, fontSize: 78, lineHeight: 86 }, cityHeroWeather: { fontFamily: bodyFont.medium, color: colors.text, fontSize: 14 }, cityDetailGrid: { gap: 16 }, cityAqiCard: { flex: 1 }, cityWeatherMetrics: { flex: 1 }, cityAqiLine: { flexDirection: "row", alignItems: "center", gap: 18 }, cityAqiNumber: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 62 }, cityAqiLabel: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 18, maxWidth: 250 }, cityRank: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 11, marginTop: 4 }, aqiScale: { height: 7, flexDirection: "row", borderRadius: 4, overflow: "hidden", marginTop: 15 }, aqiScalePart: { flex: 1 }, cityCardBody: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 14 }, cityMetricRows: { flexDirection: "row", gap: 12 }, cityMetric: { flex: 1, backgroundColor: colors.canvas, borderRadius: 16, padding: 14 }, cityMetricValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 24 }, cityMetricLabel: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 9, marginTop: 3 }, detailForecastGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, detailForecastCell: { flex: 1, minWidth: 120, borderRadius: 16, backgroundColor: colors.canvas, padding: 14 }, detailForecastValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 25, marginTop: 4 }, forecastSource: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 10, marginTop: 12 }, pollutantGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, pollutantCell: { width: "48%", borderRadius: 16, backgroundColor: colors.canvas, padding: 14 }, pollutantValue: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 22 }, pollutantLabel: { fontFamily: bodyFont.regular, color: colors.muted, fontSize: 9, marginTop: 3 }, dailyRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line }, dailyDay: { width: 48, fontFamily: bodyFont.bold, color: colors.ink, fontSize: 13 }, dailyWeather: { width: 36, fontSize: 18 }, dailyRain: { width: 46, fontFamily: bodyFont.medium, color: colors.blueDark, fontSize: 11 }, dailyTemps: { marginLeft: "auto", fontFamily: displayFont.medium, color: colors.ink, fontSize: 13 }, cityDataSource: { fontFamily: bodyFont.regular, color: colors.soft, fontSize: 9, lineHeight: 14, textAlign: "center", paddingHorizontal: 20 },
  footer: { alignItems: "center", paddingTop: 24, gap: 4 }, footerBrand: { fontFamily: displayFont.bold, color: colors.ink, fontSize: 14 }, footerText: { fontFamily: bodyFont.regular, color: colors.soft, fontSize: 10, textAlign: "center" },
});
