import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { API_BASE_URL } from "../config";
import { fetchExposureReductions, fetchExposureScore } from "./api";
import { writeExposureSnapshot, type ProductProfile, type SavedPlace } from "./productStore";
import type {
  ExposureActivity,
  ExposureReductionResponse,
  ExposureScore,
  Station,
} from "./types";
import { Button, Card, colors, DataBadge, Eyebrow, fonts, Icon } from "./ui";

const SEGMENT_COLORS = [
  colors.blue,
  colors.blueDark,
  colors.sensitive,
  colors.moderate,
  colors.soft,
];

function levelColor(level: string): string {
  switch (level) {
    case "Low":
      return colors.good;
    case "Medium":
      return colors.moderate;
    case "High":
      return colors.sensitive;
    default:
      return colors.unhealthy;
  }
}

// Build a plausible daily itinerary from saved places, falling back to the
// currently selected location when no home/school/work places exist yet.
function buildItinerary(places: SavedPlace[], selected: Station): ExposureActivity[] {
  const home = places.find((place) => place.type === "home");
  const anchor =
    places.find((place) => place.type === "school") ??
    places.find((place) => place.type === "work") ??
    places[0];

  if (home && anchor && anchor.id !== home.id) {
    return [
      {
        label: `Commute to ${anchor.name}`,
        activity_type: "commute",
        duration_minutes: 25,
        latitude: anchor.latitude,
        longitude: anchor.longitude,
        transport_speed_kph: 18,
      },
      {
        label: `Time at ${anchor.name}`,
        activity_type: "stationary",
        duration_minutes: 360,
        latitude: anchor.latitude,
        longitude: anchor.longitude,
      },
      {
        label: "Commute home",
        activity_type: "commute",
        duration_minutes: 25,
        latitude: home.latitude,
        longitude: home.longitude,
        transport_speed_kph: 18,
      },
    ];
  }

  const latitude = selected?.latitude ?? anchor?.latitude;
  const longitude = selected?.longitude ?? anchor?.longitude;
  if (latitude == null || longitude == null) return [];
  const area = selected?.city ?? selected?.name ?? "your area";
  return [
    {
      label: "Morning commute",
      activity_type: "commute",
      duration_minutes: 25,
      latitude,
      longitude,
      transport_speed_kph: 18,
    },
    {
      label: `Time around ${area}`,
      activity_type: "stationary",
      duration_minutes: 300,
      latitude,
      longitude,
    },
    {
      label: "Evening walk",
      activity_type: "walk",
      duration_minutes: 40,
      latitude,
      longitude,
    },
  ];
}

