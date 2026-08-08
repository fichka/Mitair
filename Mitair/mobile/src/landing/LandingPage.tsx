import {
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { Icon, type IconName } from "../air/ui";
import { API_BASE_URL } from "../config";

const APK_PATH = "/Mitair.apk";
const PRIVACY_URL = `${API_BASE_URL.replace(/\/api\/v1\/?$/, "")}/privacy`;

type Feature = {
  icon: IconName;
  title: string;
  body: string;
};

const features: Feature[] = [
  {
    icon: "overview",
    title: "Понятный прогноз",
    body: "AQI, PM2.5, погода и прогноз собраны в одном спокойном интерфейсе.",
  },
  {
    icon: "route",
    title: "Маршруты с меньшим риском",
    body: "Сравнивайте варианты пути по ожидаемому воздействию загрязнения.",
  },
  {
    icon: "copilot",
    title: "Персональный Copilot",
    body: "Получайте практичные рекомендации с учётом AQI и чувствительности здоровья.",
  },
  {
    icon: "userGroup",
    title: "Сигналы сообщества",
    body: "Сообщайте о дыме, пыли и локальных инцидентах и помогайте их проверять.",
  },
];

function downloadApk() {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.location.assign(APK_PATH);
    return;
  }
  Linking.openURL(APK_PATH).catch(() => undefined);
}

function Brand() {
  return (
    <View style={styles.brand}>
      <View style={styles.brandMark}>
        <Icon name="wind" color="#FFFFFF" size={23} />
      </View>
      <View>
        <Text style={styles.brandName}>Mitair</Text>
        <Text style={styles.brandCaption}>AI · ENVIRONMENTAL SAFETY</Text>
      </View>
    </View>
  );
}

function PrimaryButton({ label, onPress, icon }: { label: string; onPress: () => void; icon: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
    >
      <Icon name={icon} size={19} color="#FFFFFF" />
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
    >
      <Text style={styles.secondaryButtonText}>{label}</Text>
      <Icon name="chevron" size={17} color="#163B4C" />
    </Pressable>
  );
}

function ProductPreview() {
  return (
    <View style={styles.previewShell} accessibilityLabel="Пример экрана Mitair">
      <View style={styles.previewTop}>
        <View>
          <Text style={styles.previewEyebrow}>АЛМАТЫ · СЕЙЧАС</Text>
          <Text style={styles.previewTitle}>Ваш воздух</Text>
        </View>
        <View style={styles.previewLive}>
          <View style={styles.liveDot} />
          <Text style={styles.previewLiveText}>Live</Text>
        </View>
      </View>
      <View style={styles.aqiPanel}>
        <View style={styles.aqiGauge}>
          <Text style={styles.aqiValue}>58</Text>
          <Text style={styles.aqiUnit}>US AQI</Text>
        </View>
        <View style={styles.aqiCopy}>
          <Text style={styles.aqiLabel}>Умеренный</Text>
          <Text style={styles.aqiBody}>Обычная прогулка допустима. Для пробежки выберите парк вдали от трафика.</Text>
        </View>
      </View>
      <View style={styles.metricRow}>
        {[
          ["PM2.5", "15.4"],
          ["Ветер", "11 км/ч"],
          ["Прогноз", "−7 AQI"],
        ].map(([label, value]) => (
          <View key={label} style={styles.metricCard}>
            <Text style={styles.metricLabel}>{label}</Text>
            <Text style={styles.metricValue}>{value}</Text>
          </View>
        ))}
      </View>
      <View style={styles.copilotCard}>
        <View style={styles.copilotIcon}>
          <Icon name="sparkles" size={18} color="#FFFFFF" />
        </View>
        <View style={styles.copilotCopy}>
          <Text style={styles.copilotTitle}>Mitair Copilot</Text>
          <Text style={styles.copilotBody}>Когда сегодня лучше открыть окна?</Text>
        </View>
        <Icon name="chevron" size={18} color="#163B4C" />
      </View>
    </View>
  );
}

