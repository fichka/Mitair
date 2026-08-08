import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from "react-native-svg";

import type { Session } from "@supabase/supabase-js";
import type { MapLayer } from "./mapHtml";
import { AirMap } from "./AirMap";
import { askAirAssistant, fetchGeocodedPlaces, fetchModelEvaluation } from "./api";
import { fetchExposureHistory, type ExposureSnapshotRow } from "./productStore";
import { ExposureCard } from "./ExposureTwin";
import { ExplainPredictionCard, ImpactResultCard, type ExplainFactor } from "./ExplainPrediction";
import type {
  CommunityReport,
  HealthTag,
  PlanTier,
  ProductProfile,
  SavedPlace,
  SmartAlert,
} from "./productStore";
import type {
  AirTab,
  CityDetail,
  GeocodedPlace,
  HistoryResponse,
  IncidentImpact,
  ModelEvaluation,
  SafeRoute,
  School,
  SchoolNotification,
  SchoolStatus,
  Station,
  WorldOverview,
} from "./types";
import {
  aqiColor,
  aqiLabel,
  Button,
  Card,
  colors,
  DataBadge,
  Eyebrow,
  fonts,
  formatHour,
  Icon,
  type IconName,
  SectionTitle,
} from "./ui";

export type Navigate = (tab: AirTab) => void;

const PLAN_RANK: Record<PlanTier, number> = { Free: 0, Plus: 1, Schools: 2, Cities: 2 };

// Demo gating only — no payment provider is integrated (this is a prototype).
function planAllows(current: PlanTier, required: "Plus" | "Schools"): boolean {
  return PLAN_RANK[current] >= (required === "Plus" ? 1 : 2);
}

// Upsell card shown in place of a gated feature. Copy mirrors CONTEXT.md's tier lists.
function PlanUpsell({
  requiredLabel,
  title,
  features,
}: {
  requiredLabel: string;
  title: string;
  features: string[];
}) {
  return (
    <Card>
      <View style={styles.upsellHead}>
        <Eyebrow>{requiredLabel}</Eyebrow>
        <View style={styles.upsellPill}>
          <Icon name="shield" size={13} color={colors.blueDark} />
          <Text style={styles.upsellPillText}>Upgrade</Text>
        </View>
      </View>
      <Text style={styles.upsellTitle}>{title}</Text>
      <View style={styles.upsellList}>
        {features.map((feature) => (
          <View key={feature} style={styles.upsellRow}>
            <Icon name="check" size={15} color={colors.good} />
            <Text style={styles.upsellFeature}>{feature}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.upsellHint}>
        Demo build — switch your plan in Profile to preview this. No payment required.
      </Text>
    </Card>
  );
}

function ScreenIntro({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  return (
    <View style={styles.intro}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <Text accessibilityRole="header" style={styles.pageTitle}>
        {title}
      </Text>
      <Text style={styles.pageBody}>{body}</Text>
    </View>
  );
}

function Metric({
  value,
  label,
  icon,
  light = false,
}: {
  value: string;
  label: string;
  icon?: IconName;
  light?: boolean;
}) {
  return (
    <View style={[styles.metric, light && styles.metricLight]}>
      {icon ? (
        <Icon name={icon} size={17} color={light ? "#FFFFFF" : colors.blueDark} />
      ) : null}
      <Text style={[styles.metricValue, light && styles.metricValueLight]}>{value}</Text>
      <Text style={[styles.metricLabel, light && styles.metricLabelLight]}>{label}</Text>
    </View>
  );
}

function getBestWindow(detail: CityDetail | null): string {
  if (!detail?.hourly.length) return "Check again when forecast data loads";
  const best = detail.hourly.reduce(
    (lowest, item) => (item.pm25 < lowest.pm25 ? item : lowest),
    detail.hourly[0],
  );
  const start = new Date(best.time);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return `${formatHour(start.toISOString())}–${formatHour(end.toISOString())}`;
}

function riskFor(
  aqi: number,
  healthTags: HealthTag[],
): { label: string; body: string; reasons: string[] } {
  const sensitive = healthTags.some((tag) =>
    ["child", "older-adult", "asthma", "allergies", "pregnancy"].includes(tag),
  );
  const adjusted =
    aqi + (sensitive ? 35 : healthTags.includes("athlete") ? 15 : 0);
  if (adjusted > 150)
    return {
      label: "High",
      body: "Reduce prolonged outdoor exposure and choose a cleaner time or route.",
      reasons: [
        "Elevated particle exposure",
        sensitive ? "Sensitive health profile" : "High ambient AQI",
        "Forecast uncertainty included",
      ],
    };
  if (adjusted > 85)
    return {
      label: "Moderate",
      body: "Most plans are reasonable, but watch intensity and symptoms.",
      reasons: [
        "Moderate PM2.5",
        sensitive ? "Personal sensitivity" : "Outdoor activity",
        "Weather conditions",
      ],
    };
  return {
    label: "Low",
    body: "Outdoor plans are generally comfortable for your selected profile.",
    reasons: [
      "Lower particle levels",
      "Stable forecast",
      "Current health preferences",
    ],
  };
}

export function OverviewScreen({
  selected,
  detail,
  profile,
  places,
  reports,
  schoolAlerts = [],
  onNavigate,
  onDetails,
  onSave,
  onAlert,
  onCopilot,
  onExposureReduction,
}: {
  selected: Station;
  detail: CityDetail | null;
  profile: ProductProfile;
  places: SavedPlace[];
  reports: CommunityReport[];
  schoolAlerts?: SchoolStatus[];
  onNavigate: Navigate;
  onDetails: () => void;
  onSave: () => void;
  onAlert: () => void;
  onCopilot: () => void;
  onExposureReduction?: (totalPct: number) => void;
}) {
  const risk = riskFor(selected.aqi, profile.healthTags);
  const hourly = detail?.hourly ?? [];
  const nearbyReports = reports
    .filter(
      (report) =>
        report.city.toLowerCase() ===
        (selected.city ?? selected.name).toLowerCase(),
    )
    .slice(0, 2);
  const share = () =>
    Share.share({
      message: `${selected.city ?? selected.name}: ${selected.aqi} US AQI (${aqiLabel(selected.aqi)}). Source: ${selected.source ?? "Open-Meteo CAMS"}.`,
    });
  return (
    <View style={styles.screenGap}>
      <ExposureCard
        places={places}
        profile={profile}
        selected={selected}
        onReduction={onExposureReduction}
      />
      {schoolAlerts.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open School Safety"
          onPress={() => onNavigate("school")}
          style={styles.schoolAlertBanner}
        >
          <Icon name="school" size={20} color="#FFFFFF" />
          <View style={styles.flex}>
            <Text style={styles.schoolAlertTitle}>
              {schoolAlerts.length === 1
                ? `${schoolAlerts[0].name} — ${schoolAlerts[0].status}`
                : `${schoolAlerts.length} followed schools need attention`}
            </Text>
            <Text numberOfLines={2} style={styles.schoolAlertBody}>
              {schoolAlerts[0].reason}
            </Text>
          </View>
          <Icon name="chevron" size={16} color="#FFFFFF" />
        </Pressable>
      ) : null}
      <LinearGradient
        colors={["#102E44", "#286C78", "#87BFAE"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.weatherHero}
      >
        <View style={styles.atmosphereOrbOne} />
        <View style={styles.atmosphereOrbTwo} />
        <View style={styles.weatherGreeting}>
          <Text style={styles.weatherGreetingSmall}>
            Good {new Date().getHours() < 12 ? "morning" : "day"}, {profile.name}
          </Text>
          <Text accessibilityRole="header" style={styles.weatherGreetingTitle}>
            Here is your air today.
          </Text>
        </View>
        <View style={styles.heroGrid}>
          <View style={styles.aqiHero}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLocation}>
                {selected.city ?? selected.name},{" "}
                {selected.country ?? selected.district}
              </Text>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: aqiColor(selected.aqi) },
                  ]}
                />
                <Text style={styles.heroStatus}>{aqiLabel(selected.aqi)}</Text>
              </View>
            </View>
            <DataBadge kind="Estimated" confidence="Medium confidence" />
          </View>
          <View style={styles.heroCore}>
            <View>
              <Text style={styles.heroAqi}>{selected.aqi}</Text>
              <Text style={styles.heroUnit}>US AQI</Text>
            </View>
            <View style={styles.heroMetrics}>
              <Metric
                value={`${selected.pm25.toFixed(1)}`}
                label="PM2.5 µg/m³"
                light
              />
              <Metric
                value={`${(selected.pm10 ?? 0).toFixed(1)}`}
                label="PM10 µg/m³"
                light
              />
              <Metric
                value={`${Math.round(selected.temperature ?? 0)}°`}
                label="Temperature"
                light
              />
              <Metric
                value={`${Math.round(selected.wind_kph ?? 0)}`}
                label="Wind km/h"
                light
              />
            </View>
          </View>
          <View style={styles.buttonRow}>
            <Button
              label="View details"
              onPress={onDetails}
              tone="ghost"
              compact
            />
            <Button
              label="Open map"
              onPress={() => onNavigate("map")}
              tone="ghost"
              compact
            />
            <Button
              label="Share"
              onPress={share}
              icon="share"
              tone="ghost"
              compact
            />
          </View>
          <Text style={styles.sourceText}>
            Updated from {selected.source ?? "Open-Meteo CAMS"}. Forecast values
            are separated from current estimates.
          </Text>
          </View>
          <View
          style={styles.riskCard}
          accessibilityLabel={`Your risk is ${risk.label}`}
          >
          <View style={styles.riskIcon}>
            <Icon name="shield" size={27} color={colors.blueDark} />
          </View>
          <Eyebrow>Personal risk</Eyebrow>
          <Text style={styles.riskTitle}>Your risk: {risk.label}</Text>
          <Text style={styles.riskBody}>{risk.body}</Text>
          <View style={styles.reasonList}>
            {risk.reasons.map((reason) => (
              <View key={reason} style={styles.reasonRow}>
                <Icon name="check" size={16} color={colors.good} />
                <Text style={styles.reasonText}>{reason}</Text>
              </View>
            ))}
          </View>
          <Button
            label="Ask why this risk"
            onPress={onCopilot}
            tone="secondary"
          />
          </View>
        </View>
      </LinearGradient>

      <Card style={styles.timelinePanel}>
        <SectionTitle
          eyebrow="Next 24 hours"
          title="Forecast timeline"
          action="Full forecast"
          onAction={() => onNavigate("forecast")}
        />
        {hourly.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hourlyRow}
          >
            {hourly.map((item, index) => (
              <Pressable
                key={`${item.time}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`${formatHour(item.time)}, AQI ${item.aqi}`}
                style={styles.hourCell}
                onPress={() => onNavigate("forecast")}
              >
                <Text style={[styles.hourTime, index === 0 && styles.hourNow]}>
                  {index === 0 ? "Now" : formatHour(item.time)}
                </Text>
                <View
                  style={[
                    styles.hourBar,
                    {
                      height: 28 + Math.min(item.aqi, 160) * 0.32,
                      backgroundColor: aqiColor(item.aqi),
                    },
                  ]}
                />
                <Text style={styles.hourAqi}>{item.aqi}</Text>
                <Text style={styles.hourMeta}>
                  {Math.round(item.temperature)}°
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <View style={styles.emptyInline}>
            <ActivityIndicator color={colors.blue} />
            <Text style={styles.emptyText}>
              Loading the local hourly forecast…
            </Text>
          </View>
        )}
      </Card>

      <View style={styles.twoColumn}>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Best outdoor time"
            title={getBestWindow(detail)}
          />
          <Text style={styles.cardBody}>
            Lowest expected PM2.5 with a more favorable wind window. Check
            conditions again before intense activity.
          </Text>
          <View style={styles.buttonStack}>
            <Button
              label="Find safe route"
              onPress={() => onNavigate("routes")}
              icon="route"
            />
            <Button
              label="Create alert"
              onPress={onAlert}
              tone="secondary"
              icon="bell"
            />
          </View>
        </Card>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Saved places"
            title={
              places.length
                ? `${places.length} places monitored`
                : "Your important places"
            }
            action="Manage"
            onAction={() => onNavigate("saved")}
          />
          {places.length ? (
            places.slice(0, 3).map((place) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${place.name}`}
                key={place.id}
                style={styles.placeRow}
                onPress={() => onNavigate("saved")}
              >
                <View
                  style={[
                    styles.placeIcon,
                    { backgroundColor: aqiColor(place.aqi) },
                  ]}
                >
                  <Icon
                    name={
                      place.type === "school"
                        ? "school"
                        : place.type === "park"
                          ? "park"
                          : "home"
                    }
                    size={18}
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.placeName}>{place.name}</Text>
                  <Text style={styles.placeMeta}>
                    {place.city} · Alert above {place.alertThreshold}
                  </Text>
                </View>
                <Text style={styles.placeAqi}>{place.aqi}</Text>
              </Pressable>
            ))
          ) : (
            <>
              <Text style={styles.cardBody}>
                Save home, school, work or any city to compare conditions and
                enable personal alerts.
              </Text>
              <Button
                label="Save this city"
                onPress={onSave}
                icon="plus"
                tone="secondary"
              />
            </>
          )}
        </Card>
      </View>

      <Card>
        <SectionTitle
          eyebrow="Community verified"
          title="Nearby incidents"
          action="Open community"
          onAction={() => onNavigate("community")}
        />
        {nearbyReports.length ? (
          nearbyReports.map((report) => (
            <View key={report.id} style={styles.incidentRow}>
              <View style={styles.incidentIcon}>
                <Icon name="warning" color={colors.sensitive} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.incidentTitle}>{report.category}</Text>
                <Text style={styles.incidentMeta}>
                  {report.confirmations} confirmations · {report.status}
                </Text>
              </View>
              <Button
                label="View"
                onPress={() => onNavigate("community")}
                tone="ghost"
                compact
              />
            </View>
          ))
        ) : (
          <View style={styles.emptyInline}>
            <Icon name="check" color={colors.good} />
            <Text style={styles.emptyText}>
              No community incidents reported for this city.
            </Text>
          </View>
        )}
      </Card>
    </View>
  );
}