export function ExposureCard({
  places,
  profile,
  selected,
  onReduction,
}: {
  places: SavedPlace[];
  profile: ProductProfile;
  selected: Station;
  onReduction?: (totalPct: number) => void;
}) {
  const [score, setScore] = useState<ExposureScore | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reductions, setReductions] = useState<ExposureReductionResponse | null>(null);
  const [reduceLoading, setReduceLoading] = useState(false);
  const [reduceError, setReduceError] = useState("");

  const activities = useMemo(
    () => buildItinerary(places, selected),
    // Re-derive when the plan inputs change; coordinates drive the estimate.
    [places, selected?.latitude, selected?.longitude, selected?.city, selected?.name],
  );
  const request = useMemo(
    () => ({ health_tags: profile.healthTags, activities }),
    [profile.healthTags, activities],
  );

  useEffect(() => {
    if (!activities.length) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError("");
    fetchExposureScore(API_BASE_URL, request)
      .then((next) => {
        if (alive) setScore(next);
      })
      .catch(() => {
        if (alive) setError("Exposure estimate is unavailable right now.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [request]);

  const openReduce = () => {
    setSheetOpen(true);
    setReductions(null);
    setReduceError("");
    setReduceLoading(true);
    fetchExposureReductions(API_BASE_URL, request)
      .then((result) => {
        setReductions(result);
        // Feed the session-level "average avoidable exposure reduction" metric.
        onReduction?.(result.total_estimated_reduction_pct);
        // P4: persist a snapshot so AnalyticsScreen (Plus) has real exposure history.
        if (score) {
          writeExposureSnapshot({
            score: score.score_0_100,
            level: score.level,
            sources: score.sources,
            suggestions: result.suggestions,
            total_estimated_reduction_pct: result.total_estimated_reduction_pct,
          }).catch(() => undefined);
        }
      })
      .catch(() => setReduceError("Suggestions could not load. Try again shortly."))
      .finally(() => setReduceLoading(false));
  };

  if (loading) {
    return (
      <Card style={styles.loadingCard}>
        <ActivityIndicator color={colors.blue} />
        <Text style={styles.loadingText}>Modelling today’s exposure…</Text>
      </Card>
    );
  }

  if (error || !score) {
    return (
      <Card>
        <Eyebrow>PERSONAL EXPOSURE</Eyebrow>
        <Text style={styles.title}>Your Exposure Today</Text>
        <Text style={styles.errorText}>
          {error || "Add a saved place to see your personal exposure estimate."}
        </Text>
      </Card>
    );
  }

  const topSources = score.sources.slice(0, 5);

  return (
    <Card accessibilityLabel="Your exposure today">
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Eyebrow>PERSONAL EXPOSURE</Eyebrow>
          <Text accessibilityRole="header" style={styles.title}>
            Your Exposure Today
          </Text>
        </View>
        <View style={[styles.levelBadge, { backgroundColor: levelColor(score.level) }]}>
          <Text style={styles.levelText}>{score.level}</Text>
        </View>
      </View>

      <View style={styles.scoreRow}>
        <Text style={styles.scoreValue}>{score.score_0_100}</Text>
        <Text style={styles.scoreOutOf}>/100</Text>
      </View>

      <View style={styles.bar}>
        {topSources.map((source, index) => (
          <View
            key={source.label}
            style={{
              flex: Math.max(source.share_pct, 0.5),
              backgroundColor: SEGMENT_COLORS[index % SEGMENT_COLORS.length],
            }}
          />
        ))}
      </View>

      <View style={styles.legend}>
        {topSources.map((source, index) => (
          <View key={source.label} style={styles.legendRow}>
            <View
              style={[
                styles.legendDot,
                { backgroundColor: SEGMENT_COLORS[index % SEGMENT_COLORS.length] },
              ]}
            />
            <Text numberOfLines={1} style={styles.legendLabel}>
              {source.label}
            </Text>
            <Text style={styles.legendPct}>{source.share_pct}%</Text>
          </View>
        ))}
      </View>

      <Button label="Reduce My Exposure" icon="shield" onPress={openReduce} />

      <View style={styles.badgeWrap}>
        <DataBadge kind="Simulated demo model" confidence="Heuristic estimate" />
      </View>

      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSheetOpen(false)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close suggestions"
          style={styles.scrim}
          onPress={() => setSheetOpen(false)}
        />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              Reduce My Exposure
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => setSheetOpen(false)}
              style={styles.sheetClose}
            >
              <Icon name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          {reduceLoading ? (
            <View style={styles.sheetLoading}>
              <ActivityIndicator color={colors.blue} />
              <Text style={styles.loadingText}>Comparing cleaner options…</Text>
            </View>
          ) : reduceError ? (
            <Text style={styles.errorText}>{reduceError}</Text>
          ) : reductions ? (
            <ScrollView style={styles.sheetScroll}>
              {reductions.suggestions.length === 0 ? (
                <Text style={styles.emptyText}>
                  Air is already clean along today’s plan. No changes are needed
                  to lower your exposure right now.
                </Text>
              ) : (
                reductions.suggestions.map((suggestion) => (
                  <View key={suggestion.action} style={styles.suggestion}>
                    <View style={styles.suggestionHead}>
                      <Text style={styles.suggestionAction}>{suggestion.action}</Text>
                      <View style={styles.reductionPill}>
                        <Text style={styles.reductionPillText}>
                          −{suggestion.estimated_reduction_pct}%
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.suggestionRationale}>{suggestion.rationale}</Text>
                  </View>
                ))
              )}
              <Text style={styles.closingLine}>
                Suggested changes may reduce today’s estimated PM2.5 exposure by{" "}
                {reductions.total_estimated_reduction_pct}%.
              </Text>
            </ScrollView>
          ) : null}
        </View>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  loadingCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  loadingText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 12 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerCopy: { flex: 1 },
  title: { fontFamily: fonts.display, color: colors.ink, fontSize: 21, lineHeight: 26 },
  levelBadge: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  levelText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 12 },
  scoreRow: { flexDirection: "row", alignItems: "flex-end", gap: 4, marginTop: 10 },
  scoreValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 48,
    lineHeight: 52,
  },
  scoreOutOf: {
    fontFamily: fonts.bold,
    color: colors.muted,
    fontSize: 16,
    marginBottom: 8,
  },
  bar: {
    flexDirection: "row",
    height: 12,
    borderRadius: 6,
    overflow: "hidden",
    marginTop: 16,
    gap: 2,
  },
  legend: { marginTop: 14, gap: 8 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendLabel: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 12 },
  legendPct: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12 },
  badgeWrap: { marginTop: 12 },
  errorText: {
    fontFamily: fonts.body,
    color: colors.muted,
    fontSize: 12,
    marginTop: 8,
    lineHeight: 18,
  },
  scrim: { flex: 1, backgroundColor: "rgba(16,44,61,.35)" },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    maxHeight: "78%",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.line,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  sheetTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 19 },
  sheetClose: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetLoading: { alignItems: "center", gap: 10, paddingVertical: 28 },
  sheetScroll: { flexGrow: 0 },
  emptyText: {
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 12,
  },
  suggestion: {
    backgroundColor: colors.sky,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  suggestionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  suggestionAction: {
    flex: 1,
    fontFamily: fonts.bold,
    color: colors.ink,
    fontSize: 13,
  },
  reductionPill: {
    backgroundColor: colors.good,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reductionPillText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 12 },
  suggestionRationale: {
    fontFamily: fonts.body,
    color: colors.text,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  closingLine: {
    fontFamily: fonts.medium,
    color: colors.blueDark,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
});