export default function LandingPage({ onOpenApp }: { onOpenApp: () => void }) {
  const { width } = useWindowDimensions();
  const compact = width < 780;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Brand />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Открыть веб-приложение"
            onPress={onOpenApp}
            style={styles.headerAction}
          >
            <Text style={styles.headerActionText}>Веб‑приложение</Text>
            <Icon name="chevron" size={16} color="#163B4C" />
          </Pressable>
        </View>

        <View style={[styles.hero, compact && styles.heroCompact]}>
          <View style={styles.heroCopy}>
            <View style={styles.eyebrowRow}>
              <View style={styles.eyebrowLine} />
              <Text style={styles.eyebrow}>ЧИСТЫЙ ВОЗДУХ · ПОНЯТНЫЕ РЕШЕНИЯ</Text>
            </View>
            <Text accessibilityRole="header" style={[styles.heroTitle, compact && styles.heroTitleCompact]}>
              Знайте, чем вы дышите. Планируйте день увереннее.
            </Text>
            <Text style={styles.heroBody}>
              Mitair превращает данные о качестве воздуха в понятные действия: когда гулять, какой маршрут выбрать и когда лучше остаться в помещении.
            </Text>
            <View style={[styles.heroActions, compact && styles.heroActionsCompact]}>
              <PrimaryButton label="Скачать APK для Android" onPress={downloadApk} icon="share" />
              <SecondaryButton label="Открыть в браузере" onPress={onOpenApp} />
            </View>
            <View style={styles.trustRow}>
              <Icon name="shield" size={18} color="#287B70" />
              <Text style={styles.trustText}>Без медицинских диагнозов · источники и уверенность раскрываются</Text>
            </View>
          </View>
          <View style={styles.previewWrap}>
            <View style={styles.previewAccent} />
            <ProductPreview />
          </View>
        </View>

        <View style={styles.statsBar}>
          {[
            ["24 часа", "прогноз воздействия"],
            ["3 языка", "русский, қазақша, English"],
            ["Один экран", "AQI, маршруты и Copilot"],
          ].map(([value, label]) => (
            <View key={value} style={styles.stat}>
              <Text style={styles.statValue}>{value}</Text>
              <Text style={styles.statLabel}>{label}</Text>
            </View>
          ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionEyebrow}>ВОЗДУХ КАК ЧАСТЬ ВАШЕГО ДНЯ</Text>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Не просто цифра AQI — конкретный следующий шаг.</Text>
          <View style={styles.featureGrid}>
            {features.map((feature) => (
              <View key={feature.title} style={[styles.featureCard, compact && styles.featureCardCompact]}>
                <View style={styles.featureIcon}>
                  <Icon name={feature.icon} size={22} color="#176D72" />
                </View>
                <Text style={styles.featureTitle}>{feature.title}</Text>
                <Text style={styles.featureBody}>{feature.body}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.cta, compact && styles.ctaCompact]}>
          <View style={styles.ctaCopy}>
            <Text style={styles.ctaEyebrow}>MITAIR ДЛЯ ANDROID И WEB</Text>
            <Text accessibilityRole="header" style={styles.ctaTitle}>Проверьте воздух перед следующим выходом.</Text>
            <Text style={styles.ctaBody}>APK устанавливается напрямую. Для Android может потребоваться разрешить установку из браузера.</Text>
          </View>
          <PrimaryButton label="Скачать Mitair.apk" onPress={downloadApk} icon="share" />
        </View>

        <View style={styles.footer}>
          <Brand />
          <Text style={styles.footerText}>Экологические рекомендации, а не медицинская диагностика.</Text>
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL(PRIVACY_URL)}>
            <Text style={styles.footerLink}>Конфиденциальность</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const headingFont = Platform.select({ web: "Space Grotesk, system-ui, sans-serif", default: "System" });
const bodyFont = Platform.select({ web: "DM Sans, system-ui, sans-serif", default: "System" });

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F4F7F2" },
  page: { minHeight: "100%", backgroundColor: "#F4F7F2" },
  header: { width: "100%", maxWidth: 1240, alignSelf: "center", minHeight: 82, paddingHorizontal: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { flexDirection: "row", alignItems: "center", gap: 11 },
  brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: "#163B4C", alignItems: "center", justifyContent: "center" },
  brandName: { fontFamily: headingFont, color: "#163B4C", fontSize: 19, fontWeight: "800" },
  brandCaption: { fontFamily: bodyFont, color: "#6B7E7F", fontSize: 7, letterSpacing: 1.1, marginTop: 1 },
  headerAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: "#D7E3DE", backgroundColor: "#FFFFFF" },
  headerActionText: { fontFamily: bodyFont, color: "#163B4C", fontSize: 13, fontWeight: "700" },
  hero: { width: "100%", maxWidth: 1240, alignSelf: "center", paddingHorizontal: 24, paddingTop: 72, paddingBottom: 92, flexDirection: "row", alignItems: "center", gap: 64 },
  heroCompact: { paddingTop: 42, paddingBottom: 58, flexDirection: "column", alignItems: "stretch", gap: 48 },
  heroCopy: { flex: 1.1, maxWidth: 690 },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrowLine: { width: 28, height: 2, backgroundColor: "#2A8C7D" },
  eyebrow: { fontFamily: bodyFont, color: "#287B70", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  heroTitle: { fontFamily: headingFont, color: "#102F3B", fontSize: 58, lineHeight: 64, fontWeight: "800", letterSpacing: -1.8, marginTop: 20 },
  heroTitleCompact: { fontSize: 39, lineHeight: 44, letterSpacing: -1 },
  heroBody: { maxWidth: 620, fontFamily: bodyFont, color: "#536B70", fontSize: 18, lineHeight: 28, marginTop: 22 },
  heroActions: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 32 },
  heroActionsCompact: { alignItems: "stretch", flexDirection: "column" },
  primaryButton: { minHeight: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 20, borderRadius: 17, backgroundColor: "#163B4C" },
  primaryButtonText: { fontFamily: bodyFont, color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  secondaryButton: { minHeight: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 20, borderRadius: 17, borderWidth: 1, borderColor: "#CBDAD4", backgroundColor: "#FFFFFF" },
  secondaryButtonText: { fontFamily: bodyFont, color: "#163B4C", fontSize: 14, fontWeight: "800" },
  buttonPressed: { opacity: 0.78 },
  trustRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 20 },
  trustText: { flex: 1, fontFamily: bodyFont, color: "#718286", fontSize: 11, lineHeight: 17 },
  previewWrap: { flex: 0.9, minWidth: 0, maxWidth: 470, alignSelf: "center", position: "relative" },
  previewAccent: { position: "absolute", left: -22, top: 35, width: "96%", height: "94%", borderRadius: 38, backgroundColor: "#BFE3D7", transform: [{ rotate: "-4deg" }] },
  previewShell: { position: "relative", borderRadius: 32, backgroundColor: "#FCFDF9", padding: 22, borderWidth: 1, borderColor: "#E0E8E2", shadowColor: "#173746", shadowOpacity: 0.16, shadowRadius: 35, shadowOffset: { width: 0, height: 18 } },
  previewTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  previewEyebrow: { fontFamily: bodyFont, color: "#7B8E8F", fontSize: 8, letterSpacing: 1 },
  previewTitle: { fontFamily: headingFont, color: "#153845", fontSize: 23, fontWeight: "800", marginTop: 3 },
  previewLive: { flexDirection: "row", alignItems: "center", gap: 5 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#55A94A" },
  previewLiveText: { fontFamily: bodyFont, color: "#526A70", fontSize: 10, fontWeight: "700" },
  aqiPanel: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: 22, borderRadius: 24, backgroundColor: "#ECF4D9", padding: 18 },
  aqiGauge: { width: 104, height: 104, borderRadius: 52, borderWidth: 10, borderColor: "#E9C84D", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  aqiValue: { fontFamily: headingFont, color: "#153845", fontSize: 33, lineHeight: 36, fontWeight: "800" },
  aqiUnit: { fontFamily: bodyFont, color: "#728387", fontSize: 8, fontWeight: "700" },
  aqiCopy: { flex: 1 },
  aqiLabel: { fontFamily: headingFont, color: "#153845", fontSize: 18, fontWeight: "800" },
  aqiBody: { fontFamily: bodyFont, color: "#5A7073", fontSize: 10, lineHeight: 15, marginTop: 5 },
  metricRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  metricCard: { flex: 1, minHeight: 72, borderRadius: 17, backgroundColor: "#EEF3F0", padding: 11, justifyContent: "center" },
  metricLabel: { fontFamily: bodyFont, color: "#7A8D8E", fontSize: 8 },
  metricValue: { fontFamily: headingFont, color: "#173846", fontSize: 13, fontWeight: "800", marginTop: 4 },
  copilotCard: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 18, backgroundColor: "#DDECE8", padding: 12, marginTop: 10 },
  copilotIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#176D72", alignItems: "center", justifyContent: "center" },
  copilotCopy: { flex: 1 },
  copilotTitle: { fontFamily: bodyFont, color: "#173846", fontSize: 10, fontWeight: "800" },
  copilotBody: { fontFamily: bodyFont, color: "#516D70", fontSize: 9, marginTop: 3 },
  statsBar: { width: "100%", backgroundColor: "#163B4C", paddingVertical: 26, paddingHorizontal: 20, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 24 },
  stat: { minWidth: 220, alignItems: "center", paddingHorizontal: 20 },
  statValue: { fontFamily: headingFont, color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
  statLabel: { fontFamily: bodyFont, color: "#BCD1D5", fontSize: 10, marginTop: 4 },
  section: { width: "100%", maxWidth: 1240, alignSelf: "center", paddingHorizontal: 24, paddingVertical: 94 },
  sectionEyebrow: { fontFamily: bodyFont, color: "#287B70", fontSize: 10, fontWeight: "800", letterSpacing: 1.2, textAlign: "center" },
  sectionTitle: { maxWidth: 720, alignSelf: "center", fontFamily: headingFont, color: "#123442", fontSize: 38, lineHeight: 45, fontWeight: "800", letterSpacing: -0.8, textAlign: "center", marginTop: 13 },
  featureGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 42 },
  featureCard: { flexGrow: 1, flexBasis: 250, minHeight: 220, borderRadius: 24, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E0E8E2", padding: 24 },
  featureCardCompact: { flexBasis: "100%" },
  featureIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: "#E4F0EB", alignItems: "center", justifyContent: "center" },
  featureTitle: { fontFamily: headingFont, color: "#153845", fontSize: 18, fontWeight: "800", marginTop: 24 },
  featureBody: { fontFamily: bodyFont, color: "#667B7E", fontSize: 12, lineHeight: 19, marginTop: 8 },
  cta: { width: "100%", maxWidth: 1192, alignSelf: "center", marginHorizontal: 24, marginBottom: 86, borderRadius: 30, backgroundColor: "#DCEEE7", padding: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 30 },
  ctaCompact: { marginHorizontal: 16, padding: 25, flexDirection: "column", alignItems: "stretch" },
  ctaCopy: { flex: 1, maxWidth: 700 },
  ctaEyebrow: { fontFamily: bodyFont, color: "#287B70", fontSize: 9, fontWeight: "800", letterSpacing: 1.1 },
  ctaTitle: { fontFamily: headingFont, color: "#123442", fontSize: 29, lineHeight: 35, fontWeight: "800", marginTop: 8 },
  ctaBody: { fontFamily: bodyFont, color: "#5E7476", fontSize: 11, lineHeight: 17, marginTop: 8 },
  footer: { minHeight: 112, paddingHorizontal: 24, paddingVertical: 24, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderTopColor: "#E1E8E3", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 28 },
  footerText: { fontFamily: bodyFont, color: "#718285", fontSize: 10 },
  footerLink: { fontFamily: bodyFont, color: "#176D72", fontSize: 11, fontWeight: "800" },
});
