import { format } from "date-fns";
import { Region } from "react-native-maps";

import { palette } from "./theme";

export function buildRegion(points: Array<{ latitude: number; longitude: number }>): Region {
  if (!points.length) {
    return {
      latitude: 44.8488,
      longitude: 65.4823,
      latitudeDelta: 0.11,
      longitudeDelta: 0.11,
    };
  }

  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  const minLng = Math.min(...longitudes);
  const maxLng = Math.max(...longitudes);

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.05, (maxLat - minLat) * 1.9),
    longitudeDelta: Math.max(0.05, (maxLng - minLng) * 1.9),
  };
}

export function riskColor(level: string): string {
  if (level === "high") return palette.danger;
  if (level === "medium") return palette.warning;
  return palette.safe;
}

export function riskLabel(level: string): string {
  if (level === "high") return "High";
  if (level === "medium") return "Medium";
  return "Low";
}

export function fmtDate(value?: string): string {
  if (!value) return "No date";
  return format(new Date(value), "dd MMM yyyy, HH:mm");
}

export function fmtShortDate(value?: string): string {
  if (!value) return "No date";
  return format(new Date(value), "dd MMM");
}
