import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import type { IncidentImpact } from "./types";
import { Button, colors, DataBadge, Eyebrow, fonts, Icon } from "./ui";

export type ExplainFactor = {
  label: string;
  value: string;
  weight: number; // 0..1 relative contribution, drives the bar length
};

const COMPASS_8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function compass(deg: number): string {
  return COMPASS_8[Math.round(deg / 45) % 8];
}

function confidenceColor(confidence: number): string {
  if (confidence >= 0.7) return colors.good;
  if (confidence >= 0.45) return colors.moderate;
  return colors.soft;
}

// Generic explainability surface: renders a summary, a confidence meter and a
// weighted factor breakdown. Every call site (incident, forecast, routes)
// supplies its own factors — this component only renders, never fetches.
export function ExplainPredictionCard({
  factors,
  confidence,
  summary,
}: {
  factors: ExplainFactor[];
  confidence: number;
  summary: string;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.summary}>{summary}</Text>

      <View style={styles.confRow}>
        <Text style={styles.confLabel}>Confidence</Text>
        <Text style={[styles.confValue, { color: confidenceColor(confidence) }]}>
          {Math.round(confidence * 100)}%
        </Text>
      </View>
      <View style={styles.confTrack}>
        <View
          style={[
            styles.confFill,
            {
              width: `${Math.max(0, Math.min(1, confidence)) * 100}%`,
              backgroundColor: confidenceColor(confidence),
            },
          ]}
        />
      </View>

      {factors.map((factor) => (
        <View key={factor.label} style={styles.factor}>
          <View style={styles.factorHead}>
            <Text style={styles.factorLabel}>{factor.label}</Text>
            <Text style={styles.factorValue}>{factor.value}</Text>
          </View>
          <View style={styles.weightTrack}>
            <View
              style={[
                styles.weightFill,
                { width: `${Math.max(0, Math.min(1, factor.weight)) * 100}%` },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function impactToFactors(impact: IncidentImpact): ExplainFactor[] {
  return [
    {
      label: "Detection",
      value: `${impact.classification.category} · ${Math.round(impact.classification.confidence * 100)}%`,
      weight: impact.classification.confidence,
    },
    {
      label: "Wind driving spread",
      value: `${impact.wind.kph} km/h from ${compass(impact.wind.direction_deg)}`,
      weight: Math.min(1, impact.wind.kph / 40),
    },
    {
      label: "Sensor PM2.5",
      value: `${impact.sensor.pm25} µg/m³${impact.sensor.anomaly ? " · elevated" : ""}`,
      weight: Math.min(1, impact.sensor.pm25 / 150),
    },
    {
      label: "Areas in path",
      value: `${impact.at_risk_places.length} place${impact.at_risk_places.length === 1 ? "" : "s"}`,
      weight: impact.at_risk_places.length ? Math.min(1, impact.at_risk_places.length / 3) : 0,
    },
  ];
}

// Incident-specific wrapper: a modal built on the shared ExplainPredictionCard.
export function ExplainPredictionModal({
  visible,
  impact,
  onClose,
}: {
  visible: boolean;
  impact: IncidentImpact;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close explanation"
        style={styles.scrim}
        onPress={onClose}
      />
      <View style={styles.sheet}>
        <View style={styles.sheetHandle} />
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            Explain Prediction
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={styles.sheetClose}
          >
            <Icon name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>

        <ScrollView style={styles.sheetScroll}>
          <ExplainPredictionCard
            factors={impactToFactors(impact)}
            confidence={impact.confidence}
            summary={impact.summary_text}
          />

          {impact.at_risk_places.length ? (
            <View style={styles.riskBlock}>
              <Eyebrow>Areas in the predicted path</Eyebrow>
              {impact.at_risk_places.map((entry) => (
                <View key={entry.place.name} style={styles.riskRow}>
                  <Icon name="warning" size={15} color={colors.sensitive} />
                  <Text style={styles.riskName}>{entry.place.name}</Text>
                  <Text style={styles.riskEta}>{entry.eta_label}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.badgeWrap}>
            <DataBadge kind="Predicted spread" confidence="Demo dispersion model" />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

// The Detect -> Predict -> Explain -> Act result surface for a community report.
export function ImpactResultCard({
  impact,
  onViewImpact,
  onNotifySchool,
  onFindSaferRoute,
}: {
  impact: IncidentImpact;
  onViewImpact: () => void;
  onNotifySchool: () => void;
  onFindSaferRoute: () => void;
}) {
  const [explainOpen, setExplainOpen] = useState(false);
  return (
    <View style={styles.resultCard}>
      <View style={styles.resultHeader}>
        <Eyebrow>AI IMPACT PREDICTION</Eyebrow>
        <View
          style={[
            styles.confPill,
            { backgroundColor: confidenceColor(impact.confidence) },
          ]}
        >
          <Text style={styles.confPillText}>
            {Math.round(impact.confidence * 100)}% confidence
          </Text>
        </View>
      </View>

      <Text style={styles.resultSummary}>{impact.summary_text}</Text>

      <View style={styles.actionGrid}>
        <Button label="View Impact Area" onPress={onViewImpact} icon="map" tone="secondary" compact />
        <Button label="Notify School" onPress={onNotifySchool} icon="school" tone="ghost" compact />
        <Button label="Find Safer Route" onPress={onFindSaferRoute} icon="route" tone="ghost" compact />
        <Button
          label="Explain Prediction"
          onPress={() => setExplainOpen(true)}
          icon="sparkles"
          tone="ghost"
          compact
        />
      </View>

      <ExplainPredictionModal
        visible={explainOpen}
        impact={impact}
        onClose={() => setExplainOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 0 },
  summary: {
    fontFamily: fonts.medium,
    color: colors.ink,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 14,
  },
  confRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  confLabel: { fontFamily: fonts.body, color: colors.muted, fontSize: 12 },
  confValue: { fontFamily: fonts.bold, fontSize: 13 },
  confTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.line,
    overflow: "hidden",
    marginTop: 6,
    marginBottom: 4,
  },
  confFill: { height: 7, borderRadius: 4 },
  factor: { marginTop: 12 },
  factorHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  factorLabel: { fontFamily: fonts.medium, color: colors.text, fontSize: 12 },
  factorValue: { fontFamily: fonts.bold, color: colors.ink, fontSize: 12, flexShrink: 1, textAlign: "right" },
  weightTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.line,
    overflow: "hidden",
    marginTop: 5,
  },
  weightFill: { height: 6, borderRadius: 3, backgroundColor: colors.blue },
  resultCard: {
    backgroundColor: colors.sky,
    borderRadius: 18,
    padding: 14,
    marginTop: 12,
    gap: 10,
  },
  resultHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  confPill: { borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  confPillText: { fontFamily: fonts.bold, color: "#FFFFFF", fontSize: 11 },
  resultSummary: {
    fontFamily: fonts.medium,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
  },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  scrim: { flex: 1, backgroundColor: "rgba(16,44,61,.35)" },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    maxHeight: "82%",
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
  sheetClose: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  sheetScroll: { flexGrow: 0 },
  riskBlock: { marginTop: 16, gap: 8 },
  riskRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  riskName: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 12 },
  riskEta: { fontFamily: fonts.bold, color: colors.sensitive, fontSize: 12 },
  badgeWrap: { marginTop: 16 },
});
