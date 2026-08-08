import type { AirQualityOverview, WorldOverview } from "./types";

const now = new Date();
now.setMinutes(0, 0, 0);

const forecastAqi = [58, 55, 51, 48, 45, 43, 47, 52, 59, 64, 61, 54];

export const demoOverview: AirQualityOverview = {
  updated_at: now.toISOString(),
  location: { name: "Almaty", country: "Kazakhstan", latitude: 43.2389, longitude: 76.8897 },
  current: {
    id: 101,
    name: "Almaly",
    district: "City centre",
    latitude: 43.2567,
    longitude: 76.9286,
    aqi: 58,
    pm25: 15.4,
    trend: -4,
    label: "Moderate",
    temperature: 26,
    humidity: 42,
    wind_kph: 11,
    primary_pollutant: "PM2.5",
  },
  model_forecast: { h1: 15.9, h6: 17.8, h12: 19.2, h24: 14.6 },
  hourly: forecastAqi.map((aqi, index) => ({
    time: new Date(now.getTime() + index * 2 * 60 * 60 * 1000).toISOString(),
    aqi,
    pm25: Math.round(aqi * 2.65) / 10,
    temperature: 24 + (index % 5),
    wind_kph: 8 + (index % 4) * 2,
  })),
  stations: [
    { id: 101, name: "Almaly", district: "City centre", latitude: 43.2567, longitude: 76.9286, aqi: 58, pm25: 15.4, trend: -4 },
    { id: 102, name: "Medeu", district: "Foothills", latitude: 43.2237, longitude: 76.9578, aqi: 36, pm25: 8.7, trend: -2 },
    { id: 103, name: "Auezov", district: "West", latitude: 43.2381, longitude: 76.8317, aqi: 72, pm25: 21.3, trend: 6 },
    { id: 104, name: "Bostandyk", district: "South", latitude: 43.2014, longitude: 76.8922, aqi: 44, pm25: 11.2, trend: -1 },
    { id: 105, name: "Zhetysu", district: "North", latitude: 43.3095, longitude: 76.9364, aqi: 89, pm25: 29.8, trend: 9 },
    { id: 106, name: "Nauryzbay", district: "Upper west", latitude: 43.2118, longitude: 76.7552, aqi: 51, pm25: 13.1, trend: 2 },
    { id: 107, name: "Turksib", district: "Airport", latitude: 43.3438, longitude: 77.0115, aqi: 104, pm25: 37.1, trend: 12 },
  ],
  ranking: [
    ["Delhi", "India", 168], ["Lahore", "Pakistan", 154], ["Dhaka", "Bangladesh", 146],
    ["Tashkent", "Uzbekistan", 121], ["Bishkek", "Kyrgyzstan", 113], ["Almaty", "Kazakhstan", 89],
    ["Astana", "Kazakhstan", 67], ["Helsinki", "Finland", 18],
  ].map(([city, country, aqi], index) => ({
    rank: index + 1,
    city: String(city),
    country: String(country),
    aqi: Number(aqi),
    label: Number(aqi) <= 50 ? "Good" : Number(aqi) <= 100 ? "Moderate" : "Unhealthy",
  })),
};

export const newsItems = [
  {
    tag: "City brief",
    title: "How mountain inversions trap winter pollution over Almaty",
    summary: "A plain-language guide to the weather pattern behind the city's sharp PM2.5 spikes.",
    color: "#DCEEFF",
  },
  {
    tag: "Health",
    title: "A better outdoor plan for sensitive lungs",
    summary: "Use hourly forecasts, quieter streets and shorter high-intensity sessions.",
    color: "#E8F7DD",
  },
  {
    tag: "Model note",
    title: "Why Mitair predicts change instead of absolute PM2.5",
    summary: "Residual LightGBM improved the 12-hour holdout MAE by 24.1% over persistence.",
    color: "#FFF0D7",
  },
];

const demoGlobalPoints = [
  ["almaty", "Almaty", "Kazakhstan", "KZ", 43.2389, 76.8897, 58, 15.4, 26, 11],
  ["london", "London", "United Kingdom", "GB", 51.5074, -0.1278, 45, 9.6, 21, 14],
  ["paris", "Paris", "France", "FR", 48.8566, 2.3522, 52, 12.1, 24, 9],
  ["new-york", "New York", "United States", "US", 40.7128, -74.006, 61, 16.8, 28, 12],
  ["los-angeles", "Los Angeles", "United States", "US", 34.0522, -118.2437, 79, 24.2, 24, 10],
  ["mexico-city", "Mexico City", "Mexico", "MX", 19.4326, -99.1332, 87, 29.1, 23, 7],
  ["sao-paulo", "São Paulo", "Brazil", "BR", -23.5505, -46.6333, 42, 8.8, 19, 16],
  ["cape-town", "Cape Town", "South Africa", "ZA", -33.9249, 18.4241, 33, 6.4, 17, 22],
  ["delhi", "Delhi", "India", "IN", 28.6139, 77.209, 168, 79.5, 34, 8],
  ["dhaka", "Dhaka", "Bangladesh", "BD", 23.8103, 90.4125, 146, 55.0, 31, 6],
  ["tokyo", "Tokyo", "Japan", "JP", 35.6762, 139.6503, 87, 21.0, 29, 13],
  ["sydney", "Sydney", "Australia", "AU", -33.8688, 151.2093, 28, 5.1, 18, 19],
] as const;

export const demoWorldOverview: WorldOverview = {
  updated_at: now.toISOString(),
  source: "Offline fallback dataset",
  is_live: false,
  points: demoGlobalPoints.map(([slug, name, country, country_code, latitude, longitude, aqi, pm25, temperature, wind_kph], index) => ({
    id: index + 1,
    slug,
    name,
    city: name,
    country,
    country_code,
    district: country,
    latitude,
    longitude,
    aqi,
    pm25,
    trend: 0,
    temperature,
    humidity: 50,
    wind_kph,
    precipitation: 0,
    weather_label: "Current conditions",
    rank: index + 1,
    source: "Offline fallback",
  })),
  ranking: [],
};

demoWorldOverview.ranking = [...demoWorldOverview.points].sort((a, b) => b.aqi - a.aqi).map((point, index) => ({ ...point, rank: index + 1 }));