export function MapScreen({
  apiBaseUrl,
  world,
  selected,
  layer,
  timeOffset,
  onLayer,
  onTime,
  onSelect,
  onSelectPlace,
  onDetails,
  onSave,
  onForecast,
  onCopilot,
  onAlert,
  onRoute,
  impact,
}: {
  apiBaseUrl: string;
  world: WorldOverview;
  selected: Station;
  layer: MapLayer;
  timeOffset: 0 | 1 | 3 | 6 | 12 | 24;
  onLayer: (layer: MapLayer) => void;
  onTime: (offset: 0 | 1 | 3 | 6 | 12 | 24) => void;
  onSelect: (station: Station) => void;
  onSelectPlace: (place: GeocodedPlace) => void;
  onDetails: (station: Station) => void;
  onSave: () => void;
  onForecast: () => void;
  onCopilot: () => void;
  onAlert: () => void;
  onRoute: () => void;
  impact?: IncidentImpact | null;
}) {
  const [query, setQuery] = useState("");
  const [globalPlaces, setGlobalPlaces] = useState<GeocodedPlace[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const filtered = query.trim()
    ? world.points
        .filter((point) =>
          `${point.name} ${point.country}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .slice(0, 6)
    : [];
  useEffect(() => {
    if (query.trim().length < 2) {
      setGlobalPlaces([]);
      setGlobalSearching(false);
      return;
    }
    const timer = setTimeout(() => {
      setGlobalSearching(true);
      fetchGeocodedPlaces(apiBaseUrl, query)
        .then((payload) => setGlobalPlaces(payload.places))
        .catch(() => setGlobalPlaces([]))
        .finally(() => setGlobalSearching(false));
    }, 380);
    return () => clearTimeout(timer);
  }, [apiBaseUrl, query]);
  const forecastKey =
    timeOffset === 0
      ? null
      : (`h${timeOffset}` as keyof NonNullable<Station["forecast_aqi"]>);
  const mappedPoints = forecastKey
    ? world.points.map((point) => ({
        ...point,
        aqi: point.forecast_aqi?.[forecastKey] ?? point.aqi,
        pm25: point.forecast_pm25?.[forecastKey] ?? point.pm25,
      }))
    : world.points;
  const mappedSelected =
    mappedPoints.find((point) => point.id === selected.id) ?? selected;
  const layers: Array<[MapLayer, string]> = [
    ["aqi", "AQI"],
    ["pm25", "PM2.5"],
    ["pm10", "PM10"],
    ["temperature", "Temperature"],
    ["wind", "Wind"],
    ["precipitation", "Rain"],
  ];
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Global map"
        title="Know the air anywhere."
        body="Live worldwide CAMS estimates, weather and forecast layers on OpenStreetMap. Tap a city to inspect its data quality and forecast."
      />
      <View style={styles.mapSearch}>
        <Icon name="search" color={colors.muted} />
        <TextInput
          accessibilityLabel="Search cities and countries"
          value={query}
          onChangeText={setQuery}
          placeholder="Search city or country"
          placeholderTextColor={colors.soft}
          style={styles.mapSearchInput}
        />
      </View>
      {filtered.length || globalPlaces.length || globalSearching ? (
        <Card style={styles.searchResults}>
          {filtered.map((point) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Select ${point.name}`}
              key={point.id}
              style={styles.searchResult}
              onPress={() => {
                onSelect(point);
                setQuery("");
              }}
            >
              <View>
                <Text style={styles.searchName}>{point.name}</Text>
                <Text style={styles.searchCountry}>{point.country}</Text>
              </View>
              <View
                style={[
                  styles.aqiChip,
                  { backgroundColor: aqiColor(point.aqi) },
                ]}
              >
                <Text style={styles.aqiChipText}>{point.aqi}</Text>
              </View>
            </Pressable>
          ))}
          {globalSearching ? (
            <View style={styles.placeSuggestionLoading}>
              <ActivityIndicator size="small" color={colors.blue} />
              <Text style={styles.placeSuggestionMeta}>Searching OpenStreetMap worldwide…</Text>
            </View>
          ) : null}
          {globalPlaces
            .filter(
              (place) =>
                !filtered.some(
                  (point) =>
                    Math.abs(point.latitude - place.latitude) < 0.01 &&
                    Math.abs(point.longitude - place.longitude) < 0.01,
                ),
            )
            .slice(0, 5)
            .map((place) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Load global forecast for ${place.label}`}
                key={`global-${place.id}`}
                style={styles.searchResult}
                onPress={() => {
                  onSelectPlace(place);
                  setQuery("");
                  setGlobalPlaces([]);
                }}
              >
                <View style={styles.flex}>
                  <Text style={styles.searchName}>{place.name}</Text>
                  <Text numberOfLines={1} style={styles.searchCountry}>{place.label}</Text>
                </View>
                <View style={styles.globalForecastChip}>
                  <Text style={styles.globalForecastChipText}>24h predict</Text>
                </View>
              </Pressable>
            ))}
        </Card>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}
      >
        {([0, 1, 3, 6, 12, 24] as const).map((offset) => (
          <Pressable
            key={offset}
            accessibilityRole="button"
            style={[
              styles.filterPill,
              timeOffset === offset && styles.filterPillActive,
            ]}
            onPress={() => onTime(offset)}
          >
            <Text
              style={[
                styles.filterPillText,
                timeOffset === offset && styles.filterPillTextActive,
              ]}
            >
              {offset === 0 ? "Now" : `+${offset}h`}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}
      >
        {layers.map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            style={[
              styles.filterPill,
              layer === value && styles.filterPillDark,
            ]}
            onPress={() => onLayer(value)}
          >
            <Text
              style={[
                styles.filterPillText,
                layer === value && styles.filterPillTextLight,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.mapGrid}>
        <View style={styles.mapMain}>
          <AirMap
            stations={mappedPoints}
            selectedId={selected.id}
            onSelect={onSelect}
            onDetails={onDetails}
            layer={layer}
            impactZones={impact?.zones ?? []}
            impactSummary={impact?.summary_text}
            impactConfidence={impact?.confidence}
          />
        </View>
        <Card style={styles.mapDetail}>
          <View style={styles.mapDetailTop}>
            <View>
              <Eyebrow>
                {timeOffset
                  ? `Forecast +${timeOffset} hours`
                  : "Current estimate"}
              </Eyebrow>
              <Text style={styles.mapCity}>
                {mappedSelected.city ?? mappedSelected.name}
              </Text>
              <Text style={styles.mapCountry}>{mappedSelected.country}</Text>
            </View>
            <View
              style={[
                styles.mapAqi,
                { backgroundColor: aqiColor(mappedSelected.aqi) },
              ]}
            >
              <Text style={styles.mapAqiNumber}>{mappedSelected.aqi}</Text>
              <Text style={styles.mapAqiUnit}>AQI</Text>
            </View>
          </View>
          <Text style={styles.mapStatus}>{aqiLabel(mappedSelected.aqi)}</Text>
          <View style={styles.miniMetrics}>
            <Metric value={mappedSelected.pm25.toFixed(1)} label="PM2.5" />
            <Metric
              value={(mappedSelected.pm10 ?? 0).toFixed(1)}
              label="PM10"
            />
            <Metric
              value={`${Math.round(mappedSelected.temperature ?? 0)}°`}
              label="Temp"
            />
          </View>
          <DataBadge
            kind={timeOffset ? "Forecasted" : "Estimated"}
            confidence="Medium confidence"
          />
          <Text style={styles.sourceBlock}>
            Source: {mappedSelected.source ?? world.source}. Grid estimates may
            differ from a nearby physical station.
          </Text>
          <View style={styles.buttonStack}>
            <Button
              label="View city details"
              onPress={() => onDetails(selected)}
            />
            <View style={styles.buttonRow}>
              <Button
                label="Save"
                onPress={onSave}
                tone="secondary"
                compact
                icon="saved"
              />
              <Button
                label="Forecast"
                onPress={onForecast}
                tone="secondary"
                compact
                icon="forecast"
              />
            </View>
            <View style={styles.buttonRow}>
              <Button
                label="Ask AI"
                onPress={onCopilot}
                tone="ghost"
                compact
                icon="sparkles"
              />
              <Button
                label="Alert"
                onPress={onAlert}
                tone="ghost"
                compact
                icon="bell"
              />
              <Button
                label="Route"
                onPress={onRoute}
                tone="ghost"
                compact
                icon="route"
              />
            </View>
          </View>
        </Card>
      </View>
    </View>
  );
}

export function ForecastScreen({
  selected,
  detail,
  onAlert,
  onRoute,
}: {
  selected: Station;
  detail: CityDetail | null;
  onAlert: () => void;
  onRoute: () => void;
}) {
  const [metric, setMetric] = useState<"AQI" | "PM2.5" | "PM10">("AQI");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const forecastMotion = useRef(new Animated.Value(1)).current;
  const hourly = detail?.hourly ?? [];
  const values = hourly.map((item) =>
    metric === "AQI" ? item.aqi : metric === "PM2.5" ? item.pm25 : item.pm10,
  );
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const selectedForecast = hourly[selectedIndex] ?? hourly[0];
  const selectedValue = values[selectedIndex] ?? values[0] ?? 0;
  const chartWidth = Math.max(700, hourly.length * 58);
  const chartHeight = 176;
  const pointFor = (value: number, index: number) => ({
    x: 28 + index * ((chartWidth - 56) / Math.max(values.length - 1, 1)),
    y:
      24 +
      (1 - (value - min) / Math.max(max - min, 1)) * (chartHeight - 54),
  });
  const linePath = values
    .map((value, index) => {
      const point = pointFor(value, index);
      return `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    })
    .join(" ");
  const areaPath = values.length
    ? `${linePath} L${pointFor(values[values.length - 1], values.length - 1).x},${chartHeight} L${pointFor(values[0], 0).x},${chartHeight} Z`
    : "";
  const selectForecast = (index: number) => {
    setSelectedIndex(index);
    forecastMotion.setValue(0);
    Animated.spring(forecastMotion, {
      toValue: 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
      mass: 0.7,
    }).start();
  };
  const windDrop = hourly.length > 6 && hourly[6].wind_kph < hourly[0].wind_kph;
  const pmSeries = hourly.map((item) => item.pm25);
  const trendDelta = pmSeries.length > 3 ? pmSeries[3] - pmSeries[0] : 0;
  const forecastFactors: ExplainFactor[] = [
    {
      label: "Recent trend (next 3h)",
      value:
        trendDelta >= 0
          ? `rising +${trendDelta.toFixed(1)} µg/m³`
          : `falling ${trendDelta.toFixed(1)} µg/m³`,
      weight: Math.min(1, Math.abs(trendDelta) / 20),
    },
    {
      label: "Wind dispersion",
      value: `${Math.round(selected.wind_kph ?? 0)} km/h`,
      weight: Math.min(1, (selected.wind_kph ?? 0) / 40),
    },
    {
      label: "Daily pattern peak",
      value: `${Math.round(max)} ${metric}`,
      weight: Math.min(1, max / (metric === "AQI" ? 200 : 100)),
    },
  ];
  const forecastSummary = `Today's ${metric} outlook for ${selected.city ?? selected.name}: about ${Math.round(selectedValue)} ${metric} at the selected hour, shaped mainly by the recent trend and wind dispersion.`;
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Forecast"
        title={`${selected.city ?? selected.name} air outlook`}
        body="Measurements and estimates are shown separately from forecast values. Longer horizons carry more uncertainty."
      />
      {hourly.length ? (
        <Card>
          <SectionTitle eyebrow="Explainability" title="Why this forecast" />
          <ExplainPredictionCard
            factors={forecastFactors}
            confidence={0.72}
            summary={forecastSummary}
          />
        </Card>
      ) : null}
      <Card>
        <View style={styles.forecastHeader}>
          <View>
            <Eyebrow>24 hour forecast</Eyebrow>
            <Text style={styles.forecastBig}>{metric}</Text>
          </View>
          <DataBadge kind="Forecasted" confidence="Medium confidence" />
        </View>
        <View style={styles.segmented}>
          {(["AQI", "PM2.5", "PM10"] as const).map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: metric === item }}
              key={item}
              style={[styles.segment, metric === item && styles.segmentActive]}
              onPress={() => {
                setMetric(item);
                selectForecast(0);
              }}
            >
              <Text
                style={[
                  styles.segmentText,
                  metric === item && styles.segmentTextActive,
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ))}
        </View>
        {hourly.length ? (
          <>
            <Animated.View
              style={[
                styles.forecastFocus,
                {
                  opacity: forecastMotion,
                  transform: [
                    {
                      translateY: forecastMotion.interpolate({
                        inputRange: [0, 1],
                        outputRange: [8, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={styles.forecastFocusMain}>
                <View style={[styles.predictedBadge, selectedIndex === 0 && styles.currentBadge]}>
                  <Text style={styles.predictedBadgeText}>
                    {selectedIndex === 0 ? "Current estimate" : "Predicted"}
                  </Text>
                </View>
                <Text style={styles.forecastFocusTime}>
                  {selectedIndex === 0
                    ? "Now"
                    : new Intl.DateTimeFormat(undefined, {
                        weekday: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      }).format(new Date(selectedForecast.time))}
                </Text>
                <Text style={styles.forecastFocusSource}>
                  {selectedIndex === 0
                    ? "Latest CAMS grid estimate"
                    : "Open-Meteo CAMS atmospheric forecast for this coordinate"}
                </Text>
              </View>
              <View style={styles.forecastFocusValueWrap}>
                <Text style={styles.forecastFocusValue}>{Math.round(selectedValue)}</Text>
                <Text style={styles.forecastFocusUnit}>{metric}</Text>
              </View>
            </Animated.View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={[styles.forecastLineCanvas, { width: chartWidth }]}>
                <Svg width={chartWidth} height={chartHeight}>
                  <Defs>
                    <SvgLinearGradient id="forecastArea" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#34A7D2" stopOpacity="0.28" />
                      <Stop offset="1" stopColor="#34A7D2" stopOpacity="0.02" />
                    </SvgLinearGradient>
                  </Defs>
                  <Path d={areaPath} fill="url(#forecastArea)" />
                  <Path
                    d={linePath}
                    fill="none"
                    stroke="#167D9D"
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {values.map((value, index) => {
                    const point = pointFor(value, index);
                    return (
                      <Circle
                        key={`${hourly[index]?.time}-${index}`}
                        cx={point.x}
                        cy={point.y}
                        r={selectedIndex === index ? 8 : 5}
                        fill={selectedIndex === index ? aqiColor(hourly[index].aqi) : "#FBFCF8"}
                        stroke="#167D9D"
                        strokeWidth={3}
                        onPress={() => selectForecast(index)}
                      />
                    );
                  })}
                </Svg>
                <View style={styles.forecastTimeRail}>
                  {hourly.map((item, index) => (
                    <Pressable
                      key={`${item.time}-time`}
                      accessibilityRole="button"
                      accessibilityLabel={`${index === 0 ? "Current" : "Predicted"} ${formatHour(item.time)}, ${metric} ${Math.round(values[index])}`}
                      accessibilityState={{ selected: selectedIndex === index }}
                      style={[
                        styles.forecastTimeNode,
                        selectedIndex === index && styles.forecastTimeNodeActive,
                      ]}
                      onPress={() => selectForecast(index)}
                    >
                      <Text style={[styles.forecastTimeNodeValue, selectedIndex === index && styles.forecastTimeNodeTextActive]}>{Math.round(values[index])}</Text>
                      <Text style={[styles.forecastTimeNodeLabel, selectedIndex === index && styles.forecastTimeNodeTextActive]}>
                        {index === 0 ? "Now" : formatHour(item.time)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </ScrollView>
            <Text style={styles.forecastInteractionHint}>
              Swipe through the next 24 hours. Tap any point to see its predicted value, time and source.
            </Text>
          </>
        ) : (
          <View style={styles.emptyState}>
            <ActivityIndicator color={colors.blue} />
            <Text style={styles.emptyTitle}>Forecast is loading</Text>
            <Text style={styles.emptyText}>
              We keep the last known city conditions visible while the provider
              responds.
            </Text>
          </View>
        )}
        <View style={styles.thresholdLegend}>
          <View style={[styles.legendDot, { backgroundColor: colors.good }]} />
          <Text style={styles.legendText}>Good</Text>
          <View
            style={[styles.legendDot, { backgroundColor: colors.moderate }]}
          />
          <Text style={styles.legendText}>Moderate</Text>
          <View
            style={[styles.legendDot, { backgroundColor: colors.unhealthy }]}
          />
          <Text style={styles.legendText}>Unhealthy</Text>
        </View>
      </Card>
      <View style={styles.twoColumn}>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Explainable forecast"
            title="Why is air quality changing?"
          />
          {[
            windDrop
              ? "Wind speed is expected to fall, allowing particles to accumulate."
              : "Wind should help disperse local particle concentrations.",
            "Humidity and the daily traffic cycle influence short-term PM2.5.",
            "CAMS models regional pollution transport; this is not an on-site sensor reading.",
          ].map((reason) => (
            <View key={reason} style={styles.explainRow}>
              <Icon name="sparkles" size={17} color={colors.blueDark} />
              <Text style={styles.explainText}>{reason}</Text>
            </View>
          ))}
        </Card>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Planning"
            title={`Best window: ${getBestWindow(detail)}`}
          />
          <Text style={styles.cardBody}>
            Confidence falls with forecast distance and limited local sensor
            coverage. Recheck before activity.
          </Text>
          <View style={styles.buttonStack}>
            <Button label="Set forecast alert" onPress={onAlert} icon="bell" />
            <Button
              label="Find a cleaner route"
              onPress={onRoute}
              tone="secondary"
              icon="route"
            />
          </View>
        </Card>
      </View>
    </View>
  );
}

export function RoutesScreen({
  apiBaseUrl,
  selected,
  routes,
  loading,
  error,
  mode,
  onMode,
  onPlan,
  onSave,
  onAlert,
}: {
  apiBaseUrl: string;
  selected: Station;
  routes: SafeRoute[];
  loading: boolean;
  error: string;
  mode: "walking" | "running" | "cycling" | "school";
  onMode: (mode: "walking" | "running" | "cycling" | "school") => void;
  onPlan: (
    start: { latitude: number; longitude: number },
    end: { latitude: number; longitude: number },
  ) => void;
  onSave: (route: SafeRoute) => void;
  onAlert: () => void;
}) {
  const initialStart: GeocodedPlace = {
    id: `selected-${selected.id}`,
    name: selected.city ?? selected.name,
    label: `${selected.city ?? selected.name}, ${selected.country ?? selected.district}`,
    latitude: selected.latitude,
    longitude: selected.longitude,
    category: "current city",
  };
  const [startText, setStartText] = useState(initialStart.label);
  const [destinationText, setDestinationText] = useState("");
  const [startPlace, setStartPlace] = useState<GeocodedPlace>(initialStart);
  const [destinationPlace, setDestinationPlace] =
    useState<GeocodedPlace | null>(null);
  const [editingField, setEditingField] = useState<"start" | "destination" | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodedPlace[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeError, setPlaceError] = useState("");
  useEffect(() => {
    const next: GeocodedPlace = {
      id: `selected-${selected.id}`,
      name: selected.city ?? selected.name,
      label: `${selected.city ?? selected.name}, ${selected.country ?? selected.district}`,
      latitude: selected.latitude,
      longitude: selected.longitude,
      category: "current city",
    };
    setStartPlace(next);
    setStartText(next.label);
  }, [selected.id]);
  useEffect(() => {
    const query = editingField === "start" ? startText : destinationText;
    if (!editingField || query.trim().length < 2) {
      setSuggestions([]);
      setSearchingPlaces(false);
      return;
    }
    const timer = setTimeout(() => {
      setSearchingPlaces(true);
      setPlaceError("");
      fetchGeocodedPlaces(apiBaseUrl, query)
        .then((payload) => setSuggestions(payload.places))
        .catch((reason) => {
          setSuggestions([]);
          setPlaceError(
            reason instanceof Error ? reason.message : "Place search failed",
          );
        })
        .finally(() => setSearchingPlaces(false));
    }, 360);
    return () => clearTimeout(timer);
  }, [apiBaseUrl, destinationText, editingField, startText]);
  const selectSuggestion = (place: GeocodedPlace) => {
    if (editingField === "start") {
      setStartPlace(place);
      setStartText(place.label);
    } else {
      setDestinationPlace(place);
      setDestinationText(place.label);
    }
    setEditingField(null);
    setSuggestions([]);
  };
  const routeMapStations = useMemo<Station[]>(() => {
    const makeStation = (place: GeocodedPlace, id: number): Station => ({
      id,
      slug: `route-${Math.abs(id)}`,
      name: place.name,
      city: place.name,
      country: place.label,
      district: place.category,
      latitude: place.latitude,
      longitude: place.longitude,
      aqi: selected.aqi,
      pm25: selected.pm25,
      pm10: selected.pm10,
      trend: 0,
      temperature: selected.temperature,
      wind_kph: selected.wind_kph,
      source: "Route endpoint",
    });
    return [
      makeStation(startPlace, -101),
      ...(destinationPlace ? [makeStation(destinationPlace, -102)] : []),
    ];
  }, [destinationPlace, selected, startPlace]);
  const modes: Array<[typeof mode, string]> = [
    ["walking", "Walking"],
    ["running", "Running"],
    ["cycling", "Cycling"],
    ["school", "School route"],
  ];
  const rankedRoutes = [...routes].sort((a, b) => a.exposure_score - b.exposure_score);
  const cleanestRoute = rankedRoutes[0];
  const dirtiestRoute = rankedRoutes[rankedRoutes.length - 1];
  const routeFactors: ExplainFactor[] =
    cleanestRoute && dirtiestRoute && cleanestRoute !== dirtiestRoute
      ? [
          {
            label: "Exposure score",
            value: `${cleanestRoute.exposure_score} vs ${dirtiestRoute.exposure_score}`,
            weight: dirtiestRoute.exposure_score
              ? Math.min(1, (dirtiestRoute.exposure_score - cleanestRoute.exposure_score) / dirtiestRoute.exposure_score)
              : 0,
          },
          {
            label: "Average AQI on route",
            value: `${cleanestRoute.average_aqi} vs ${dirtiestRoute.average_aqi}`,
            weight: Math.min(1, Math.abs(dirtiestRoute.average_aqi - cleanestRoute.average_aqi) / 100),
          },
          {
            label: "Duration trade-off",
            value: `${cleanestRoute.duration_minutes} vs ${dirtiestRoute.duration_minutes} min`,
            weight: Math.min(1, Math.abs(dirtiestRoute.duration_minutes - cleanestRoute.duration_minutes) / 60),
          },
        ]
      : [];
  const routeReductionPct =
    cleanestRoute && dirtiestRoute && dirtiestRoute.exposure_score
      ? Math.round((1 - cleanestRoute.exposure_score / dirtiestRoute.exposure_score) * 100)
      : 0;
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Safe routes"
        title="Choose cleaner exposure, not only speed."
        body={`Routes near ${selected.city ?? selected.name} use OpenStreetMap geometry and CAMS grid estimates along the way.`}
      />
      {routeFactors.length ? (
        <Card>
          <SectionTitle eyebrow="Explainability" title="Why this route" />
          <ExplainPredictionCard
            factors={routeFactors}
            confidence={0.65}
            summary={`The ${cleanestRoute.label} route carries about ${routeReductionPct}% less estimated exposure than the ${dirtiestRoute.label} route, trading off distance and duration.`}
          />
        </Card>
      ) : null}
      <Card>
        <SectionTitle
          eyebrow="Route planner"
          title="From anywhere → exactly where you need to go"
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillRow}
        >
          {modes.map(([value, label]) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: mode === value }}
              key={value}
              style={[
                styles.filterPill,
                mode === value && styles.filterPillDark,
              ]}
              onPress={() => onMode(value)}
            >
              <Text
                style={[
                  styles.filterPillText,
                  mode === value && styles.filterPillTextLight,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.routeFields}>
          <View style={styles.routeField}>
            <Icon name="location" color={colors.good} />
            <View style={styles.flex}>
              <Text style={styles.fieldLabel}>Start</Text>
              <TextInput
                accessibilityLabel="Route start"
                value={startText}
                onFocus={() => setEditingField("start")}
                onChangeText={(text) => {
                  setStartText(text);
                  setEditingField("start");
                }}
                placeholder="Search an address or place"
                placeholderTextColor={colors.soft}
                style={styles.routeTextInput}
              />
            </View>
          </View>
          <View style={styles.routeConnector} />
          <View style={styles.routeField}>
            <Icon name="location" color={colors.blue} />
            <View style={styles.flex}>
              <Text style={styles.fieldLabel}>Destination</Text>
              <TextInput
                accessibilityLabel="Route destination"
                value={destinationText}
                onFocus={() => setEditingField("destination")}
                onChangeText={(text) => {
                  setDestinationText(text);
                  setDestinationPlace(null);
                  setEditingField("destination");
                }}
                placeholder="Type a café, school, park or full address"
                placeholderTextColor={colors.soft}
                style={styles.routeTextInput}
              />
            </View>
          </View>
          {editingField ? (
            <View style={styles.placeSuggestions}>
              {searchingPlaces ? (
                <View style={styles.placeSuggestionLoading}>
                  <ActivityIndicator size="small" color={colors.blue} />
                  <Text style={styles.placeSuggestionMeta}>Searching the world map…</Text>
                </View>
              ) : null}
              {suggestions.map((place) => (
                <Pressable
                  key={place.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Choose ${place.label}`}
                  style={({ pressed }) => [
                    styles.placeSuggestion,
                    pressed && styles.placeSuggestionPressed,
                  ]}
                  onPress={() => selectSuggestion(place)}
                >
                  <View style={styles.placeSuggestionIcon}>
                    <Icon name="location" size={17} color={colors.blueDark} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.placeSuggestionName}>{place.name}</Text>
                    <Text numberOfLines={2} style={styles.placeSuggestionMeta}>
                      {place.label}
                    </Text>
                  </View>
                  <Text style={styles.placeSuggestionType}>{place.category}</Text>
                </Pressable>
              ))}
              {placeError ? <Text style={styles.routeSearchError}>{placeError}</Text> : null}
            </View>
          ) : null}
        </View>
        <AirMap
          stations={routeMapStations}
          selectedId={destinationPlace ? -102 : -101}
          onSelect={() => undefined}
          compact
          routeGeometry={routes[0]?.geometry ?? []}
        />
        <View style={styles.routeMapCaption}>
          <Icon name="layers" size={16} color={colors.blueDark} />
          <Text style={styles.routeMapCaptionText}>
            Real OpenStreetMap places and route geometry. Air exposure is estimated along the selected path.
          </Text>
        </View>
        <Button
          label={loading ? "Planning routes…" : "Build route options"}
          onPress={() =>
            destinationPlace && onPlan(startPlace, destinationPlace)
          }
          disabled={loading || !destinationPlace}
          icon="route"
        />
      </Card>
      {error ? (
        <Card style={styles.errorCard}>
          <Icon name="warning" color={colors.unhealthy} />
          <View style={styles.flex}>
            <Text style={styles.errorTitle}>Routes could not update</Text>
            <Text style={styles.errorBody}>
              {error}. Your city air data is still available.
            </Text>
          </View>
          <Button
            label="Try again"
            onPress={() => destinationPlace && onPlan(startPlace, destinationPlace)}
            tone="ghost"
            compact
            disabled={!destinationPlace}
          />
        </Card>
      ) : null}
      {loading ? (
        <Card style={styles.emptyState}>
          <ActivityIndicator color={colors.blue} />
          <Text style={styles.emptyTitle}>
            Comparing exposure along real routes
          </Text>
          <Text style={styles.emptyText}>
            This can take a little longer because each alternative is checked
            against atmospheric data.
          </Text>
        </Card>
      ) : null}
      {!loading && routes.length ? (
        <View style={styles.routeGrid}>
          {routes.map((route, index) => (
            <Card
              key={route.id}
              style={[styles.routeCard, index === 0 && styles.routeCardBest]}
            >
              <View style={styles.routeCardTop}>
                <View>
                  <Eyebrow>{route.label}</Eyebrow>
                  <Text style={styles.routeDuration}>
                    {route.duration_minutes} min
                  </Text>
                </View>
                {index === 0 ? (
                  <View style={styles.bestBadge}>
                    <Icon name="sparkles" size={15} color={colors.blueDark} />
                    <Text style={styles.bestBadgeText}>Lowest exposure</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.routeStats}>
                <Metric value={`${route.distance_km}`} label="km" />
                <Metric value={`${route.average_aqi}`} label="average AQI" />
                <Metric value={`${route.max_aqi}`} label="maximum AQI" />
              </View>
              <Text style={styles.routeExposure}>
                Exposure score {route.exposure_score.toFixed(1)} ·{" "}
                {route.data_kind}
              </Text>
              <Text style={styles.sourceBlock}>
                The route geometry is real; pollution is an atmospheric grid
                estimate and may miss street-level sources.
              </Text>
              <View style={styles.buttonStack}>
                <Button
                  label="Save route"
                  onPress={() => onSave(route)}
                  icon="saved"
                />
                <Button
                  label="Alert if conditions change"
                  onPress={onAlert}
                  tone="secondary"
                  icon="bell"
                />
              </View>
            </Card>
          ))}
        </View>
      ) : !loading ? (
        <Card style={styles.emptyState}>
          <Icon name="route" size={34} color={colors.blueDark} />
          <Text style={styles.emptyTitle}>Plan your first clean-air route</Text>
          <Text style={styles.emptyText}>
            Choose an activity and compare real route alternatives by estimated
            pollution exposure.
          </Text>
          <Button
            label="Build routes"
            onPress={() => destinationPlace && onPlan(startPlace, destinationPlace)}
            disabled={!destinationPlace}
          />
        </Card>
      ) : null}
    </View>
  );
}

export function CopilotScreen({
  apiBaseUrl,
  selected,
  profile,
  onNavigate,
  notify,
}: {
  apiBaseUrl: string;
  selected: Station;
  profile: ProductProfile;
  onNavigate: Navigate;
  notify: (message: string) => void;
}) {
  const [messages, setMessages] = useState<
    Array<{ from: "user" | "assistant"; text: string; imageUri?: string }>
  >([
    {
      from: "assistant",
      text: `I’m using ${selected.city ?? selected.name} air data and your ${profile.healthTags.join(", ")} preferences. Ask me about running, children, windows or safer timing.`,
    },
  ]);
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [composerMode, setComposerMode] = useState<"search" | "think" | null>(null);
  const [attachment, setAttachment] = useState<string | null>(null);
  useSpeechRecognitionEvent("start", () => {
    setListening(true);
    setVoiceError("");
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results?.[0]?.transcript;
    if (transcript) setValue(transcript);
  });
  useSpeechRecognitionEvent("error", (event) => {
    setListening(false);
    if (event.error !== "aborted")
      setVoiceError(event.message || "Voice input is unavailable");
  });
  const send = async (prompt = value) => {
    const clean = prompt.trim();
    if ((!clean && !attachment) || sending) return;
    const contextualPrompt = `${composerMode === "search" ? "Use current environmental context and verify relevant facts: " : composerMode === "think" ? "Reason carefully about exposure trade-offs: " : ""}${clean || "Please assess the attached environmental photo."}${attachment ? " The user attached an environmental photo for context." : ""}`;
    setMessages((items) => [
      ...items,
      { from: "user", text: clean || "Assess this environmental photo", imageUri: attachment ?? undefined },
    ]);
    setValue("");
    setAttachment(null);
    setSending(true);
    try {
      const locale = profile.language === "English"
        ? "en"
        : profile.language.includes("Қ")
          ? "kk"
          : "ru";
      const answer = await askAirAssistant(apiBaseUrl, contextualPrompt, selected.aqi, locale);
      setMessages((items) => [...items, { from: "assistant", text: answer }]);
    } catch {
      setMessages((items) => [
        ...items,
        {
          from: "assistant",
          text: `Current AQI is ${selected.aqi}. ${riskFor(selected.aqi, profile.healthTags).body} Live Copilot could not connect, so this fallback uses the current city estimate.`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };
  const pickCopilotImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.82,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setAttachment(result.assets[0].uri);
    }
  };
  const toggleVoice = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    try {
      const result =
        await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!result.granted) {
        setVoiceError("Microphone permission is needed for voice questions.");
        return;
      }
      ExpoSpeechRecognitionModule.start({
        lang: "en-US",
        interimResults: true,
        continuous: false,
      });
    } catch {
      setVoiceError(
        "Speech recognition is not available in this browser or device build.",
      );
    }
  };
  const prompts = [
    "Can I go running now?",
    "Is it safe for my child?",
    "When should I open the windows?",
    "Find me a cleaner route",
  ];
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="AI Health Copilot"
        title="Environmental data, translated into action."
        body="Mitair explains forecasts and daily choices. It does not diagnose conditions or replace a clinician."
      />
      <Card style={styles.copilotContext}>
        <View style={styles.copilotContextMain}>
          <View style={styles.copilotAvatar}>
            <Icon name="sparkles" color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.copilotCity}>
              {selected.city ?? selected.name}
            </Text>
            <Text style={styles.copilotMeta}>
              {selected.aqi} AQI · {profile.healthTags.join(" · ")}
            </Text>
          </View>
        </View>
        <DataBadge kind="AI explanation" confidence="Uses disclosed context" />
      </Card>
      {listening ? (
        <LinearGradient
          colors={["#DFF5EF", "#EEF9F4"]}
          style={styles.voiceStage}
        >
          <View style={styles.voiceProgressTrack}>
            <View style={styles.voiceProgressFill} />
          </View>
          <View style={styles.voiceCharacter}>
            <Icon name="sparkles" size={34} color="#FFFFFF" />
          </View>
          <Text style={styles.voiceStageTitle}>I’m listening</Text>
          <Text style={styles.voiceStageBody}>
            Ask about today’s air, a safer time, or a cleaner route.
          </Text>
          <View style={styles.waveform}>
            {[16, 28, 42, 58, 36, 64, 46, 24, 14].map((height, index) => (
              <View key={`${height}-${index}`} style={[styles.waveBar, { height }]} />
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop voice input"
            style={styles.voiceStopButton}
            onPress={toggleVoice}
          >
            <Icon name="stop" color="#FFFFFF" />
          </Pressable>
        </LinearGradient>
      ) : null}
      <Card style={styles.chatCard}>
        <View style={styles.chatToolbar}>
          <View style={styles.chatToolbarBrand}>
            <View style={styles.chatToolbarMark}>
              <Icon name="sparkles" size={17} color="#FFFFFF" />
            </View>
            <View>
              <Text style={styles.chatToolbarTitle}>Mitair Copilot</Text>
              <Text style={styles.chatToolbarMeta}>CAMS forecast · your health context</Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start a new conversation"
            style={styles.newChatButton}
            onPress={() =>
              setMessages([
                {
                  from: "assistant",
                  text: `New conversation started with ${selected.city ?? selected.name} context. What would you like to plan?`,
                },
              ])
            }
          >
            <Icon name="plus" size={17} color={colors.blueDark} />
            <Text style={styles.newChatText}>New chat</Text>
          </Pressable>
        </View>
        <ScrollView
          style={styles.chatScroll}
          contentContainerStyle={styles.chatContent}
        >
          {messages.map((message, index) => (
            <View
              key={`${message.from}-${index}`}
              style={message.from === "user" ? styles.userMessageRow : styles.assistantMessageRow}
            >
              {message.from === "assistant" ? (
                <View style={styles.assistantInlineAvatar}>
                  <Icon name="sparkles" size={16} color="#FFFFFF" />
                </View>
              ) : null}
              <View
                style={[
                  styles.message,
                  message.from === "user"
                    ? styles.userMessage
                    : styles.assistantMessage,
                ]}
              >
                {message.imageUri ? (
                  <Image source={{ uri: message.imageUri }} style={styles.chatAttachmentImage} />
                ) : null}
                <Text
                  style={[
                    styles.messageText,
                    message.from === "user" && styles.userMessageText,
                  ]}
                >
                  {message.text}
                </Text>
                {message.from === "assistant" && index > 0 ? (
                  <View style={styles.messageActions}>
                    <Pressable onPress={() => onNavigate("routes")}>
                      <Text style={styles.messageAction}>Build route</Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        notify(
                          "Reminder saved locally. Enable notifications in Alerts for delivery.",
                        )
                      }
                    >
                      <Text style={styles.messageAction}>Set reminder</Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        notify(
                          "Uses current AQI, 24-hour CAMS forecast, weather and your selected health profile.",
                        )
                      }
                    >
                      <Text style={styles.messageAction}>How generated?</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>
          ))}
          {sending ? (
            <View style={styles.thinkingRow}>
              <View style={styles.assistantInlineAvatar}>
                <Icon name="sparkles" size={16} color="#FFFFFF" />
              </View>
              <View style={styles.thinkingBubble}>
                {[0, 1, 2].map((dot) => (
                  <View key={dot} style={[styles.thinkingDot, { opacity: 0.45 + dot * 0.2 }]} />
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.promptRow}
        >
          {prompts.map((prompt) => (
            <Pressable
              key={prompt}
              style={styles.promptChip}
              onPress={() => send(prompt)}
            >
              <Text style={styles.promptText}>{prompt}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {voiceError ? (
          <Text style={styles.voiceError}>{voiceError}</Text>
        ) : null}
        <View style={styles.promptComposer}>
          {attachment ? (
            <View style={styles.composerAttachment}>
              <Image source={{ uri: attachment }} style={styles.composerAttachmentImage} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove attached image"
                style={styles.removeAttachment}
                onPress={() => setAttachment(null)}
              >
                <Icon name="close" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Ask Mitair Copilot"
            value={value}
            onChangeText={setValue}
            placeholder={
              listening
                ? "Listening…"
                : composerMode === "search"
                  ? "Search environmental context…"
                  : composerMode === "think"
                    ? "Reason through a health or route decision…"
                    : "Message Mitair"
            }
            placeholderTextColor="#93A3A8"
            style={styles.promptComposerInput}
            onSubmitEditing={() => send()}
            returnKeyType="send"
            multiline
          />
          <View style={styles.promptComposerActions}>
            <View style={styles.promptComposerTools}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Attach environmental photo"
                style={styles.promptToolButton}
                onPress={pickCopilotImage}
              >
                <Icon name="camera" size={18} color="#B5C1C5" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Toggle environmental search mode"
                accessibilityState={{ selected: composerMode === "search" }}
                style={[styles.promptModeButton, composerMode === "search" && styles.promptModeSearchActive]}
                onPress={() => setComposerMode((mode) => (mode === "search" ? null : "search"))}
              >
                <Icon name="search" size={17} color={composerMode === "search" ? "#6DD0EA" : "#B5C1C5"} />
                {composerMode === "search" ? <Text style={styles.promptModeSearchText}>Search</Text> : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Toggle deep reasoning mode"
                accessibilityState={{ selected: composerMode === "think" }}
                style={[styles.promptModeButton, composerMode === "think" && styles.promptModeThinkActive]}
                onPress={() => setComposerMode((mode) => (mode === "think" ? null : "think"))}
              >
                <Icon name="sparkles" size={17} color={composerMode === "think" ? "#C2A4FF" : "#B5C1C5"} />
                {composerMode === "think" ? <Text style={styles.promptModeThinkText}>Think</Text> : null}
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sending
                  ? "Generating response"
                  : value.trim() || attachment
                    ? "Send question"
                    : listening
                      ? "Stop voice input"
                      : "Start voice input"
              }
              disabled={sending}
              style={[
                styles.promptSubmitButton,
                (value.trim() || attachment) && styles.promptSubmitReady,
                listening && styles.promptSubmitListening,
              ]}
              onPress={() =>
                value.trim() || attachment ? send() : toggleVoice()
              }
            >
              {sending ? (
                <ActivityIndicator size="small" color="#102C3D" />
              ) : (
                <Icon
                  name={value.trim() || attachment ? "send" : listening ? "stop" : "microphone"}
                  size={19}
                  color={value.trim() || attachment ? "#102C3D" : listening ? "#FFFFFF" : "#DDE5E7"}
                />
              )}
            </Pressable>
          </View>
        </View>
        <Text style={styles.copilotDisclaimer}>
          Copilot can make mistakes. Forecast guidance is not medical advice.
        </Text>
      </Card>
    </View>
  );
}

function SeverityReviewDeck({
  reports,
  onVote,
  canReview,
}: {
  reports: CommunityReport[];
  onVote: (id: string, verdict: "confirm" | "reject") => void;
  canReview: boolean;
}) {
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const reviewable = reports.filter(
    (report) =>
      report.status === "Unverified" && !reviewedIds.includes(report.id),
  );
  const [reviewIndex, setReviewIndex] = useState(0);
  const [score, setScore] = useState(0);
  const position = useRef(new Animated.ValueXY()).current;
  const activeReport = reviewable[reviewIndex % Math.max(reviewable.length, 1)];
  const classify = (severe: boolean) => {
    if (!activeReport) return;
    if (!canReview) {
      onVote(activeReport.id, severe ? "confirm" : "reject");
      return;
    }
    Animated.timing(position, {
      toValue: { x: severe ? 520 : -520, y: 18 },
      duration: 240,
      useNativeDriver: true,
    }).start(() => {
      onVote(activeReport.id, severe ? "confirm" : "reject");
      setScore((value) => value + 10);
      setReviewedIds((items) => [...items, activeReport.id]);
      setReviewIndex((value) => value + 1);
      position.setValue({ x: 0, y: 0 });
    });
  };
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: Animated.event(
          [null, { dx: position.x, dy: position.y }],
          { useNativeDriver: false },
        ),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx > 90) classify(true);
          else if (gesture.dx < -90) classify(false);
          else
            Animated.spring(position, {
              toValue: { x: 0, y: 0 },
              useNativeDriver: true,
              damping: 17,
              stiffness: 220,
            }).start();
        },
      }),
    [activeReport?.id, canReview, onVote, position],
  );
  const rotate = position.x.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: ["-8deg", "0deg", "8deg"],
  });
  const severeOpacity = position.x.interpolate({
    inputRange: [0, 90],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const notSevereOpacity = position.x.interpolate({
    inputRange: [-90, 0],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  return (
    <LinearGradient colors={["#E5F4EC", "#EAF2F7"]} style={styles.reviewGame}>
      <View style={styles.reviewGameHeader}>
        <View>
          <Eyebrow>Community verification game</Eyebrow>
          <Text style={styles.reviewGameTitle}>Help the city judge real evidence</Text>
          <Text style={styles.reviewGameBody}>
            Swipe right for severe, left for not severe. Every vote goes to the moderation queue—never directly to a public alert.
          </Text>
          {!canReview ? (
            <Text style={styles.reviewSignInHint}>Sign in to submit classifications and earn XP.</Text>
          ) : null}
        </View>
        <View style={styles.reviewScore}>
          <Icon name="sparkles" size={17} color={colors.blueDark} />
          <Text style={styles.reviewScoreValue}>{score} XP</Text>
        </View>
      </View>
      <View style={styles.reviewProgressTrack}>
        <View
          style={[
            styles.reviewProgressFill,
            {
              width: `${reviewable.length ? Math.min(100, (reviewIndex / reviewable.length) * 100) : 100}%`,
            },
          ]}
        />
      </View>
      {activeReport ? (
        <>
          <View style={styles.reviewDeckStage}>
            <Animated.View
              {...panResponder.panHandlers}
              style={[
                styles.reviewSwipeCard,
                {
                  transform: [
                    { translateX: position.x },
                    { translateY: position.y },
                    { rotate },
                  ],
                },
              ]}
            >
              {activeReport.imageUri ? (
                <Image source={{ uri: activeReport.imageUri }} style={styles.reviewImage} />
              ) : (
                <LinearGradient colors={["#708B84", "#294653"]} style={styles.reviewImagePlaceholder}>
                  <View style={styles.reviewHazeOne} />
                  <View style={styles.reviewHazeTwo} />
                  <Icon name="camera" size={38} color="rgba(255,255,255,.78)" />
                  <Text style={styles.reviewPlaceholderText}>Photo evidence preview</Text>
                </LinearGradient>
              )}
              <Animated.View style={[styles.reviewVerdictStamp, styles.reviewSevereStamp, { opacity: severeOpacity }]}>
                <Text style={styles.reviewSevereText}>SEVERE</Text>
              </Animated.View>
              <Animated.View style={[styles.reviewVerdictStamp, styles.reviewNotSevereStamp, { opacity: notSevereOpacity }]}>
                <Text style={styles.reviewNotSevereText}>NOT SEVERE</Text>
              </Animated.View>
              <View style={styles.reviewCardCopy}>
                <Text style={styles.reviewCategory}>{activeReport.category}</Text>
                <Text numberOfLines={3} style={styles.reviewNote}>{activeReport.note}</Text>
                <Text style={styles.reviewLocation}>{activeReport.city} · approximate location</Text>
              </View>
            </Animated.View>
          </View>
          <View style={styles.reviewActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Not severe"
              style={({ pressed }) => [styles.reviewActionButton, styles.reviewActionNo, pressed && styles.reviewActionPressed]}
              onPress={() => classify(false)}
            >
              <Icon name="close" color={colors.unhealthy} />
              <Text style={styles.reviewActionNoText}>Not severe</Text>
            </Pressable>
            <Text style={styles.reviewSwipeHint}>swipe or tap</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Severe"
              style={({ pressed }) => [styles.reviewActionButton, styles.reviewActionYes, pressed && styles.reviewActionPressed]}
              onPress={() => classify(true)}
            >
              <Icon name="warning" color="#FFFFFF" />
              <Text style={styles.reviewActionYesText}>Severe</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <View style={styles.reviewComplete}>
          <View style={styles.reviewCompleteIcon}>
            <Icon name="check" size={36} color="#FFFFFF" />
          </View>
          <Text style={styles.reviewCompleteTitle}>Review queue complete</Text>
          <Text style={styles.reviewCompleteBody}>New unverified reports will appear here.</Text>
        </View>
      )}
    </LinearGradient>
  );
}

export function CommunityScreen({
  reports,
  city,
  canPost,
  onCreate,
  onVote,
  onViewImpact,
  onNotifySchool,
  onFindSaferRoute,
}: {
  reports: CommunityReport[];
  city: string;
  canPost: boolean;
  onCreate: () => void;
  onVote: (id: string, verdict: "confirm" | "reject") => void;
  onViewImpact: (report: CommunityReport) => void;
  onNotifySchool: (report: CommunityReport) => void;
  onFindSaferRoute: (report: CommunityReport) => void;
}) {
  const [filter, setFilter] = useState<"Nearby" | "Latest" | "Verified">(
    "Nearby",
  );
  const visible = reports
    .filter((report) =>
      filter === "Verified"
        ? report.status !== "Unverified"
        : filter === "Nearby"
          ? report.city.toLowerCase() === city.toLowerCase()
          : true,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Community reports"
        title="Local evidence, verified together."
        body="Reports protect author privacy, disclose verification level and never show a contributor’s exact private location."
      />
      <View style={styles.communityTop}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillRow}
        >
          {(["Nearby", "Latest", "Verified"] as const).map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: filter === item }}
              key={item}
              style={[
                styles.filterPill,
                filter === item && styles.filterPillDark,
              ]}
              onPress={() => setFilter(item)}
            >
              <Text
                style={[
                  styles.filterPillText,
                  filter === item && styles.filterPillTextLight,
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Button
          label={canPost ? "Report pollution" : "Sign in to report"}
          onPress={onCreate}
          icon="plus"
        />
      </View>
      <SeverityReviewDeck reports={reports} onVote={onVote} canReview={canPost} />
      {visible.length ? (
        <View style={styles.reportGrid}>
          {visible.map((report) => (
            <Card key={report.id} style={styles.reportCard}>
              <View style={styles.reportHeader}>
                <View style={styles.reportCategoryIcon}>
                  <Icon name="warning" color={colors.sensitive} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.reportCategory}>{report.category}</Text>
                  <Text style={styles.reportAuthor}>
                    {report.anonymous ? "Anonymous" : report.author} ·{" "}
                    {new Intl.RelativeTimeFormat("en", {
                      numeric: "auto",
                    }).format(
                      -Math.max(
                        1,
                        Math.round(
                          (Date.now() - new Date(report.createdAt).getTime()) /
                            3600000,
                        ),
                      ),
                      "hour",
                    )}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    report.status !== "Unverified" && styles.statusVerified,
                  ]}
                >
                  <Text style={styles.statusText}>{report.status}</Text>
                </View>
              </View>
              {report.imageUri ? (
                <Image
                  source={{ uri: report.imageUri }}
                  style={styles.reportImage}
                />
              ) : null}
              <Text style={styles.reportNote}>
                {report.note || "No additional description."}
              </Text>
              <Text style={styles.reportLocation}>
                {report.city} · approximate public location
              </Text>
              {report.impact ? (
                <ImpactResultCard
                  impact={report.impact}
                  onViewImpact={() => onViewImpact(report)}
                  onNotifySchool={() => onNotifySchool(report)}
                  onFindSaferRoute={() => onFindSaferRoute(report)}
                />
              ) : null}
              <View style={styles.reportStats}>
                <Text style={styles.reportStat}>
                  {report.confirmations} confirmed
                </Text>
                <Text style={styles.reportStat}>
                  {report.rejects} not there
                </Text>
              </View>
              <View style={styles.buttonRow}>
                <Button
                  label="Confirm"
                  onPress={() => onVote(report.id, "confirm")}
                  tone="secondary"
                  compact
                  icon="check"
                />
                <Button
                  label="Not there"
                  onPress={() => onVote(report.id, "reject")}
                  tone="ghost"
                  compact
                />
              </View>
            </Card>
          ))}
        </View>
      ) : (
        <Card style={styles.emptyState}>
          <Icon name="community" size={36} color={colors.blueDark} />
          <Text style={styles.emptyTitle}>No reports in this view</Text>
          <Text style={styles.emptyText}>
            Try Latest, or contribute a careful report if you observe a local
            environmental issue.
          </Text>
        </Card>
      )}
    </View>
  );
}

export function AnalyticsScreen({
  selected,
  history,
  loading,
  onReload,
  world,
  apiBaseUrl,
  exposureReductions = [],
  reports = [],
  plan = "Free",
}: {
  selected: Station;
  history: HistoryResponse | null;
  loading: boolean;
  onReload: () => void;
  world: WorldOverview;
  apiBaseUrl: string;
  exposureReductions?: number[];
  reports?: CommunityReport[];
  plan?: PlanTier;
}) {
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [modelEval, setModelEval] = useState<ModelEvaluation | null>(null);
  const [modelEvalError, setModelEvalError] = useState(false);
  const [exposureHistory, setExposureHistory] = useState<ExposureSnapshotRow[]>([]);
  useEffect(() => {
    let alive = true;
    fetchModelEvaluation(apiBaseUrl)
      .then((data) => {
        if (alive) setModelEval(data);
      })
      .catch(() => {
        if (alive) setModelEvalError(true);
      });
    return () => {
      alive = false;
    };
  }, [apiBaseUrl]);
  // P4: real multi-day exposure history (Plus tier) from persisted snapshots.
  useEffect(() => {
    if (!planAllows(plan, "Plus")) return;
    let alive = true;
    fetchExposureHistory(14)
      .then((rows) => {
        if (alive) setExposureHistory(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [plan]);

  // Session demo metrics (not production statistics).
  const avgAvoidableReduction = exposureReductions.length
    ? Math.round(
        exposureReductions.reduce((sum, value) => sum + value, 0) /
          exposureReductions.length,
      )
    : null;
  const leadTimes = reports
    .filter((report) => report.impact && report.impact.at_risk_places.length)
    .map((report) =>
      Math.min(
        ...report.impact!.at_risk_places.map((entry) => entry.horizon_minutes),
      ),
    );
  const avgLeadTime = leadTimes.length
    ? Math.round(leadTimes.reduce((sum, value) => sum + value, 0) / leadTimes.length)
    : null;
  const modelEvalMaxMae = modelEval
    ? Math.max(
        ...modelEval.horizons.flatMap((h) => [h.mae, h.baseline_mae]),
        1,
      )
    : 1;
  const analyticsMotion = useRef(new Animated.Value(1)).current;
  const daily = useMemo(() => {
    const groups = new Map<string, number[]>();
    (history?.values ?? []).forEach((point) => {
      const day = point.time.slice(0, 10);
      groups.set(day, [...(groups.get(day) ?? []), point.aqi]);
    });
    return Array.from(groups.entries())
      .map(([day, values]) => ({
        day,
        average: Math.round(
          values.reduce((a, b) => a + b, 0) / Math.max(values.length, 1),
        ),
        max: Math.max(...values),
        min: Math.min(...values),
      }))
      .slice(-7);
  }, [history]);
  const values = history?.values ?? [];
  const average = values.length
    ? Math.round(
        values.reduce((sum, item) => sum + item.aqi, 0) / values.length,
      )
    : selected.aqi;
  const peak = values.length
    ? Math.max(...values.map((item) => item.aqi))
    : selected.aqi;
  const unsafeHours = values.filter((item) => item.aqi > 100).length;
  const cleanHours = values.filter((item) => item.aqi <= 50).length;
  const cleanShare = values.length ? Math.round((cleanHours / values.length) * 100) : 0;
  const minimum = values.length
    ? Math.min(...values.map((item) => item.aqi))
    : selected.aqi;
  const trend = daily.length > 1 ? daily[daily.length - 1].average - daily[0].average : 0;
  const selectedDay = daily[Math.min(selectedDayIndex, Math.max(daily.length - 1, 0))];
  const pollutantAverages = [
    ["PM2.5", values.length ? values.reduce((sum, item) => sum + item.pm25, 0) / values.length : selected.pm25],
    ["PM10", values.length ? values.reduce((sum, item) => sum + item.pm10, 0) / values.length : selected.pm10 ?? 0],
    ["NO₂", values.length ? values.reduce((sum, item) => sum + item.no2, 0) / values.length : 0],
    ["O₃", values.length ? values.reduce((sum, item) => sum + item.ozone, 0) / values.length : 0],
  ] as const;
  const pollutantMax = Math.max(...pollutantAverages.map(([, value]) => value), 1);
  const chooseAnalyticsDay = (index: number) => {
    setSelectedDayIndex(index);
    analyticsMotion.setValue(0);
    Animated.spring(analyticsMotion, {
      toValue: 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
    }).start();
  };
  const cleanerWorld = world.points.filter(
    (point) => point.aqi < selected.aqi,
  ).length;
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Historical analytics"
        title={`${selected.city ?? selected.name} trends`}
        body="Seven days of available CAMS grid history, summarized without pretending it is a physical station record."
      />
      <View style={styles.analyticsMetrics}>
        <Card style={styles.analyticsMetric}>
          <Text style={styles.analyticsValue}>{average}</Text>
          <Text style={styles.analyticsLabel}>average AQI</Text>
        </Card>
        <Card style={styles.analyticsMetric}>
          <Text style={styles.analyticsValue}>{peak}</Text>
          <Text style={styles.analyticsLabel}>maximum AQI</Text>
        </Card>
        <Card style={styles.analyticsMetric}>
          <Text style={styles.analyticsValue}>{unsafeHours}</Text>
          <Text style={styles.analyticsLabel}>hours above 100</Text>
        </Card>
        <Card style={styles.analyticsMetric}>
          <Text style={styles.analyticsValue}>{cleanShare}%</Text>
          <Text style={styles.analyticsLabel}>clean-air hours</Text>
        </Card>
      </View>
      {!planAllows(plan, "Schools") ? (
        <PlanUpsell
          requiredLabel="Mitair for Schools / Cities"
          title="Model evaluation & city-wide incident analytics"
          features={[
            "Model evaluation dashboard (MAE/RMSE vs baseline per horizon)",
            "City incident map and risk districts",
            "Complaint analytics and early event detection",
            "API access and data export",
          ]}
        />
      ) : (
      <Card>
        <SectionTitle
          eyebrow="Model evaluation"
          title="Forecast MAE vs baseline"
        />
        {modelEval ? (
          <>
            <View style={styles.evalLegend}>
              <View style={styles.evalLegendItem}>
                <View style={[styles.evalSwatch, { backgroundColor: colors.blue }]} />
                <Text style={styles.evalLegendText}>Mitair model</Text>
              </View>
              <View style={styles.evalLegendItem}>
                <View style={[styles.evalSwatch, { backgroundColor: colors.soft }]} />
                <Text style={styles.evalLegendText}>Persistence baseline</Text>
              </View>
            </View>
            <View style={styles.evalChartRow}>
              {modelEval.horizons.map((horizon) => (
                <View key={horizon.horizon_hours} style={styles.evalCol}>
                  <View style={styles.evalBars}>
                    <View
                      style={[
                        styles.evalBar,
                        {
                          height: 8 + (horizon.baseline_mae / modelEvalMaxMae) * 120,
                          backgroundColor: colors.soft,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.evalBar,
                        {
                          height: 8 + (horizon.mae / modelEvalMaxMae) * 120,
                          backgroundColor: colors.blue,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.evalImprovement}>
                    −{horizon.improvement_pct}%
                  </Text>
                  <Text style={styles.evalColLabel}>{horizon.horizon_hours}h</Text>
                </View>
              ))}
            </View>
            <Text style={styles.evalCaption}>
              MAE (µg/m³ PM2.5) on the held-out test split · lower is better.
              Real evaluation from {modelEval.source}.
            </Text>
          </>
        ) : modelEvalError ? (
          <Text style={styles.cardBody}>Model evaluation is unavailable right now.</Text>
        ) : (
          <Text style={styles.cardBody}>Loading model evaluation…</Text>
        )}
      </Card>
      )}
      <Card>
        <SectionTitle eyebrow="Impact" title="Session demo metrics" />
        <View style={styles.demoBadge}>
          <Text style={styles.demoBadgeText}>Session demo metric · not a production statistic</Text>
        </View>
        <View style={styles.impactRow}>
          <View style={styles.impactMetric}>
            <Text style={styles.impactValue}>
              {avgAvoidableReduction != null ? `${avgAvoidableReduction}%` : "—"}
            </Text>
            <Text style={styles.impactLabel}>
              average avoidable exposure reduction
            </Text>
          </View>
          <View style={styles.impactMetric}>
            <Text style={styles.impactValue}>
              {avgLeadTime != null ? `${avgLeadTime} min` : "—"}
            </Text>
            <Text style={styles.impactLabel}>average incident alert lead time</Text>
          </View>
        </View>
        <Text style={styles.evalCaption}>
          {avgAvoidableReduction == null && avgLeadTime == null
            ? "Use Reduce My Exposure and submit an incident report this session to populate these."
            : "Aggregated from your Reduce My Exposure suggestions and triggered incident predictions this session only."}
        </Text>
      </Card>
      {!planAllows(plan, "Plus") ? (
        <PlanUpsell
          requiredLabel="Mitair Plus"
          title="Multi-day history & exposure analytics"
          features={[
            "Exposure and air-quality history beyond today",
            "Multiple family profiles and saved itineraries",
            "Personal exposure score with saved routes",
            "Extended forecasts and analytics",
          ]}
        />
      ) : (
      <>
      <Card>
        <SectionTitle eyebrow="Exposure history" title="Your recent exposure" />
        {exposureHistory.length ? (
          exposureHistory.slice(0, 10).map((row) => (
            <View key={row.id} style={styles.exposureHistoryRow}>
              <Text style={styles.exposureHistoryDate}>
                {new Intl.DateTimeFormat(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                }).format(new Date(row.created_at))}
              </Text>
              <Text style={styles.exposureHistoryScore}>{row.score}/100 · {row.level}</Text>
              {row.total_estimated_reduction_pct != null ? (
                <Text style={styles.exposureHistoryReduction}>
                  −{row.total_estimated_reduction_pct}% avoidable
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.cardBody}>
            No saved exposure snapshots yet. Open “Reduce My Exposure” to record
            one; your multi-day history builds here.
          </Text>
        )}
      </Card>
      <Card>
        <SectionTitle
          eyebrow="7 day view"
          title="Daily AQI pattern"
          action="Refresh"
          onAction={onReload}
        />
        {loading ? (
          <View style={styles.emptyInline}>
            <ActivityIndicator color={colors.blue} />
            <Text style={styles.emptyText}>Loading historical conditions…</Text>
          </View>
        ) : daily.length ? (
          <>
            {selectedDay ? (
              <Animated.View
                style={[
                  styles.analyticsDayFocus,
                  {
                    opacity: analyticsMotion,
                    transform: [
                      {
                        translateY: analyticsMotion.interpolate({
                          inputRange: [0, 1],
                          outputRange: [7, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View>
                  <Text style={styles.analyticsDayName}>
                    {new Intl.DateTimeFormat(undefined, {
                      weekday: "long",
                      month: "short",
                      day: "numeric",
                    }).format(new Date(selectedDay.day))}
                  </Text>
                  <Text style={styles.analyticsDayRange}>
                    Range {selectedDay.min}–{selectedDay.max} AQI
                  </Text>
                </View>
                <View style={styles.analyticsDayAverage}>
                  <Text style={styles.analyticsDayAverageValue}>{selectedDay.average}</Text>
                  <Text style={styles.analyticsDayAverageLabel}>daily average</Text>
                </View>
              </Animated.View>
            ) : null}
            <View style={styles.dailyChart}>
            {daily.map((item, index) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.day}, average AQI ${item.average}, range ${item.min} to ${item.max}`}
                accessibilityState={{ selected: selectedDayIndex === index }}
                key={item.day}
                style={[
                  styles.dailyChartCell,
                  selectedDayIndex === index && styles.dailyChartCellActive,
                ]}
                onPress={() => chooseAnalyticsDay(index)}
              >
                <Text style={styles.dailyChartValue}>{item.average}</Text>
                <View
                  style={[
                    styles.dailyChartBar,
                    {
                      height: 45 + Math.min(item.average, 180),
                      backgroundColor: aqiColor(item.average),
                    },
                  ]}
                />
                <Text style={styles.dailyChartLabel}>
                  {new Intl.DateTimeFormat(undefined, {
                    weekday: "short",
                  }).format(new Date(item.day))}
                </Text>
              </Pressable>
            ))}
            </View>
            <Text style={styles.forecastInteractionHint}>
              Tap a day to inspect its full range and average.
            </Text>
          </>
        ) : (
          <View style={styles.emptyState}>
            <Icon name="chart" color={colors.blueDark} size={34} />
            <Text style={styles.emptyTitle}>
              History is temporarily limited
            </Text>
            <Text style={styles.emptyText}>
              Current and forecast conditions remain available. Try the provider
              again.
            </Text>
            <Button label="Try again" onPress={onReload} tone="secondary" />
          </View>
        )}
        <Text style={styles.sourceBlock}>
          Source: {history?.source ?? "Open-Meteo CAMS"}. Values are regional
          atmospheric estimates.
        </Text>
      </Card>
      </>
      )}
      <View style={styles.twoColumn}>
        <Card style={styles.flexCard}>
          <SectionTitle eyebrow="Pollutant profile" title="What shaped the week" />
          <View style={styles.pollutantMix}>
            {pollutantAverages.map(([label, value]) => (
              <View key={label} style={styles.pollutantMixRow}>
                <Text style={styles.pollutantMixLabel}>{label}</Text>
                <View style={styles.pollutantMixTrack}>
                  <View
                    style={[
                      styles.pollutantMixFill,
                      { width: `${Math.max(4, (value / pollutantMax) * 100)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.pollutantMixValue}>{value.toFixed(1)}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.sourceBlock}>
            Relative weekly averages; units vary by pollutant. Use this for pattern comparison, not diagnosis.
          </Text>
        </Card>
        <Card style={styles.flexCard}>
          <SectionTitle eyebrow="Pattern signals" title="Useful, not noisy" />
          <View style={styles.analyticsSignalGrid}>
            <View style={styles.analyticsSignal}>
              <Icon name={trend > 0 ? "warning" : "check"} color={trend > 0 ? colors.sensitive : colors.good} />
              <Text style={styles.analyticsSignalValue}>{trend > 0 ? "+" : ""}{trend}</Text>
              <Text style={styles.analyticsSignalLabel}>AQI change across the week</Text>
            </View>
            <View style={styles.analyticsSignal}>
              <Icon name="sparkles" color={colors.blueDark} />
              <Text style={styles.analyticsSignalValue}>{minimum}</Text>
              <Text style={styles.analyticsSignalLabel}>cleanest observed hour</Text>
            </View>
            <View style={styles.analyticsSignal}>
              <Icon name="map" color={colors.blueDark} />
              <Text style={styles.analyticsSignalValue}>{cleanerWorld}/{world.points.length}</Text>
              <Text style={styles.analyticsSignalLabel}>tracked cities cleaner now</Text>
            </View>
          </View>
        </Card>
      </View>
      <Card>
        <SectionTitle eyebrow="AI summary" title="What changed?" />
        <Text style={styles.summaryText}>
          {average <= selected.aqi
            ? `Current AQI (${selected.aqi}) is above the seven-day estimated average (${average}). Consider moving outdoor activity to the lowest forecast window.`
            : `Current AQI (${selected.aqi}) is below the seven-day estimated average (${average}). Conditions have improved, but sensitive profiles should still watch hourly changes.`}
        </Text>
        <DataBadge
          kind="Generated summary"
          confidence="Based on disclosed metrics"
        />
      </Card>
    </View>
  );
}

const SCHOOL_STATUS_COLOR: Record<string, string> = {
  Normal: colors.good,
  Caution: colors.sensitive,
  "Move Indoors": colors.unhealthy,
};

export function SchoolScreen({
  selected,
  detail,
  followed,
  onFollow,
  onAlert,
  reports,
  schools = [],
  schoolStatuses = {},
  followedSchoolKeys = [],
  notifications = [],
  onToggleFollowSchool,
  onNotifySchool,
}: {
  selected: Station;
  detail: CityDetail | null;
  followed: boolean;
  onFollow: () => void;
  onAlert: () => void;
  reports: CommunityReport[];
  schools?: School[];
  schoolStatuses?: Record<string, SchoolStatus>;
  followedSchoolKeys?: string[];
  notifications?: SchoolNotification[];
  onToggleFollowSchool?: (schoolKey: string) => void;
  onNotifySchool?: (schoolKey: string, message: string, reportId?: string) => void;
}) {
  const schoolAqi = detail?.hourly[4]?.aqi ?? selected.aqi;
  const status =
    schoolAqi <= 50
      ? "Outdoor Activities Recommended"
      : schoolAqi <= 100
        ? "Outdoor Activities With Caution"
        : schoolAqi <= 150
          ? "Reduce Intense Activity"
          : schoolAqi <= 200
            ? "Move Activities Indoors"
            : "Avoid Outdoor Activity";
  const schoolIncidents = reports.filter(
    (report) =>
      report.city.toLowerCase() ===
        (selected.city ?? selected.name).toLowerCase() &&
      report.status !== "Unverified",
  );
  const share = () =>
    Share.share({
      message: `Mitair School Safety — ${selected.city ?? selected.name}: ${schoolAqi} forecast AQI. ${status}. Source: Open-Meteo CAMS estimate.`,
    });
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="School Safety"
        title="Safer school-day decisions."
        body="A parent and school view that combines the hourly forecast, nearby verified incidents and clear activity guidance."
      />
      <View style={styles.schoolHero}>
        <View style={styles.schoolHeroCopy}>
          <Eyebrow>School day outlook</Eyebrow>
          <Text style={styles.schoolTitle}>
            {selected.city ?? selected.name} Community School
          </Text>
          <Text style={styles.schoolStatus}>{status}</Text>
          <Text style={styles.schoolBody}>
            {schoolAqi > 100
              ? "Move high-intensity physical education indoors during the forecast peak."
              : "Normal outdoor activity is reasonable; sensitive children can take additional breaks."}
          </Text>
          <View style={styles.buttonRow}>
            <Button
              label={followed ? "Following school" : "Follow school"}
              onPress={onFollow}
              icon={followed ? "check" : "plus"}
            />
            <Button
              label="Share with school"
              onPress={share}
              tone="secondary"
              icon="share"
            />
          </View>
        </View>
        <View
          style={[styles.schoolAqi, { backgroundColor: aqiColor(schoolAqi) }]}
        >
          <Text style={styles.schoolAqiNumber}>{schoolAqi}</Text>
          <Text style={styles.schoolAqiUnit}>forecast AQI</Text>
        </View>
      </View>
      <Card>
        <SectionTitle
          eyebrow="Class schedule"
          title="Activity safety by time"
        />
        {detail?.hourly.slice(0, 8).map((item, index) => (
          <View key={`${item.time}-${index}`} style={styles.schoolHour}>
            <Text style={styles.schoolHourTime}>{formatHour(item.time)}</Text>
            <View style={styles.flex}>
              <Text style={styles.schoolHourName}>
                {index < 2
                  ? "Arrival"
                  : index < 5
                    ? "Classes & recess"
                    : "Sports / pickup"}
              </Text>
              <Text style={styles.schoolHourAdvice}>
                {item.aqi > 150
                  ? "Indoors"
                  : item.aqi > 100
                    ? "Reduce intensity"
                    : item.aqi > 50
                      ? "Use caution"
                      : "Outdoor recommended"}
              </Text>
            </View>
            <View
              style={[styles.aqiChip, { backgroundColor: aqiColor(item.aqi) }]}
            >
              <Text style={styles.aqiChipText}>{item.aqi}</Text>
            </View>
          </View>
        )) ?? (
          <Text style={styles.cardBody}>
            Hourly school forecast is loading.
          </Text>
        )}
      </Card>
      <View style={styles.twoColumn}>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Parent alerts"
            title="Notify when plans should change"
          />
          <Text style={styles.cardBody}>
            Follow this school and use a lower threshold for children or asthma
            profiles.
          </Text>
          <Button
            label="Configure school alert"
            onPress={onAlert}
            icon="bell"
          />
        </Card>
        <Card style={styles.flexCard}>
          <SectionTitle
            eyebrow="Nearby incidents"
            title={
              schoolIncidents.length
                ? `${schoolIncidents.length} verified nearby`
                : "No verified incidents"
            }
          />
          {schoolIncidents.slice(0, 2).map((report) => (
            <View key={report.id} style={styles.placeRow}>
              <Icon name="warning" color={colors.sensitive} />
              <View style={styles.flex}>
                <Text style={styles.placeName}>{report.category}</Text>
                <Text style={styles.placeMeta}>
                  {report.confirmations} confirmations
                </Text>
              </View>
            </View>
          ))}
          {!schoolIncidents.length ? (
            <Text style={styles.cardBody}>
              Community reports are still visible in the Community section,
              including unverified evidence.
            </Text>
          ) : null}
        </Card>
      </View>
      <Card>
        <SectionTitle
          eyebrow="Monitored schools"
          title="Live school-day status"
        />
        {schools.length ? (
          schools.map((school) => {
            const isFollowed = followedSchoolKeys.includes(school.school_key);
            const status = schoolStatuses[school.school_key];
            const statusColor = status
              ? SCHOOL_STATUS_COLOR[status.status] ?? colors.moderate
              : colors.soft;
            return (
              <View key={school.school_key} style={styles.monitoredSchool}>
                <View style={styles.monitoredHead}>
                  <View style={styles.flex}>
                    <View style={styles.monitoredNameRow}>
                      <Text style={styles.placeName}>{school.name}</Text>
                      {school.is_demo_seed ? (
                        <View style={styles.demoBadge}>
                          <Text style={styles.demoBadgeText}>Simulated demo data</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.placeMeta}>
                      {school.city} · {school.student_count} students
                    </Text>
                  </View>
                  <Button
                    label={isFollowed ? "Following" : "Follow"}
                    onPress={() => onToggleFollowSchool?.(school.school_key)}
                    icon={isFollowed ? "check" : "plus"}
                    tone={isFollowed ? "secondary" : "ghost"}
                    compact
                  />
                </View>
                {isFollowed ? (
                  status ? (
                    <View style={[styles.schoolStatusBanner, { backgroundColor: statusColor }]}>
                      <Text style={styles.schoolStatusBannerLabel}>{status.status}</Text>
                      <Text style={styles.schoolStatusBannerReason}>{status.reason}</Text>
                    </View>
                  ) : (
                    <Text style={styles.cardBody}>Checking current status…</Text>
                  )
                ) : null}
                {isFollowed && status && status.status !== "Normal" ? (
                  <Button
                    label="Notify parents"
                    onPress={() =>
                      onNotifySchool?.(
                        school.school_key,
                        `${school.name}: ${status.status}. ${status.reason}`,
                      )
                    }
                    icon="bell"
                    tone="secondary"
                    compact
                  />
                ) : null}
              </View>
            );
          })
        ) : (
          <Text style={styles.cardBody}>
            School registry is loading. Simulated demo schools appear here.
          </Text>
        )}
      </Card>
      <Card>
        <SectionTitle
          eyebrow="Parent notifications"
          title={
            notifications.length
              ? `${notifications.length} sent`
              : "No notifications sent yet"
          }
        />
        {notifications.length ? (
          notifications.map((item) => (
            <View key={item.id} style={styles.notificationRow}>
              <Icon name="bell" size={16} color={colors.blueDark} />
              <View style={styles.flex}>
                <Text style={styles.notificationMessage}>{item.message}</Text>
                <Text style={styles.notificationMeta}>
                  {new Intl.DateTimeFormat(undefined, {
                    hour: "numeric",
                    minute: "2-digit",
                  }).format(new Date(item.sent_at))}{" "}
                  · simulated demo channel
                </Text>
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.cardBody}>
            Use “Notify parents” on a non-normal school, or the Notify School
            action on a community report, to send a simulated alert.
          </Text>
        )}
      </Card>
    </View>
  );
}

export function SavedPlacesScreen({
  places,
  selected,
  onAdd,
  onDelete,
  onOpen,
  canEdit,
}: {
  places: SavedPlace[];
  selected: Station;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onOpen: (place: SavedPlace) => void;
  canEdit: boolean;
}) {
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Saved places"
        title="Monitor the places that matter."
        body="Home, school and work stay private to your account. Exact home coordinates are never shown publicly."
      />
      <Card style={styles.savedAdd}>
        <View style={styles.savedAddCopy}>
          <Icon name="saved" size={30} color={colors.blueDark} />
          <View>
            <Text style={styles.savedAddTitle}>
              Save {selected.city ?? selected.name}
            </Text>
            <Text style={styles.savedAddBody}>
              Current AQI {selected.aqi} · set a personal threshold
            </Text>
          </View>
        </View>
        <Button
          label={canEdit ? "Add this city" : "Sign in to save"}
          onPress={onAdd}
          icon="plus"
        />
      </Card>
      {places.length ? (
        <View style={styles.savedGrid}>
          {places.map((place) => (
            <Card key={place.id} style={styles.savedCard}>
              <View style={styles.savedCardTop}>
                <View
                  style={[
                    styles.savedPlaceIcon,
                    { backgroundColor: aqiColor(place.aqi) },
                  ]}
                >
                  <Icon
                    name={
                      place.type === "school"
                        ? "school"
                        : place.type === "park"
                          ? "park"
                          : "home"
                    }
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${place.name}`}
                  onPress={() => onDelete(place.id)}
                  style={styles.iconButton}
                >
                  <Icon name="trash" size={18} color={colors.unhealthy} />
                </Pressable>
              </View>
              <Text style={styles.savedName}>{place.name}</Text>
              <Text style={styles.savedLocation}>
                {place.city}, {place.country}
              </Text>
              <View style={styles.savedAqiRow}>
                <Text style={styles.savedAqi}>{place.aqi}</Text>
                <View>
                  <Text style={styles.savedStatus}>{aqiLabel(place.aqi)}</Text>
                  <Text style={styles.savedForecast}>
                    Alert above {place.alertThreshold} AQI
                  </Text>
                </View>
              </View>
              <Button
                label="Open place"
                onPress={() => onOpen(place)}
                tone="secondary"
              />
            </Card>
          ))}
        </View>
      ) : (
        <Card style={styles.emptyState}>
          <Icon name="saved" size={36} color={colors.blueDark} />
          <Text style={styles.emptyTitle}>No saved places yet</Text>
          <Text style={styles.emptyText}>
            Save the current city, then configure a threshold for home, school
            or work.
          </Text>
          <Button
            label={canEdit ? "Save current city" : "Sign in to continue"}
            onPress={onAdd}
          />
        </Card>
      )}
    </View>
  );
}

export function AlertsScreen({
  alerts,
  places,
  canEdit,
  onCreate,
  onToggle,
  onDelete,
}: {
  alerts: SmartAlert[];
  places: SavedPlace[];
  canEdit: boolean;
  onCreate: () => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Smart alerts"
        title="Important changes, without the noise."
        body="Thresholds are specific to each saved place and health profile. Quiet hours and delivery channels remain under your control."
      />
      <Card style={styles.alertSummary}>
        <View>
          <Eyebrow>Alert status</Eyebrow>
          <Text style={styles.alertSummaryTitle}>
            {alerts.filter((item) => item.enabled).length} active rules
          </Text>
          <Text style={styles.alertSummaryBody}>
            {places.length} places available for monitoring
          </Text>
        </View>
        <Button
          label={canEdit ? "Create alert" : "Sign in to enable"}
          onPress={onCreate}
          icon="plus"
        />
      </Card>
      {alerts.length ? (
        <View style={styles.alertList}>
          {alerts.map((alert) => (
            <Card key={alert.id} style={styles.alertRow}>
              <View style={styles.alertIcon}>
                <Icon name="bell" color={colors.blueDark} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.alertName}>{alert.label}</Text>
                <Text style={styles.alertMeta}>
                  {alert.kind.replace("-", " ")} · threshold {alert.threshold}{" "}
                  AQI
                </Text>
              </View>
              <Switch
                accessibilityLabel={`${alert.label} enabled`}
                value={alert.enabled}
                onValueChange={() => onToggle(alert.id)}
                trackColor={{ false: colors.line, true: "#8EC9E8" }}
                thumbColor={alert.enabled ? colors.blue : "#FFFFFF"}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Delete ${alert.label}`}
                onPress={() => onDelete(alert.id)}
                style={styles.iconButton}
              >
                <Icon name="trash" size={18} color={colors.unhealthy} />
              </Pressable>
            </Card>
          ))}
        </View>
      ) : (
        <Card style={styles.emptyState}>
          <Icon name="alerts" size={36} color={colors.blueDark} />
          <Text style={styles.emptyTitle}>No alert rules yet</Text>
          <Text style={styles.emptyText}>
            Save a place first, then choose a danger, forecast, improvement or
            school threshold.
          </Text>
          <Button
            label={canEdit ? "Create first alert" : "Sign in to create alerts"}
            onPress={onCreate}
          />
        </Card>
      )}
    </View>
  );
}

const healthOptions: Array<[HealthTag, string]> = [
  ["general", "General monitoring"],
  ["child", "Child"],
  ["older-adult", "Older family member"],
  ["asthma", "Asthma"],
  ["allergies", "Allergies"],
  ["athlete", "Athlete"],
  ["pregnancy", "Pregnancy"],
];

export function ProfileScreen({
  session,
  profile,
  onProfile,
  onAuth,
  onSignOut,
  onNavigate,
}: {
  session: Session | null;
  profile: ProductProfile;
  onProfile: (profile: ProductProfile) => void;
  onAuth: () => void;
  onSignOut: () => void;
  onNavigate: Navigate;
}) {
  const toggleHealth = (tag: HealthTag) =>
    onProfile({
      ...profile,
      healthTags: profile.healthTags.includes(tag)
        ? profile.healthTags.filter((item) => item !== tag)
        : [...profile.healthTags, tag],
    });
  const more: Array<[AirTab, string, IconName]> = [
    ["forecast", "Forecast", "forecast"],
    ["routes", "Safe routes", "routes"],
    ["analytics", "Analytics", "analytics"],
    ["school", "School Safety", "school"],
    ["saved", "Saved places", "saved"],
    ["alerts", "Alerts", "alerts"],
  ];
  return (
    <View style={styles.screenGap}>
      <ScreenIntro
        eyebrow="Profile & settings"
        title={
          session
            ? `Protecting ${profile.name}`
            : "Explore now, personalize when ready."
        }
        body="Health preferences tune guidance only. They are not used for diagnosis and stay private to your account."
      />
      <View style={styles.profileGrid}>
        <Card style={styles.profileCard}>
          <View style={styles.profileIdentity}>
            <View style={styles.profileAvatar}>
              <Text style={styles.profileAvatarText}>
                {profile.name.slice(0, 2).toUpperCase()}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.profileName}>{profile.name}</Text>
              <Text style={styles.profileEmail}>
                {session?.user.email ?? "Guest mode"}
              </Text>
            </View>
          </View>
          {session ? (
            <Button
              label="Sign out"
              onPress={onSignOut}
              tone="danger"
              icon="logout"
            />
          ) : (
            <Button
              label="Sign in or create account"
              onPress={onAuth}
              icon="profile"
            />
          )}
        </Card>
        <Card style={styles.profileCard}>
          <SectionTitle eyebrow="Preferences" title="Region & standards" />
          <Pressable
            accessibilityRole="button"
            style={styles.settingRow}
            onPress={() =>
              onProfile({
                ...profile,
                aqiStandard:
                  profile.aqiStandard === "US AQI"
                    ? "European AQI"
                    : profile.aqiStandard === "European AQI"
                      ? "WHO Guidelines"
                      : "US AQI",
              })
            }
          >
            <View>
              <Text style={styles.settingLabel}>AQI standard</Text>
              <Text style={styles.settingHint}>
                Values can differ by standard
              </Text>
            </View>
            <Text style={styles.settingValue}>{profile.aqiStandard}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={styles.settingRow}
            onPress={() =>
              onProfile({
                ...profile,
                language:
                  profile.language === "English"
                    ? "Русский"
                    : profile.language === "Русский"
                      ? "Қазақша"
                      : "English",
              })
            }
          >
            <View>
              <Text style={styles.settingLabel}>Language</Text>
              <Text style={styles.settingHint}>
                More languages ready for localization
              </Text>
            </View>
            <Text style={styles.settingValue}>{profile.language}</Text>
          </Pressable>
        </Card>
        <Card style={styles.profileCard}>
          <SectionTitle eyebrow="Plan" title="Subscription tier (demo)" />
          <View style={styles.planPillRow}>
            {(["Free", "Plus", "Schools", "Cities"] as const).map((tier) => (
              <Pressable
                key={tier}
                accessibilityRole="button"
                accessibilityState={{ selected: profile.plan === tier }}
                style={[
                  styles.planPill,
                  profile.plan === tier && styles.planPillActive,
                ]}
                onPress={() => onProfile({ ...profile, plan: tier })}
              >
                <Text
                  style={[
                    styles.planPillText,
                    profile.plan === tier && styles.planPillTextActive,
                  ]}
                >
                  {tier}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.settingHint}>
            Demo tier switch — no payment is processed. Plus unlocks history &
            analytics; Schools/Cities unlock model evaluation and city incident
            analytics.
          </Text>
        </Card>
      </View>
      <Card>
        <SectionTitle
          eyebrow="Health profile"
          title="Who should Mitair protect?"
        />
        <Text style={styles.cardBody}>
          Select all that apply. Recommendations become more cautious for
          sensitive profiles.
        </Text>
        <View style={styles.healthGrid}>
          {healthOptions.map(([tag, label]) => (
            <Pressable
              key={tag}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: profile.healthTags.includes(tag) }}
              style={[
                styles.healthOption,
                profile.healthTags.includes(tag) && styles.healthOptionActive,
              ]}
              onPress={() => toggleHealth(tag)}
            >
              <Icon
                name={profile.healthTags.includes(tag) ? "check" : "shield"}
                color={
                  profile.healthTags.includes(tag)
                    ? colors.blueDark
                    : colors.muted
                }
              />
              <Text
                style={[
                  styles.healthText,
                  profile.healthTags.includes(tag) && styles.healthTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>
      <Card>
        <SectionTitle eyebrow="More" title="All Mitair tools" />
        <View style={styles.moreGrid}>
          {more.map(([tab, label, icon]) => (
            <Pressable
              accessibilityRole="button"
              key={tab}
              style={styles.moreItem}
              onPress={() => onNavigate(tab)}
            >
              <View style={styles.moreIcon}>
                <Icon name={icon} color={colors.blueDark} />
              </View>
              <Text style={styles.moreLabel}>{label}</Text>
              <Icon name="chevron" size={16} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      </Card>
      <Card>
        <SectionTitle eyebrow="Privacy" title="You control your data" />
        <View style={styles.privacyRows}>
          {[
            "Exact home location is never public",
            "Anonymous community reporting is supported",
            "Health preferences are not medical records",
            "Account export and deletion are supported by Supabase",
          ].map((item) => (
            <View key={item} style={styles.reasonRow}>
              <Icon name="shield" size={17} color={colors.good} />
              <Text style={styles.reasonText}>{item}</Text>
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}

export function CityDetailModal({
  visible,
  selected,
  detail,
  onClose,
  onSave,
  onForecast,
  onCopilot,
}: {
  visible: boolean;
  selected: Station;
  detail: CityDetail | null;
  onClose: () => void;
  onSave: () => void;
  onForecast: () => void;
  onCopilot: () => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.fullModal}>
        <View style={styles.modalTop}>
          <View>
            <Eyebrow>City intelligence</Eyebrow>
            <Text accessibilityRole="header" style={styles.modalTitle}>
              {selected.city ?? selected.name}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close city details"
            style={styles.closeButton}
            onPress={onClose}
          >
            <Icon name="close" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.modalScroll}>
          <View
            style={[
              styles.cityModalHero,
              { backgroundColor: aqiColor(selected.aqi) },
            ]}
          >
            <Text style={styles.cityModalCountry}>
              {selected.country ?? selected.district}
            </Text>
            <Text style={styles.cityModalAqi}>{selected.aqi}</Text>
            <Text style={styles.cityModalStatus}>{aqiLabel(selected.aqi)}</Text>
            <Text style={styles.cityModalRank}>
              {detail
                ? `Rank ${detail.world_rank} of ${detail.world_city_count} tracked global cities`
                : "Loading global rank…"}
            </Text>
          </View>
          <View style={styles.cityDetailGrid}>
            <Card style={styles.flexCard}>
              <SectionTitle
                eyebrow="Pollutants"
                title="Current air composition"
              />
              <View style={styles.pollutantGrid}>
                {[
                  ["PM2.5", selected.pm25, "µg/m³"],
                  [
                    "PM10",
                    selected.pm10 ?? detail?.pollutants.pm10 ?? 0,
                    "µg/m³",
                  ],
                  [
                    "NO₂",
                    selected.no2 ?? detail?.pollutants.nitrogen_dioxide ?? 0,
                    "µg/m³",
                  ],
                  [
                    "O₃",
                    selected.ozone ?? detail?.pollutants.ozone ?? 0,
                    "µg/m³",
                  ],
                ].map(([label, value, unit]) => (
                  <View key={String(label)} style={styles.pollutantCell}>
                    <Text style={styles.pollutantValue}>
                      {Number(value).toFixed(1)}
                    </Text>
                    <Text style={styles.pollutantLabel}>
                      {label} {unit}
                    </Text>
                  </View>
                ))}
              </View>
            </Card>
            <Card style={styles.flexCard}>
              <SectionTitle
                eyebrow="Weather"
                title={selected.weather_label ?? "Current conditions"}
              />
              <View style={styles.pollutantGrid}>
                <Metric
                  value={`${Math.round(selected.temperature ?? 0)}°`}
                  label="temperature"
                  icon="temperature"
                />
                <Metric
                  value={`${Math.round(selected.humidity ?? 0)}%`}
                  label="humidity"
                  icon="droplet"
                />
                <Metric
                  value={`${Math.round(selected.wind_kph ?? 0)}`}
                  label="wind km/h"
                  icon="wind"
                />
                <Metric
                  value={`${Math.round(selected.precipitation ?? 0)}`}
                  label="rain mm"
                />
              </View>
            </Card>
          </View>
          <Card>
            <SectionTitle eyebrow="Prediction" title="PM2.5 horizons" />
            <View style={styles.predictionGrid}>
              {detail ? (
                ([1, 6, 12, 24] as const).map((horizon) => (
                  <View key={horizon} style={styles.predictionCell}>
                    <Text style={styles.predictionLabel}>+{horizon} hours</Text>
                    <Text style={styles.predictionValue}>
                      {detail.forecast[`h${horizon}`].toFixed(1)}
                    </Text>
                    <Text style={styles.predictionUnit}>µg/m³</Text>
                  </View>
                ))
              ) : (
                <ActivityIndicator color={colors.blue} />
              )}
            </View>
            <Text style={styles.sourceBlock}>
              Source: {detail?.forecast_source ?? "Open-Meteo CAMS forecast"}.
              The Almaty-specific model is never applied to other cities.
            </Text>
          </Card>
          <Card>
            <SectionTitle
              eyebrow="7 day weather"
              title="Plan around changing conditions"
            />
            {detail?.daily.map((day) => (
              <View key={day.date} style={styles.dailyRow}>
                <Text style={styles.dailyDay}>
                  {new Intl.DateTimeFormat(undefined, {
                    weekday: "short",
                  }).format(new Date(day.date))}
                </Text>
                <Text style={styles.dailyRain}>
                  {day.precipitation_probability}% rain
                </Text>
                <Text style={styles.dailyTemps}>
                  {Math.round(day.temperature_min)}° /{" "}
                  {Math.round(day.temperature_max)}°
                </Text>
              </View>
            )) ?? <ActivityIndicator color={colors.blue} />}
          </Card>
          <View style={styles.buttonStack}>
            <Button label="Save this place" onPress={onSave} icon="saved" />
            <Button
              label="Open full forecast"
              onPress={onForecast}
              tone="secondary"
              icon="forecast"
            />
            <Button
              label="Ask AI about this city"
              onPress={onCopilot}
              tone="ghost"
              icon="sparkles"
            />
          </View>
          <Text style={styles.modalDisclosure}>
            Measured, estimated and forecast values are labeled separately.
            Mitair does not invent precision where sensor coverage is
            limited.
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const reportCategories = [
  "Smoke",
  "Waste Burning",
  "Construction Dust",
  "Industrial Emission",
  "Chemical Odor",
  "Heavy Traffic Pollution",
  "Fire",
  "Water Pollution",
  "Illegal Dumping",
  "Other",
];

export function ReportModal({
  visible,
  city,
  latitude,
  longitude,
  author,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  city: string;
  latitude: number;
  longitude: number;
  author: string;
  onClose: () => void;
  onSubmit: (draft: {
    category: string;
    note: string;
    anonymous: boolean;
    imageUri?: string;
  }) => void;
}) {
  const [category, setCategory] = useState("Smoke");
  const [note, setNote] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [imageUri, setImageUri] = useState<string | undefined>();
  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.75,
    });
    if (!result.canceled) setImageUri(result.assets[0]?.uri);
  };
  const submit = () => {
    onSubmit({ category, note: note.trim(), anonymous, imageUri });
    setNote("");
    setImageUri(undefined);
    setAnonymous(false);
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheetScrim}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <View>
              <Eyebrow>Community report</Eyebrow>
              <Text accessibilityRole="header" style={styles.sheetTitle}>
                Report local conditions
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close report"
              style={styles.closeButton}
              onPress={onClose}
            >
              <Icon name="close" />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.sheetContent}>
            <Text style={styles.fieldLabel}>1. What did you observe?</Text>
            <View style={styles.categoryGrid}>
              {reportCategories.map((item) => (
                <Pressable
                  key={item}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: category === item }}
                  style={[
                    styles.categoryOption,
                    category === item && styles.categoryOptionActive,
                  ]}
                  onPress={() => setCategory(item)}
                >
                  <Text
                    style={[
                      styles.categoryText,
                      category === item && styles.categoryTextActive,
                    ]}
                  >
                    {item}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.fieldLabel}>2. Approximate location</Text>
            <Card style={styles.locationPrivacy}>
              <Icon name="location" color={colors.blueDark} />
              <View style={styles.flex}>
                <Text style={styles.locationPrivacyTitle}>{city}</Text>
                <Text style={styles.locationPrivacyBody}>
                  {latitude.toFixed(3)}, {longitude.toFixed(3)} · exact author
                  position is not public
                </Text>
              </View>
            </Card>
            <Text style={styles.fieldLabel}>3. Evidence and context</Text>
            <TextInput
              accessibilityLabel="Report description"
              value={note}
              onChangeText={setNote}
              placeholder="What can others verify?"
              placeholderTextColor={colors.soft}
              style={styles.reportInput}
              multiline
              maxLength={700}
            />
            <Pressable
              accessibilityRole="button"
              style={styles.photoButton}
              onPress={pickImage}
            >
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.photoPreview} />
              ) : (
                <>
                  <Icon name="camera" color={colors.blueDark} />
                  <Text style={styles.photoText}>Add an optional photo</Text>
                </>
              )}
            </Pressable>
            <Text style={styles.fieldLabel}>4. Privacy</Text>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: anonymous }}
              style={styles.anonymousRow}
              onPress={() => setAnonymous(!anonymous)}
            >
              <View
                style={[styles.checkbox, anonymous && styles.checkboxActive]}
              >
                {anonymous ? (
                  <Icon name="check" size={16} color="#FFFFFF" />
                ) : null}
              </View>
              <View>
                <Text style={styles.anonymousTitle}>Post anonymously</Text>
                <Text style={styles.anonymousBody}>
                  {anonymous
                    ? "Your public report will not show your name."
                    : `The report will show ${author}.`}
                </Text>
              </View>
            </Pressable>
            <Button
              label="Submit for verification"
              onPress={submit}
              disabled={!note.trim()}
              icon="send"
            />
            <Text style={styles.modalDisclosure}>
              Submitting adds an Unverified report. Community, sensor and
              official evidence can raise its verification level later.
            </Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function AlertModal({
  visible,
  places,
  selected,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  places: SavedPlace[];
  selected: Station;
  onClose: () => void;
  onSubmit: (draft: {
    placeId: string;
    label: string;
    threshold: number;
    kind: SmartAlert["kind"];
  }) => void;
}) {
  const [placeId, setPlaceId] = useState(places[0]?.id ?? "current");
  const [threshold, setThreshold] = useState("100");
  const [kind, setKind] = useState<SmartAlert["kind"]>("danger");
  const options: Array<[SmartAlert["kind"], string]> = [
    ["danger", "Dangerous AQI"],
    ["forecast", "Forecast warning"],
    ["incident", "Reports nearby"],
    ["improvement", "Air improves"],
    ["best-time", "Best outdoor time"],
    ["school", "School alert"],
  ];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.centerScrim}>
        <Card style={styles.dialogCard}>
          <View style={styles.sheetHeader}>
            <View>
              <Eyebrow>Smart alert</Eyebrow>
              <Text accessibilityRole="header" style={styles.sheetTitle}>
                Create a personal rule
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close alert"
              style={styles.closeButton}
              onPress={onClose}
            >
              <Icon name="close" />
            </Pressable>
          </View>
          <Text style={styles.fieldLabel}>Place</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillRow}
          >
            {(places.length
              ? places
              : [
                  {
                    id: "current",
                    name: selected.city ?? selected.name,
                  } as SavedPlace,
                ]
              ).map((place) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: placeId === place.id }}
                  key={place.id}
                style={[
                  styles.filterPill,
                  placeId === place.id && styles.filterPillDark,
                ]}
                onPress={() => setPlaceId(place.id)}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    placeId === place.id && styles.filterPillTextLight,
                  ]}
                >
                  {place.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <Text style={styles.fieldLabel}>Alert type</Text>
          <View style={styles.categoryGrid}>
            {options.map(([value, label]) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: kind === value }}
                key={value}
                style={[
                  styles.categoryOption,
                  kind === value && styles.categoryOptionActive,
                ]}
                onPress={() => setKind(value)}
              >
                <Text
                  style={[
                    styles.categoryText,
                    kind === value && styles.categoryTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>AQI threshold</Text>
          <TextInput
            accessibilityLabel="AQI alert threshold"
            value={threshold}
            onChangeText={setThreshold}
            keyboardType="number-pad"
            style={styles.thresholdInput}
          />
          <Button
            label="Save alert"
            onPress={() =>
              onSubmit({
                placeId,
                label: `${options.find(([value]) => value === kind)?.[1]} · ${selected.city ?? selected.name}`,
                threshold: Math.max(0, Math.min(500, Number(threshold) || 100)),
                kind,
              })
            }
            icon="bell"
          />
        </Card>
      </View>
    </Modal>
  );
}

export function AuthModal({
  visible,
  configured,
  busy,
  error,
  onClose,
  onGoogle,
  onEmail,
}: {
  visible: boolean;
  configured: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onGoogle: () => void;
  onEmail: (mode: "signin" | "signup", email: string, password: string) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.centerScrim}
      >
        <Card style={styles.dialogCard}>
          <View style={styles.sheetHeader}>
            <View>
              <Eyebrow>Account</Eyebrow>
              <Text accessibilityRole="header" style={styles.sheetTitle}>
                {mode === "signup"
                  ? "Create your Mitair profile"
                  : "Welcome back"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sign in"
              style={styles.closeButton}
              onPress={onClose}
            >
              <Icon name="close" />
            </Pressable>
          </View>
          {!configured ? (
            <View style={styles.configNotice}>
              <Icon name="settings" color={colors.blueDark} />
              <Text style={styles.configNoticeText}>
                Supabase is not configured in this local build. Add the public
                project URL and publishable key to enable secure accounts.
              </Text>
            </View>
          ) : null}
          <Button
            label="Continue with Google"
            onPress={onGoogle}
            disabled={!configured || busy}
            tone="ghost"
            icon="profile"
          />
          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or email</Text>
            <View style={styles.dividerLine} />
          </View>
          <TextInput
            accessibilityLabel="Email address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.soft}
            style={styles.authInput}
          />
          <TextInput
            accessibilityLabel="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="At least 6 characters"
            placeholderTextColor={colors.soft}
            style={styles.authInput}
          />
          {error ? <Text style={styles.voiceError}>{error}</Text> : null}
          <Button
            label={
              busy
                ? "Please wait…"
                : mode === "signup"
                  ? "Create account"
                  : "Sign in"
            }
            onPress={() => onEmail(mode, email, password)}
            disabled={
              !configured || busy || !email.trim() || password.length < 6
            }
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => setMode(mode === "signup" ? "signin" : "signup")}
          >
            <Text style={styles.authToggle}>
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "New to Mitair? Create account"}
            </Text>
          </Pressable>
        </Card>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenGap: { gap: 22 },
  intro: { maxWidth: 760, marginBottom: 2 },
  pageTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1,
  },
  pageBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 7,
  },
  weatherHero: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 36,
    padding: 26,
    shadowColor: "#123A47",
    shadowOpacity: 0.2,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
  },
  atmosphereOrbOne: {
    position: "absolute",
    width: 360,
    height: 360,
    borderRadius: 180,
    right: -100,
    top: -170,
    backgroundColor: "rgba(255,255,255,.12)",
  },
  atmosphereOrbTwo: {
    position: "absolute",
    width: 260,
    height: 260,
    borderRadius: 130,
    left: "38%",
    bottom: -180,
    backgroundColor: "rgba(201,235,220,.14)",
  },
  weatherGreeting: { marginBottom: 24, maxWidth: 620 },
  weatherGreetingSmall: {
    fontFamily: fonts.bold,
    color: "rgba(255,255,255,.74)",
    fontSize: 13,
  },
  weatherGreetingTitle: {
    fontFamily: fonts.display,
    color: "#FFFFFF",
    fontSize: 38,
    lineHeight: 43,
    letterSpacing: -1.4,
    marginTop: 4,
  },
  heroGrid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  aqiHero: { flex: 1.7, minWidth: 300, paddingRight: 8 },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  heroLocation: { fontFamily: fonts.bold, color: "rgba(255,255,255,.82)", fontSize: 13 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 5 },
  statusDot: { width: 11, height: 11, borderRadius: 6 },
  heroStatus: {
    fontFamily: fonts.display,
    color: "#FFFFFF",
    fontSize: 24,
  },
  heroCore: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 24,
    marginVertical: 24,
  },
  heroAqi: {
    fontFamily: fonts.display,
    color: "#FFFFFF",
    fontSize: 96,
    lineHeight: 98,
    letterSpacing: -4,
  },
  heroUnit: {
    fontFamily: fonts.bold,
    color: "rgba(255,255,255,.76)",
    fontSize: 10,
    letterSpacing: 1,
  },
  heroMetrics: {
    flex: 1,
    minWidth: 240,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  metric: {
    flex: 1,
    minWidth: 86,
    backgroundColor: "#EEF4F0",
    borderRadius: 14,
    padding: 12,
  },
  metricValue: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 18,
    marginTop: 3,
  },
  metricLabel: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  metricLight: {
    backgroundColor: "rgba(255,255,255,.13)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,.12)",
  },
  metricValueLight: { color: "#FFFFFF" },
  metricLabelLight: { color: "rgba(255,255,255,.7)" },
  sourceText: {
    fontFamily: fonts.body,
    color: "rgba(255,255,255,.64)",
    fontSize: 9,
    lineHeight: 14,
    marginTop: 13,
  },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  buttonStack: { gap: 9, marginTop: 16 },
  riskCard: {
    flex: 1,
    minWidth: 275,
    borderRadius: 28,
    padding: 20,
    backgroundColor: "rgba(249,252,247,.9)",
  },
  riskIcon: {
    width: 50,
    height: 50,
    borderRadius: 16,
    backgroundColor: "#DDEFEA",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  riskTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 25 },
  riskBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  reasonList: { gap: 9, marginVertical: 18 },
  reasonRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  reasonText: {
    flex: 1,
    fontFamily: fonts.medium,
    color: colors.text,
    fontSize: 12,
    lineHeight: 17,
  },
  timelinePanel: { backgroundColor: "#E8F1EF", shadowOpacity: 0 },
  hourlyRow: {
    minHeight: 170,
    alignItems: "flex-end",
    gap: 15,
    paddingHorizontal: 2,
  },
  hourCell: { width: 48, alignItems: "center" },
  hourTime: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 9,
    height: 26,
    textAlign: "center",
  },
  hourNow: { color: colors.blueDark, fontFamily: fonts.bold },
  hourBar: { width: 19, borderRadius: 8, minHeight: 32 },
  hourAqi: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 13,
    marginTop: 6,
  },
  hourMeta: { fontFamily: fonts.body, color: colors.muted, fontSize: 9 },
  twoColumn: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  flexCard: { flex: 1, minWidth: 285 },
  cardBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 14,
  },
  placeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  placeIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  placeName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  placeMeta: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  placeAqi: { fontFamily: fonts.display, color: colors.ink, fontSize: 18 },
  schoolAlertBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.unhealthy,
    borderRadius: 18,
    padding: 14,
  },
  schoolAlertTitle: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 13 },
  schoolAlertBody: {
    fontFamily: fonts.body,
    color: "rgba(255,255,255,.9)",
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  monitoredSchool: {
    gap: 10,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  monitoredHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  monitoredNameRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  demoBadge: {
    backgroundColor: colors.sky,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  demoBadgeText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 8 },
  schoolStatusBanner: { borderRadius: 12, padding: 12 },
  schoolStatusBannerLabel: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 13 },
  schoolStatusBannerReason: {
    fontFamily: fonts.medium,
    color: "rgba(255,255,255,.92)",
    fontSize: 11,
    marginTop: 3,
    lineHeight: 15,
  },
  notificationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  notificationMessage: { fontFamily: fonts.medium, color: colors.ink, fontSize: 12, lineHeight: 17 },
  notificationMeta: { fontFamily: fonts.body, color: colors.muted, fontSize: 9, marginTop: 2 },
  evalLegend: { flexDirection: "row", gap: 16, marginBottom: 12 },
  evalLegendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  evalSwatch: { width: 11, height: 11, borderRadius: 3 },
  evalLegendText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 10 },
  evalChartRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "flex-end",
    minHeight: 170,
  },
  evalCol: { alignItems: "center", gap: 5 },
  evalBars: { flexDirection: "row", alignItems: "flex-end", gap: 4, height: 130 },
  evalBar: { width: 16, borderRadius: 5 },
  evalImprovement: { fontFamily: fonts.bold, color: colors.good, fontSize: 10 },
  evalColLabel: { fontFamily: fonts.bold, color: colors.ink, fontSize: 11 },
  evalCaption: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 12,
  },
  impactRow: { flexDirection: "row", gap: 12, marginTop: 12 },
  impactMetric: {
    flex: 1,
    backgroundColor: colors.sky,
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  impactValue: { fontFamily: fonts.display, color: colors.ink, fontSize: 26 },
  impactLabel: { fontFamily: fonts.medium, color: colors.text, fontSize: 11, lineHeight: 15 },
  exposureHistoryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  exposureHistoryDate: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11, width: 92 },
  exposureHistoryScore: { flex: 1, fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  exposureHistoryReduction: { fontFamily: fonts.bold, color: colors.good, fontSize: 11 },
  upsellHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  upsellPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.sky,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  upsellPillText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 10 },
  upsellTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 18,
    marginBottom: 12,
  },
  upsellList: { gap: 9 },
  upsellRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  upsellFeature: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 12 },
  upsellHint: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 14,
  },
  planPillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  planPill: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: colors.sky,
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  planPillActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  planPillText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 12 },
  planPillTextActive: { color: "#FFFFFF" },
  incidentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  incidentIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "#FFF4E8",
    alignItems: "center",
    justifyContent: "center",
  },
  incidentTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  incidentMeta: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 3,
  },
  emptyInline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    minHeight: 90,
  },
  emptyText: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    maxWidth: 460,
  },
  mapSearch: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 0,
    borderRadius: 20,
    paddingHorizontal: 15,
  },
  mapSearchInput: {
    flex: 1,
    height: 50,
    fontFamily: fonts.body,
    color: colors.ink,
    fontSize: 14,
    outlineStyle: "none",
  } as never,
  searchResults: { marginTop: -13, paddingVertical: 5 },
  searchResult: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  searchName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  searchCountry: { fontFamily: fonts.body, color: colors.muted, fontSize: 10 },
  aqiChip: {
    minWidth: 46,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 7,
    alignItems: "center",
  },
  aqiChipText: { fontFamily: fonts.display, color: colors.ink, fontSize: 12 },
  pillRow: { flexDirection: "row", gap: 8, paddingVertical: 1 },
  filterPill: {
    minHeight: 40,
    borderRadius: 16,
    borderWidth: 0,
    backgroundColor: "#E5ECE8",
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  filterPillActive: { backgroundColor: colors.blue },
  filterPillDark: { backgroundColor: colors.ink },
  filterPillText: { fontFamily: fonts.bold, color: colors.muted, fontSize: 11 },
  filterPillTextActive: { color: "#FFFFFF" },
  filterPillTextLight: { color: "#FFFFFF" },
  mapGrid: {
    position: "relative",
    minHeight: 560,
  },
  mapMain: { width: "100%", minWidth: 300 },
  mapDetail: {
    position: "absolute",
    left: 18,
    bottom: 18,
    width: "40%",
    minWidth: 318,
    maxWidth: 440,
    borderRadius: 32,
    backgroundColor: "rgba(251,252,248,.95)",
    shadowOpacity: 0.18,
    shadowRadius: 28,
  },
  mapDetailTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  mapCity: { fontFamily: fonts.display, color: colors.ink, fontSize: 26 },
  mapCountry: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 11,
    marginTop: 2,
  },
  mapAqi: {
    width: 70,
    height: 70,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  mapAqiNumber: { fontFamily: fonts.display, color: colors.ink, fontSize: 25 },
  mapAqiUnit: { fontFamily: fonts.bold, color: colors.ink, fontSize: 8 },
  mapStatus: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 17,
    marginTop: 16,
  },
  miniMetrics: { flexDirection: "row", gap: 8, marginVertical: 15 },
  sourceBlock: {
    fontFamily: fonts.body,
    color: colors.soft,
    fontSize: 9,
    lineHeight: 14,
    marginTop: 12,
  },
  forecastHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  forecastBig: { fontFamily: fonts.display, color: colors.ink, fontSize: 30 },
  segmented: {
    alignSelf: "flex-start",
    flexDirection: "row",
    backgroundColor: colors.canvas,
    borderRadius: 13,
    padding: 4,
    marginBottom: 22,
  },
  segment: {
    minHeight: 38,
    minWidth: 78,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  segmentActive: { backgroundColor: colors.blue },
  segmentText: { fontFamily: fonts.bold, color: colors.muted, fontSize: 11 },
  segmentTextActive: { color: "#FFFFFF" },
  chartRow: { minHeight: 225, alignItems: "flex-end", gap: 11 },
  chartCell: { width: 38, alignItems: "center" },
  chartValue: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 11,
    marginBottom: 5,
  },
  chartBar: { width: 24, minHeight: 34, borderRadius: 8 },
  chartTime: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 8,
    marginTop: 6,
    transform: [{ rotate: "-25deg" }],
  },
  thresholdLegend: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 18,
  },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 9,
    marginRight: 8,
  },
  explainRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  explainText: {
    flex: 1,
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 12,
    lineHeight: 18,
  },
  routeFields: { marginVertical: 16 },
  routeField: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  routeConnector: {
    width: 2,
    height: 14,
    backgroundColor: colors.line,
    marginLeft: 24,
  },
  fieldLabel: {
    fontFamily: fonts.bold,
    color: colors.muted,
    fontSize: 10,
    marginTop: 16,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  fieldValue: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderColor: "#F0CECB",
    backgroundColor: "#FFF8F7",
  },
  errorTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  errorBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  routeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  routeCard: { flex: 1, minWidth: 255 },
  routeCardBest: { borderColor: "#86C9E9", borderWidth: 2 },
  routeCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  routeDuration: { fontFamily: fonts.display, color: colors.ink, fontSize: 30 },
  bestBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.sky,
    borderRadius: 11,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  bestBadgeText: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 9,
  },
  routeStats: { flexDirection: "row", gap: 8, marginVertical: 14 },
  routeExposure: { fontFamily: fonts.bold, color: colors.text, fontSize: 11 },
  copilotContext: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  copilotContextMain: { flexDirection: "row", alignItems: "center", gap: 11 },
  copilotAvatar: {
    width: 46,
    height: 46,
    borderRadius: 18,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  copilotCity: { fontFamily: fonts.display, color: colors.ink, fontSize: 18 },
  copilotMeta: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  voiceStage: {
    alignItems: "center",
    borderRadius: 34,
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 28,
    overflow: "hidden",
  },
  voiceProgressTrack: {
    width: "100%",
    height: 10,
    borderRadius: 6,
    backgroundColor: "rgba(16,44,61,.11)",
    overflow: "hidden",
    marginBottom: 24,
  },
  voiceProgressFill: {
    width: "58%",
    height: 10,
    borderRadius: 6,
    backgroundColor: "#69BD4B",
  },
  voiceCharacter: {
    width: 84,
    height: 84,
    borderRadius: 30,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-4deg" }],
  },
  voiceStageTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 28,
    marginTop: 16,
  },
  voiceStageBody: {
    maxWidth: 480,
    textAlign: "center",
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 5,
  },
  waveform: {
    height: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginVertical: 12,
  },
  waveBar: { width: 7, borderRadius: 6, backgroundColor: "#34A7D2" },
  voiceStopButton: {
    width: 54,
    height: 54,
    borderRadius: 20,
    backgroundColor: colors.unhealthy,
    alignItems: "center",
    justifyContent: "center",
  },
  chatCard: { minHeight: 520, backgroundColor: "#F9FAF6" },
  chatScroll: { maxHeight: 430 },
  chatContent: { gap: 10, paddingBottom: 12 },
  message: { maxWidth: "86%", borderRadius: 18, padding: 13 },
  assistantMessage: {
    alignSelf: "flex-start",
    backgroundColor: "#E7EFEB",
    borderBottomLeftRadius: 5,
  },
  userMessage: {
    alignSelf: "flex-end",
    backgroundColor: colors.ink,
    borderBottomRightRadius: 5,
  },
  messageText: {
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
  },
  userMessageText: { color: "#FFFFFF" },
  messageActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 10,
  },
  messageAction: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 10,
  },
  chatLoader: { alignSelf: "flex-start", margin: 8 },
  promptRow: { gap: 8, paddingVertical: 10, alignItems: "center" },
  promptChip: {
    borderWidth: 0,
    backgroundColor: "#E4EFEB",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignSelf: "center",
  },
  promptText: { fontFamily: fonts.medium, color: colors.text, fontSize: 10 },
  composer: { flexDirection: "row", gap: 8, marginTop: 6 },
  composerInput: {
    flex: 1,
    height: 50,
    borderWidth: 0,
    backgroundColor: "#E7EFEB",
    borderRadius: 18,
    paddingHorizontal: 14,
    fontFamily: fonts.body,
    color: colors.ink,
  },
  composerButton: {
    width: 50,
    height: 50,
    borderRadius: 18,
    backgroundColor: colors.sky,
    alignItems: "center",
    justifyContent: "center",
  },
  listeningButton: { backgroundColor: colors.unhealthy },
  sendButton: { backgroundColor: colors.ink },
  voiceError: {
    fontFamily: fonts.body,
    color: colors.unhealthy,
    fontSize: 10,
    marginVertical: 6,
  },
  communityTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  reportGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  reportCard: { flex: 1, minWidth: 290 },
  reportHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  reportCategoryIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "#FFF4E8",
    alignItems: "center",
    justifyContent: "center",
  },
  reportCategory: { fontFamily: fonts.bold, color: colors.ink, fontSize: 14 },
  reportAuthor: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  statusBadge: {
    backgroundColor: colors.canvas,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 5,
    maxWidth: 120,
  },
  statusVerified: { backgroundColor: "#ECF7E8" },
  statusText: {
    fontFamily: fonts.bold,
    color: colors.text,
    fontSize: 8,
    textAlign: "center",
  },
  reportImage: { width: "100%", height: 180, borderRadius: 16, marginTop: 13 },
  reportNote: {
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 13,
  },
  reportLocation: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 9,
    marginTop: 8,
  },
  reportStats: { flexDirection: "row", gap: 12, paddingVertical: 12 },
  reportStat: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 10 },
  analyticsMetrics: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  analyticsMetric: { flex: 1, minWidth: 145 },
  analyticsValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 34,
  },
  analyticsLabel: { fontFamily: fonts.body, color: colors.muted, fontSize: 10 },
  dailyChart: {
    minHeight: 260,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-around",
    gap: 10,
  },
  dailyChartCell: { flex: 1, alignItems: "center", maxWidth: 70 },
  dailyChartValue: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 12,
    marginBottom: 6,
  },
  dailyChartBar: { width: "70%", borderRadius: 10, minHeight: 50 },
  dailyChartLabel: {
    fontFamily: fonts.medium,
    color: colors.muted,
    fontSize: 9,
    marginTop: 7,
  },
  summaryText: {
    fontFamily: fonts.displayMedium,
    color: colors.text,
    fontSize: 18,
    lineHeight: 27,
    marginBottom: 16,
  },
  schoolHero: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 18,
    backgroundColor: colors.ink,
    borderRadius: 26,
    padding: 22,
  },
  schoolHeroCopy: { flex: 1, minWidth: 270 },
  schoolTitle: { fontFamily: fonts.display, color: "#FFFFFF", fontSize: 28 },
  schoolStatus: {
    fontFamily: fonts.bold,
    color: "#A9DBF2",
    fontSize: 14,
    marginTop: 8,
  },
  schoolBody: {
    fontFamily: fonts.body,
    color: "#D8E5EC",
    fontSize: 12,
    lineHeight: 18,
    marginVertical: 14,
  },
  schoolAqi: {
    width: 150,
    height: 150,
    borderRadius: 75,
    alignItems: "center",
    justifyContent: "center",
  },
  schoolAqiNumber: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 48,
  },
  schoolAqiUnit: { fontFamily: fonts.bold, color: colors.ink, fontSize: 9 },
  schoolHour: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  schoolHourTime: {
    width: 70,
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 11,
  },
  schoolHourName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  schoolHourAdvice: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  savedAdd: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  savedAddCopy: { flexDirection: "row", alignItems: "center", gap: 12 },
  savedAddTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 18 },
  savedAddBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  savedGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  savedCard: { flex: 1, minWidth: 240 },
  savedCardTop: { flexDirection: "row", justifyContent: "space-between" },
  savedPlaceIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  savedName: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 21,
    marginTop: 14,
  },
  savedLocation: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  savedAqiRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 16,
  },
  savedAqi: { fontFamily: fonts.display, color: colors.ink, fontSize: 42 },
  savedStatus: { fontFamily: fonts.bold, color: colors.ink, fontSize: 11 },
  savedForecast: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  alertSummary: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  alertSummaryTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 24,
  },
  alertSummaryBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  alertList: { gap: 10 },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 11 },
  alertIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.sky,
    alignItems: "center",
    justifyContent: "center",
  },
  alertName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  alertMeta: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  profileGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  profileCard: { flex: 1, minWidth: 280 },
  profileIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  profileAvatar: {
    width: 58,
    height: 58,
    borderRadius: 19,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  profileAvatarText: {
    fontFamily: fonts.display,
    color: "#FFFFFF",
    fontSize: 18,
  },
  profileName: { fontFamily: fonts.display, color: colors.ink, fontSize: 20 },
  profileEmail: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    marginTop: 2,
  },
  settingRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  settingLabel: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  settingHint: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  settingValue: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 11,
  },
  healthGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9, marginTop: 14 },
  healthOption: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 13,
  },
  healthOptionActive: { borderColor: "#8FCBE8", backgroundColor: colors.sky },
  healthText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11 },
  healthTextActive: { color: colors.blueDark, fontFamily: fonts.bold },
  moreGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  moreItem: {
    flex: 1,
    minWidth: 220,
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 15,
    paddingHorizontal: 12,
  },
  moreIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.sky,
    alignItems: "center",
    justifyContent: "center",
  },
  moreLabel: {
    flex: 1,
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 12,
  },
  privacyRows: { gap: 11 },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 220,
    gap: 10,
  },
  emptyTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 19,
    textAlign: "center",
  },
  fullModal: { flex: 1, backgroundColor: colors.canvas },
  modalTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 23 },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  modalScroll: {
    width: "100%",
    maxWidth: 960,
    alignSelf: "center",
    padding: 16,
    paddingBottom: 44,
    gap: 15,
  },
  cityModalHero: {
    minHeight: 250,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  cityModalCountry: {
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  cityModalAqi: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 82,
    lineHeight: 88,
  },
  cityModalStatus: {
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 19,
  },
  cityModalRank: {
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 10,
    marginTop: 7,
  },
  cityDetailGrid: { flexDirection: "row", flexWrap: "wrap", gap: 15 },
  pollutantGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pollutantCell: {
    flex: 1,
    minWidth: 110,
    backgroundColor: colors.canvas,
    borderRadius: 14,
    padding: 12,
  },
  pollutantValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 23,
  },
  pollutantLabel: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 8,
    marginTop: 2,
  },
  predictionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  predictionCell: {
    flex: 1,
    minWidth: 125,
    backgroundColor: colors.canvas,
    borderRadius: 15,
    padding: 13,
  },
  predictionLabel: { fontFamily: fonts.bold, color: colors.muted, fontSize: 9 },
  predictionValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 25,
    marginTop: 4,
  },
  predictionUnit: { fontFamily: fonts.body, color: colors.muted, fontSize: 8 },
  dailyRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  dailyDay: {
    width: 58,
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 11,
  },
  dailyRain: { fontFamily: fonts.medium, color: colors.blueDark, fontSize: 10 },
  dailyTemps: {
    marginLeft: "auto",
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 12,
  },
  modalDisclosure: {
    fontFamily: fonts.body,
    color: colors.soft,
    fontSize: 9,
    lineHeight: 14,
    textAlign: "center",
    marginTop: 4,
  },
  sheetScrim: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "rgba(20,47,67,.45)",
  },
  sheet: {
    width: "94%",
    maxWidth: 720,
    maxHeight: "92%",
    alignSelf: "center",
    backgroundColor: colors.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.line,
    alignSelf: "center",
    marginTop: 9,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 14,
  },
  sheetTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 22 },
  sheetContent: { paddingBottom: 32 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryOption: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 13,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryOptionActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  categoryText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 10 },
  categoryTextActive: { color: "#FFFFFF", fontFamily: fonts.bold },
  locationPrivacy: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.sky,
  },
  locationPrivacyTitle: {
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 12,
  },
  locationPrivacyBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  reportInput: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 15,
    padding: 13,
    fontFamily: fonts.body,
    color: colors.ink,
    textAlignVertical: "top",
  },
  photoButton: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: "dashed",
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 9,
    overflow: "hidden",
  },
  photoPreview: { width: "100%", height: 180 },
  photoText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 11 },
  anonymousRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 16,
  },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  anonymousTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  anonymousBody: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 9,
    marginTop: 2,
  },
  centerScrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,47,67,.45)",
    padding: 16,
  },
  dialogCard: { width: "92%", maxWidth: 520, maxHeight: "92%" },
  thresholdInput: {
    height: 52,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: fonts.displayMedium,
    color: colors.ink,
    fontSize: 18,
    marginBottom: 16,
  },
  configNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    backgroundColor: colors.sky,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  configNoticeText: {
    flex: 1,
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 10,
    lineHeight: 15,
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginVertical: 14,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.line },
  dividerText: { fontFamily: fonts.body, color: colors.soft, fontSize: 9 },
  authInput: {
    height: 50,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: fonts.body,
    color: colors.ink,
    marginBottom: 9,
  },
  authToggle: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    textAlign: "center",
    fontSize: 11,
    marginTop: 14,
  },
  globalForecastChip: {
    borderRadius: 12,
    backgroundColor: "#DFF1EC",
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginLeft: 10,
  },
  globalForecastChipText: {
    fontFamily: fonts.bold,
    color: "#116B6A",
    fontSize: 9,
  },
  forecastFocus: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 18,
    borderRadius: 24,
    backgroundColor: "#E8F2EF",
    padding: 18,
    marginBottom: 14,
  },
  forecastFocusMain: { flex: 1 },
  predictedBadge: {
    alignSelf: "flex-start",
    borderRadius: 10,
    backgroundColor: "#167D9D",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  currentBadge: { backgroundColor: "#4EA74B" },
  predictedBadgeText: {
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    fontSize: 9,
  },
  forecastFocusTime: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 22,
    marginTop: 8,
  },
  forecastFocusSource: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 3,
  },
  forecastFocusValueWrap: { alignItems: "flex-end" },
  forecastFocusValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 48,
    lineHeight: 50,
    letterSpacing: -2,
  },
  forecastFocusUnit: {
    fontFamily: fonts.bold,
    color: colors.blueDark,
    fontSize: 10,
  },
  forecastLineCanvas: { minHeight: 250 },
  forecastTimeRail: {
    position: "absolute",
    left: 6,
    right: 6,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  forecastTimeNode: {
    width: 52,
    minHeight: 58,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EEF3F0",
  },
  forecastTimeNodeActive: { backgroundColor: colors.ink },
  forecastTimeNodeValue: {
    fontFamily: fonts.displayMedium,
    color: colors.blueDark,
    fontSize: 12,
  },
  forecastTimeNodeLabel: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 8,
    marginTop: 2,
  },
  forecastTimeNodeTextActive: { color: "#FFFFFF" },
  forecastInteractionHint: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 10,
  },
  routeTextInput: {
    width: "100%",
    minHeight: 34,
    paddingVertical: 4,
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 13,
    outlineStyle: "none",
  } as never,
  placeSuggestions: {
    borderRadius: 20,
    backgroundColor: "#F5F8F5",
    padding: 7,
    marginTop: 10,
    shadowColor: colors.ink,
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  placeSuggestionLoading: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 10,
  },
  placeSuggestion: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  placeSuggestionPressed: { backgroundColor: "#E4EFEB", transform: [{ scale: 0.992 }] },
  placeSuggestionIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    backgroundColor: "#DDEFEA",
    alignItems: "center",
    justifyContent: "center",
  },
  placeSuggestionName: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  placeSuggestionMeta: { fontFamily: fonts.body, color: colors.muted, fontSize: 9, lineHeight: 13 },
  placeSuggestionType: { fontFamily: fonts.medium, color: colors.soft, fontSize: 8, maxWidth: 80 },
  routeSearchError: { fontFamily: fonts.medium, color: colors.unhealthy, fontSize: 10, padding: 10 },
  routeMapCaption: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: 12,
  },
  routeMapCaptionText: {
    flex: 1,
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  chatToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  chatToolbarBrand: { flexDirection: "row", alignItems: "center", gap: 10 },
  chatToolbarMark: {
    width: 38,
    height: 38,
    borderRadius: 15,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  chatToolbarTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 13 },
  chatToolbarMeta: { fontFamily: fonts.body, color: colors.muted, fontSize: 9, marginTop: 2 },
  newChatButton: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 14,
    backgroundColor: "#E7EFEB",
    paddingHorizontal: 11,
  },
  newChatText: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 10 },
  assistantMessageRow: { flexDirection: "row", alignItems: "flex-start", gap: 9, maxWidth: "90%" },
  userMessageRow: { alignSelf: "flex-end", maxWidth: "86%" },
  assistantInlineAvatar: {
    width: 30,
    height: 30,
    borderRadius: 12,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  chatAttachmentImage: { width: 180, height: 130, borderRadius: 16, marginBottom: 9 },
  thinkingRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  thinkingBubble: {
    flexDirection: "row",
    gap: 5,
    borderRadius: 17,
    backgroundColor: "#E7EFEB",
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  thinkingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.blueDark },
  promptComposer: {
    borderRadius: 25,
    backgroundColor: "#1F2528",
    padding: 10,
    shadowColor: "#102C3D",
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  promptComposerInput: {
    minHeight: 52,
    maxHeight: 150,
    paddingHorizontal: 8,
    paddingVertical: 10,
    fontFamily: fonts.body,
    color: "#F5F7F7",
    fontSize: 14,
    textAlignVertical: "top",
    outlineStyle: "none",
  } as never,
  promptComposerActions: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  promptComposerTools: { flexDirection: "row", alignItems: "center", gap: 4 },
  promptToolButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  promptModeButton: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderRadius: 17,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: "transparent",
  },
  promptModeSearchActive: { backgroundColor: "rgba(52,167,210,.13)", borderColor: "#34A7D2" },
  promptModeThinkActive: { backgroundColor: "rgba(151,110,230,.14)", borderColor: "#976EE6" },
  promptModeSearchText: { fontFamily: fonts.bold, color: "#6DD0EA", fontSize: 10 },
  promptModeThinkText: { fontFamily: fonts.bold, color: "#C2A4FF", fontSize: 10 },
  promptSubmitButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#333B3E",
    alignItems: "center",
    justifyContent: "center",
  },
  promptSubmitReady: { backgroundColor: "#FFFFFF" },
  promptSubmitListening: { backgroundColor: colors.unhealthy },
  composerAttachment: { width: 72, height: 72, marginBottom: 4 },
  composerAttachmentImage: { width: 72, height: 72, borderRadius: 16 },
  removeAttachment: {
    position: "absolute",
    right: -5,
    top: -5,
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,.74)",
    alignItems: "center",
    justifyContent: "center",
  },
  copilotDisclaimer: { fontFamily: fonts.body, color: colors.soft, fontSize: 8, textAlign: "center", marginTop: 10 },
  reviewGame: { borderRadius: 32, padding: 22, overflow: "hidden" },
  reviewGameHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 14 },
  reviewGameTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 25, lineHeight: 30 },
  reviewGameBody: { maxWidth: 620, fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 5 },
  reviewSignInHint: { fontFamily: fonts.bold, color: colors.blueDark, fontSize: 10, marginTop: 7 },
  reviewScore: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 15, backgroundColor: "rgba(255,255,255,.72)", paddingHorizontal: 11, paddingVertical: 8 },
  reviewScoreValue: { fontFamily: fonts.display, color: colors.blueDark, fontSize: 12 },
  reviewProgressTrack: { height: 9, borderRadius: 5, backgroundColor: "rgba(16,44,61,.1)", overflow: "hidden", marginTop: 17 },
  reviewProgressFill: { height: 9, borderRadius: 5, backgroundColor: colors.good },
  reviewDeckStage: { minHeight: 430, alignItems: "center", justifyContent: "center", paddingVertical: 18 },
  reviewSwipeCard: { width: "100%", maxWidth: 460, borderRadius: 28, backgroundColor: "#FBFCF8", overflow: "hidden", shadowColor: colors.ink, shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 13 } },
  reviewImage: { width: "100%", height: 260 },
  reviewImagePlaceholder: { width: "100%", height: 260, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  reviewHazeOne: { position: "absolute", width: 180, height: 180, borderRadius: 90, left: -50, top: 60, backgroundColor: "rgba(255,255,255,.1)" },
  reviewHazeTwo: { position: "absolute", width: 220, height: 100, borderRadius: 50, right: -50, bottom: 20, backgroundColor: "rgba(224,190,122,.14)" },
  reviewPlaceholderText: { fontFamily: fonts.bold, color: "rgba(255,255,255,.8)", fontSize: 11, marginTop: 9 },
  reviewVerdictStamp: { position: "absolute", top: 26, borderWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, transform: [{ rotate: "-8deg" }] },
  reviewSevereStamp: { right: 22, borderColor: colors.unhealthy },
  reviewNotSevereStamp: { left: 22, borderColor: colors.good, transform: [{ rotate: "8deg" }] },
  reviewSevereText: { fontFamily: fonts.display, color: colors.unhealthy, fontSize: 21 },
  reviewNotSevereText: { fontFamily: fonts.display, color: colors.good, fontSize: 17 },
  reviewCardCopy: { padding: 18 },
  reviewCategory: { fontFamily: fonts.display, color: colors.ink, fontSize: 21 },
  reviewNote: { fontFamily: fonts.body, color: colors.text, fontSize: 12, lineHeight: 18, marginTop: 5 },
  reviewLocation: { fontFamily: fonts.medium, color: colors.muted, fontSize: 9, marginTop: 10 },
  reviewActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 },
  reviewActionButton: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 18, paddingHorizontal: 16 },
  reviewActionNo: { backgroundColor: "rgba(255,255,255,.76)", borderWidth: 1, borderColor: "rgba(232,92,87,.28)" },
  reviewActionYes: { backgroundColor: colors.ink },
  reviewActionPressed: { transform: [{ scale: 0.97 }] },
  reviewActionNoText: { fontFamily: fonts.bold, color: colors.unhealthy, fontSize: 11 },
  reviewActionYesText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 11 },
  reviewSwipeHint: { fontFamily: fonts.body, color: colors.soft, fontSize: 8 },
  reviewComplete: { minHeight: 270, alignItems: "center", justifyContent: "center" },
  reviewCompleteIcon: { width: 72, height: 72, borderRadius: 27, backgroundColor: colors.good, alignItems: "center", justifyContent: "center" },
  reviewCompleteTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 24, marginTop: 15 },
  reviewCompleteBody: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, marginTop: 4 },
  analyticsDayFocus: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14, borderRadius: 22, backgroundColor: "#E8F2EF", padding: 16, marginBottom: 16 },
  analyticsDayName: { fontFamily: fonts.display, color: colors.ink, fontSize: 19 },
  analyticsDayRange: { fontFamily: fonts.body, color: colors.muted, fontSize: 10, marginTop: 3 },
  analyticsDayAverage: { alignItems: "flex-end" },
  analyticsDayAverageValue: { fontFamily: fonts.display, color: colors.ink, fontSize: 30 },
  analyticsDayAverageLabel: { fontFamily: fonts.body, color: colors.muted, fontSize: 8 },
  dailyChartCellActive: { backgroundColor: "#E7EFEB", borderRadius: 18 },
  pollutantMix: { gap: 13 },
  pollutantMixRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  pollutantMixLabel: { width: 42, fontFamily: fonts.bold, color: colors.ink, fontSize: 10 },
  pollutantMixTrack: { flex: 1, height: 11, borderRadius: 6, backgroundColor: "#E5ECE8", overflow: "hidden" },
  pollutantMixFill: { height: 11, borderRadius: 6, backgroundColor: "#34A7D2" },
  pollutantMixValue: { width: 36, textAlign: "right", fontFamily: fonts.displayMedium, color: colors.blueDark, fontSize: 10 },
  analyticsSignalGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  analyticsSignal: { flex: 1, minWidth: 110, borderRadius: 18, backgroundColor: "#E8F2EF", padding: 13 },
  analyticsSignalValue: { fontFamily: fonts.display, color: colors.ink, fontSize: 22, marginTop: 8 },
  analyticsSignalLabel: { fontFamily: fonts.body, color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 2 },
});
