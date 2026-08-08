import { createElement, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";

import { buildMapHtml, type MapLayer } from "./mapHtml";
import type { IncidentImpact, Station } from "./types";

type Props = {
  stations: Station[];
  selectedId?: number;
  onSelect: (station: Station) => void;
  onDetails?: (station: Station) => void;
  compact?: boolean;
  layer?: MapLayer;
  routeGeometry?: number[][];
  impactZones?: IncidentImpact["zones"];
  impactSummary?: string;
  impactConfidence?: number;
};

export function AirMap({ stations, selectedId, onSelect, onDetails, compact = false, layer = "aqi", routeGeometry = [], impactZones = [], impactSummary, impactConfidence }: Props) {
  const html = useMemo(
    () =>
      buildMapHtml(
        stations,
        selectedId,
        layer,
        compact,
        routeGeometry,
        impactZones,
        impactSummary != null ? { summary_text: impactSummary, confidence: impactConfidence ?? 0 } : undefined,
      ),
    [stations, selectedId, layer, compact, routeGeometry, impactZones, impactSummary, impactConfidence],
  );
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const data = event.data as { type?: string; id?: number };
      if (!data || !String(data.type).startsWith("airguardian-map-")) return;
      const station = stations.find((item) => item.id === Number(data.id));
      if (!station) return;
      if (data.type === "airguardian-map-details") onDetails?.(station);
      else onSelect(station);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [stations, onSelect, onDetails]);
  return (
    <View style={[styles.frame, compact && styles.compact]} accessibilityLabel="Interactive global air-quality map">
      {createElement("iframe", {
        srcDoc: html,
        title: "Mitair live world air map",
        sandbox: "allow-scripts allow-same-origin",
        style: { width: "100%", height: "100%", border: 0, display: "block" },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ frame: { height: 560, borderRadius: 28, overflow: "hidden", backgroundColor: "#DCEAF1" }, compact: { height: 290, borderRadius: 22 } });
