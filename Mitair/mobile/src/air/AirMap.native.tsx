import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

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
  return (
    <View style={[styles.frame, compact && styles.compact]}>
      <WebView
        source={{ html }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="compatibility"
        onMessage={(event) => {
          try {
            const data = JSON.parse(event.nativeEvent.data) as { type?: string; id?: number };
            const station = stations.find((item) => item.id === Number(data.id));
            if (!station) return;
            if (data.type === "airguardian-map-details") onDetails?.(station);
            else onSelect(station);
          } catch {
            // Ignore messages that do not belong to the map bridge.
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ frame: { height: 560, borderRadius: 28, overflow: "hidden", backgroundColor: "#DCEAF1" }, compact: { height: 290, borderRadius: 22 } });
