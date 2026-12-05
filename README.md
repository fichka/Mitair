# Mitair

> **Персональный навигатор по воздуху для родителей школьников Алматы:** Mitair превращает локальный прогноз загрязнения в конкретное решение — когда выйти, каким маршрутом идти и стоит ли переносить активность ребёнка в помещение.

[![Track](https://img.shields.io/badge/AITK%20Hackathon-Smart%20City%20%26%20GreenTech-176B5B)](#)
[![Platform](https://img.shields.io/badge/platform-Android-3DDC84)](#)
[![Frontend](https://img.shields.io/badge/frontend-Expo%20%2B%20React%20Native-000020)](#)
[![Backend](https://img.shields.io/badge/backend-FastAPI-009688)](#)
[![Data](https://img.shields.io/badge/data-Supabase-3ECF8E)](#)

**Трек:** Smart City & GreenTech — мониторинг экологии
**Хакатон:** AITK Hackathon
**Лендинг и APK:** [mitair.vercel.app](https://mitair.vercel.app) · [скачать Android APK](https://mitair.vercel.app/Mitair.apk?build=20260721-release)

---

## Overview (English)

Mitair is an Android app that helps parents in Almaty decide when and how their children should be outside on polluted days. City AQI tells you what the air is like; Mitair answers the practical question: *is it safer for my child to walk to school now or in 40 minutes, by this route or another one, or to move the activity indoors?* It compares concrete options and recommends the one with the lower expected exposure.

The MVP was built in five days for the AITK Hackathon (Smart City & GreenTech track). Landing page and Android APK: [mitair.vercel.app](https://mitair.vercel.app).

**What it does**

- Local PM2.5, PM10, AQI, weather and a 24-hour forecast (Open-Meteo / CAMS)
- Personal Exposure Score (0 to 100) based on route, duration, activity type and sensitivity profile, with ranked ways to reduce it
- Safe Routes: real OpenStreetMap routes scored by pollution along the path
- Community reports of smoke or dust, turned into wind-based spread zones (now, +30 min, +1 h, +3 h) and a school status: Normal, Caution or Move Indoors
- Mitair Copilot: context-aware answers about walks, windows and safe times (Gemini, with a rule-based fallback)
- Email and Google sign-in via Supabase, offline-first state, RU / EN / KK interface

**Open Almaty PM2.5 forecasting model**

Residual LightGBM models predict PM2.5 at a station 1, 6, 12 and 24 hours ahead. Results on a temporal holdout (Sep 1 to Oct 15, 2025) against a persistence baseline:

| Horizon | Persistence MAE | Model MAE | Improvement |
|---:|---:|---:|---:|
| 1 h | 2.624 | 2.383 | 9.2% |
| 6 h | 6.981 | 5.466 | 21.7% |
| 12 h | 8.559 | 6.499 | 24.1% |
| 24 h | 7.941 | 7.234 | 8.9% |

Weights, feature engineering, inference and retraining code live in [`almaty_air_quality_models/`](almaty_air_quality_models) and [`Mitair/backend/ml/air_quality/`](Mitair/backend/ml/air_quality). The backend serves the model at `POST /api/v1/air-quality/predict`.

**Stack:** Expo + React Native + TypeScript (Android), FastAPI + Pydantic + SQLAlchemy, Supabase (Auth, Postgres, Storage, Row Level Security), LightGBM.

**Quick start (backend, demo mode)**

```bash
cd Mitair/backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pytest -q                     # 90 tests
python -m uvicorn app.main:app --port 8001 --reload
```

Then open http://127.0.0.1:8001/docs. Without a `.env` file the API runs in demo mode with SQLite and mock providers. Mobile app setup, Supabase configuration and deployment are described in the Russian sections below and in [`Mitair/DEPLOYMENT.md`](Mitair/DEPLOYMENT.md).

**Status and limitations.** This is a hackathon MVP and it labels its data honestly. The LightGBM model is not yet connected to a live station feed, exposure reduction is an explainable heuristic estimate rather than a measured dose, the community feed and the four school records are marked as simulated demo data, and push or SMS notifications are stored but not yet delivered. See "Что после хакатона" below for the roadmap.

**License.** Mitair's own code is released under the [MIT License](LICENSE). The microplastic detection weights in `Mitair/notebooks/microplastic_yolov8s/` were trained with Ultralytics YOLOv8, and the optional YOLO service depends on the `ultralytics` package; both are covered by AGPL-3.0. Air quality and map data come from Open-Meteo / CAMS and OpenStreetMap under their own terms.

The rest of this README is in Russian.

---

## Одна боль — один пользователь

### Пользователь

Родитель школьника в Алматы, который ежедневно решает, можно ли ребёнку идти пешком, гулять или заниматься на улице при нестабильном качестве воздуха.

### Острая боль

Городской AQI сообщает, **что происходит с воздухом**, но не отвечает на вопрос родителя: **«Что безопаснее сделать именно сейчас по дороге в школу?»** Значение на ближайшем посту не учитывает маршрут, время выхода, длительность прогулки, интенсивность дыхания ребёнка и локальный инцидент по пути.

### USP

**Mitair не добавляет ещё один AQI-экран. Он сравнивает доступные действия и показывает вариант с меньшим ожидаемым воздействием PM2.5:** выйти позже, выбрать более чистый маршрут или перенести активность в помещение.

Продуктовая цепочка MVP:

```text
локальный контекст → прогноз → персональная экспозиция → сравнение действий → понятная рекомендация
```

Главная продуктовая метрика — **Estimated Avoidable Exposure Reduction**: расчётное снижение воздействия загрязнения после выбора предложенного времени или маршрута. Это оценочная, а не медицинская метрика.

---

## Проблема и исследование

### Почему существующих данных недостаточно для решения пользователя

Алматы наблюдается официальной сетью постов: в бюллетене Казгидромета за февраль 2026 года указаны 16 постов, включая 12 автоматических станций. Это важный источник измерений, но пост показывает состояние в своей точке, а не индивидуальную экспозицию на конкретном маршруте пользователя. [Источник: Казгидромет](https://www.kazhydromet.kz/uploads/files_calendar/10437/file/69b8057cc16f6almaty-i-almatinskaya-oblast-rus-2026-fevral.pdf).

IQAir предоставляет real-time данные, карту, оповещения и прогноз до 7 дней. Mitair не пытается заменить этот мониторинг: наше отличие — сравнение **маршрутов и времени выхода** с учётом профиля чувствительности и выдача измеримого действия. [Источник: официальный обзор IQAir AirVisual](https://www.iqair.com/air-quality-monitors/air-quality-app).

| Инструмент | На какой вопрос отвечает | Что остаётся решить родителю |
|---|---|---|
| Казгидромет / AirKZ | Каково измеренное состояние воздуха на постах и ожидаются ли НМУ? | Что происходит между постами и как действовать на моём маршруте? |
| IQAir | Каковы текущие и прогнозные AQI/загрязнители в выбранной локации? | Какой из двух моих сценариев даст меньшую экспозицию ребёнку? |
| **Mitair** | Как выбранное время, маршрут и активность меняют ожидаемое воздействие? | Даёт действие: идти сейчас, позже, другим путём или остаться внутри. |

### CustDev: статус доказательств

> **Важно:** нижеследующие карточки — синтетические problem-interview personas, подготовленные в рамках пятидневного хакатона. Имена и цитаты вымышлены и не выдаются за проведённые интервью. Они фиксируют проверяемые гипотезы для ближайших очных интервью. Перед заявлением количественных CustDev-результатов команда должна заменить их обезличенными verbatim-цитатами реальных респондентов и приложить журнал интервью.

#### Persona 1 — Айгерим С., 34 года, Бостандыкский район

Родитель ребёнка 8 лет; утром идёт пешком до школы, вечером планирует прогулку.

> «На телефоне вижу общий AQI, но не понимаю, можно ли ребёнку идти пешком именно сейчас. У школы и у нашего двора могут быть совсем разные условия.»

Проверяемая боль: данные требуют интерпретации; решение принимается в короткое утреннее окно.
Проверяемая ценность: сравнение «выйти сейчас / через 40 минут» и двух маршрутов.

#### Persona 2 — Ерлан К., 41 год, Ауэзовский район

Отец ребёнка с сезонной аллергией; окна квартиры выходят на оживлённую улицу.

> «Вечером хочется проветрить комнату, но запах выхлопа появляется внезапно. Ближайшая официальная станция не говорит, что происходит прямо в нашем дворе.»

Проверяемая боль: недостаточная пространственная гранулярность и отсутствие подсказки по времени.
Проверяемая ценность: предупреждение для сохранённого места и лучший временной интервал для проветривания.

#### Persona 3 — Динара М., 29 лет, Наурызбайский район

Мама дошкольника; живёт рядом с зоной активного строительства.

> «Пыль возле дома бывает локально: в городском приложении всё выглядит нормально, а на улице ребёнок начинает кашлять. Мне важно увидеть сообщения соседей и понять, куда понесёт пыль ветром.»

Проверяемая боль: краткосрочные локальные инциденты появляются быстрее агрегированных городских данных.
Проверяемая ценность: community report → проверка → downwind impact zone → предупреждение для школы или сохранённого места.

### Что проверять в следующих 10 интервью

1. Какое решение родитель принимал в последний день со смогом: маршрут, время выхода, прогулка или проветривание?
2. Какие данные он открыл и почему им доверял или не доверял?
3. Какая ошибка дороже: пропустить опасный эпизод или получить лишнее предупреждение?
4. Готов ли пользователь сообщить возрастную/респираторную чувствительность без диагноза?
5. Какой минимальный процент снижения расчётной экспозиции достаточен, чтобы изменить привычный маршрут?

---

## Решение: MVP

Mitair реализует один законченный пользовательский сценарий:

1. С разрешения пользователя определяет геолокацию; при отказе предлагает выбрать место вручную.
2. Загружает текущие PM2.5, PM10, AQI, погоду и почасовой прогноз.
3. Рассчитывает **Personal Exposure Score** по маршруту, длительности, типу активности и профилю чувствительности.
4. Сравнивает обычный и более чистый маршрут либо несколько временных окон.
5. Объясняет, какие факторы повлияли на результат, и показывает ожидаемое снижение экспозиции.
6. При локальном сообщении о дыме/пыли строит зону распространения по ветру и проверяет, попадает ли школа в область риска.

### Реализованные поверхности

- **Overview** — локальные AQI и загрязнители, погода, прогноз и сохранённые места.
- **Exposure Twin** — персональный score 0–100, вклад поездок/активностей и ранжированные способы снижения.
- **Safe Routes** — реальная геометрия маршрута OpenStreetMap и оценка CAMS вдоль пути.
- **24-hour Forecast** — почасовая динамика загрязнителей с указанием источника и уверенности.
- **Community Reports** — фото, категория, координаты, подтверждения/отклонения и уровень верификации.
- **Incident-to-Impact** — классификация сообщения, ветер, прогнозируемые зоны `now / +30m / +1h / +3h` и объекты риска.
- **School Safety** — статус `Normal / Caution / Move Indoors`, причина и лента уведомлений.
- **Mitair Copilot** — контекстные ответы о прогулке, ребёнке, окнах и безопасном времени.
- **Auth & profile** — email/password и Google OAuth через Supabase; профиль чувствительности, язык и стандарт AQI.
- **Offline-first UX** — AsyncStorage, last-known state, состояния загрузки/ошибки и понятная обработка отказа в геолокации.

### Скриншоты MVP

| Personal Exposure | Incident-to-Impact |
|---|---|
| ![Personal Exposure Score](landing/images/User%20attachment2.png) | ![Downwind impact zone](landing/images/User%20attachment3.png) |

| Safe route | 24-hour forecast |
|---|---|
| ![Safe route](landing/images/photo_2026-07-21_20-15-36.jpg) | ![24-hour forecast](landing/images/photo_2026-07-21_20-16-02.jpg) |

---

## Архитектура

```mermaid
flowchart LR
    U[Android user] --> M[Expo / React Native]
    M -->|Bearer JWT| API[FastAPI /api/v1]
    M -->|Auth + RLS queries| SB[(Supabase)]
    API --> AQ[Open-Meteo Air Quality / CAMS]
    API --> OSM[OSM Routing + Nominatim + Overpass]
    API --> G[Gemini Copilot]
    API --> ML[Almaty LightGBM]
    API --> DB[(SQLite dev / Postgres prod)]
    API --> ST[Local or Supabase Storage]
    SB --> AUTH[Supabase Auth: Email + Google]
```

Разделение ответственности:

- **Mobile client** отвечает за интерфейс, разрешения, локальный cache, пользовательскую сессию и user-scoped операции Supabase.
- **FastAPI** агрегирует внешние данные, валидирует запросы, рассчитывает exposure/маршруты/incident impact и скрывает серверные AI/API-ключи.
- **Supabase** предоставляет Auth, Postgres, Storage и Row Level Security.
- **Провайдеры** изолированы адаптерами; при недоступности необязательного сервиса API возвращает честный fallback и источник результата.

### Структура репозитория

```text
mitair/
├── Mitair/
│   ├── mobile/                     # Android-first Expo application
│   │   ├── App.tsx                 # entry point
│   │   └── src/air/                # product screens, state, map, exposure
│   ├── backend/
│   │   ├── app/routers/            # FastAPI endpoints
│   │   ├── app/services/           # provider adapters and domain logic
│   │   ├── ml/air_quality/         # LightGBM inference package and weights
│   │   └── tests/                  # API, security and model tests
│   ├── supabase/migrations/        # schema 001–006 + RLS policies
│   └── docs/                       # deployment, security and implementation notes
├── landing/                        # independent static APK landing for Vercel
└── almaty_air_quality_models/      # training/evaluation artifacts
```

---

## Технический стек

### Frontend / Android

| Технология | Роль |
|---|---|
| Expo SDK 55, React Native 0.83, React 19 | Android-first приложение и общий UI runtime |
| TypeScript 5.9 | типизация API-контрактов и product state |
| `react-native-maps`, Leaflet bridge | нативная и web-карта |
| Expo Location / Image Picker / Notifications | геолокация, фото инцидента, подготовка уведомлений |
| Supabase JS | Auth, session persistence, RLS-операции и Storage |
| AsyncStorage | local-first состояние и offline fallback |

### Backend / ML

| Технология | Роль |
|---|---|
| Python 3.11+, FastAPI 0.116, Pydantic 2 | versioned REST API и строгая валидация |
| SQLAlchemy 2 async, SQLite / PostgreSQL | локальная разработка и production persistence |
| HTTPX | внешние провайдеры с timeout/retry/fallback |
| Pandas, NumPy, LightGBM | прогноз PM2.5 для модели Алматы |
| Pillow | безопасная проверка загружаемых изображений |
| Pytest | API, security, validation и ML regression tests |

### Внешние интеграции

| Интеграция | Использование | Provenance / ограничение |
|---|---|---|
| Open-Meteo Air Quality | PM2.5, PM10, NO₂, O₃, AQI, history/forecast | CAMS grid estimate, не физическое измерение во дворе |
| Open-Meteo Weather | температура, ветер, осадки | нужен для маршрутов и plume projection |
| OpenStreetMap Routing | геометрия маршрутов | публичный endpoint годится для MVP, не имеет production SLA |
| Nominatim | геокодирование | требуется соблюдение public usage policy |
| Overpass API | школы и объекты рядом | внешний community infrastructure |
| Supabase | Auth, Postgres, RLS, Storage | publishable key разрешён в client; service role только на backend |
| Gemini API | Copilot с Mitair safety context | server-side key; при ошибке используется rule-based ответ |

---

## Данные и Supabase

Миграции применяются строго в порядке `001 → 006`.

| Группа | Таблицы | Доступ |
|---|---|---|
| Air data | `air_quality_stations`, `air_quality_measurements`, `air_quality_forecasts` | public read; запись только backend service role |
| User profile | `airguardian_profiles` | только владелец через `auth.uid()` |
| Places & alerts | `airguardian_places`, `airguardian_alerts` | только владелец |
| Community | `airguardian_reports`, `airguardian_report_votes` | отчёты public read; authenticated insert; update владельца |
| Exposure | `airguardian_exposure_snapshots` | только владелец |
| Schools | `airguardian_schools`, `airguardian_school_follows`, `airguardian_school_notifications` | статусы public read; подписки user-scoped; запись уведомлений authenticated/backend |
| Media | bucket `airguardian-report-media` | public read; upload в папку текущего пользователя |

Старый префикс таблиц `airguardian_*` сохранён для обратной совместимости миграций; пользовательский бренд и package identity — **Mitair**, `ai.mitair.app`.

### Поток авторизации

1. Пользователь регистрируется по email/password или выбирает Google.
2. Supabase выдаёт JWT; сессия сохраняется в AsyncStorage и автоматически обновляется.
3. Client отправляет JWT в FastAPI как `Authorization: Bearer …`.
4. Backend проверяет токен, когда `MITAIR_SUPABASE_AUTH_REQUIRED=true`.
5. Прямые запросы client → Supabase ограничены RLS, поэтому пользователь не может читать чужие места, профиль или exposure history.

---

## AI-компоненты

### 1. Almaty PM2.5 LightGBM

В репозитории находятся реальные residual LightGBM weights для горизонтов 1, 6, 12 и 24 часа. Модель предсказывает изменение PM2.5 относительно persistence baseline.

| Горизонт | Persistence MAE | Model MAE | Улучшение |
|---:|---:|---:|---:|
| 1 час | 2.624 | 2.383 | 9.2% |
| 6 часов | 6.981 | 5.466 | 21.7% |
| 12 часов | 8.559 | 6.499 | 24.1% |
| 24 часа | 7.941 | 7.234 | 8.9% |

Оценка выполнена на temporal holdout; подробности и manifest находятся в [`Mitair/backend/ml/air_quality`](Mitair/backend/ml/air_quality). Модель доступна через `POST /api/v1/air-quality/predict`, но **не подменяет live forecast в UI**, пока нет непрерывного production feed минимум из 169 почасовых строк на станцию с `pm1` и `um003`. В текущем интерфейсе прогноз честно маркируется как Open-Meteo CAMS.

### 2. Personal Exposure Engine

Расчёт объединяет концентрацию вдоль маршрута, длительность, тип активности и sensitivity profile. MVP использует объяснимую эвристику и показывает вклад каждого фактора; результат является сравнительной оценкой, не медицинским диагнозом.

### 3. Incident-to-Impact

Фото/категория инцидента, ветер и близлежащие объекты преобразуются в прогнозируемые зоны распространения. Backend уже содержит adapter-контракт для YOLO/scene-classifier; без развёрнутой модели используется явно маркированный deterministic demo analyzer.

### 4. Mitair Copilot

Если задан `MITAIR_GEMINI_API_KEY`, FastAPI вызывает Gemini с текущим AQI, локацией и безопасным контекстом. При отсутствии ключа или timeout возвращается ограниченный rule-based ответ. Copilot объясняет данные, но не ставит диагноз и не заменяет медицинскую консультацию.

---

## Ограничения пятидневного MVP

Проект намеренно не скрывает границу между live, estimated и simulated данными.

| Функция | Состояние MVP |
|---|---|
| Open-Meteo/CAMS air & weather | реальные внешние API; значения для произвольной точки — модельная grid estimate |
| OSM routes/geocoding | реальные публичные API |
| Almaty LightGBM | реальные веса и endpoint; live feed станций ещё не подключён |
| Incident photo classification | adapter реализован; production scene model не развёрнут, fallback синтетический |
| School dataset | четыре seed-записи Алматы имеют `is_demo_seed=true` |
| Parent notifications | событие сохраняется; фактический Expo Push/SMS delivery ещё не подключён |
| Community feed | содержит демонстрационные записи для judge flow |
| Exposure reduction | объяснимая heuristic estimate, не измеренная физиологическая доза |
| Cross-device hydration | Supabase writes есть; часть первоначального чтения остаётся local-first |

Синтетические данные допустимы правилами пятидневного хакатона и в UI/документации маркируются как **Simulated demo data**. Они не выдаются за показания официальных станций или результаты реальных интервью.

---

## Инженерное проектирование

- **Модульность:** routers содержат HTTP-контракты, services — доменную логику и provider adapters, schemas — валидацию, mobile `src/air` — отдельный product-domain.
- **Dependency inversion:** weather, maps, vision, LLM и storage выбираются конфигурацией; недоступность одного провайдера не должна обрушать основной сценарий.
- **Honest provenance:** каждый forecast/estimate хранит источник; Almaty LightGBM не подписывает CAMS-данные своим именем.
- **Local-first:** приложение остаётся читаемым при временной потере сети и хранит приватное состояние локально до синхронизации.
- **Security by boundary:** server secrets не входят в `EXPO_PUBLIC_*`; RLS защищает user-scoped таблицы; uploads ограничены по типу/размеру; CORS и rate limits конфигурируются.
- **Typed contracts:** TypeScript и Pydantic уменьшают расхождение mobile/backend payloads.
- **Versioned API:** все product endpoints находятся под `/api/v1`.
- **Android-first ADR:** Expo выбран ради единого TypeScript-кода, геолокации, камеры и быстрого выпуска APK; FastAPI изолирует data/ML pipeline.

---

## Локальный запуск

### Требования

- Node.js 20+ и npm 10+
- Python 3.11+
- Для Android: JDK 17, Android SDK Platform/Build Tools 36, запущенный emulator или подключённое устройство
- Supabase project для Auth/cloud sync; без него приложение можно открыть в demo-режиме, но регистрация и user-scoped sync не работают

### 1. Получить код

```powershell
git clone https://github.com/fichka/Mitair.git
cd mitair
```

### 2. Backend

```powershell
cd Mitair\backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Минимальный локальный профиль без Supabase Postgres:

```dotenv
MITAIR_BASE_URL=http://127.0.0.1:8001
MITAIR_CORS_ORIGINS=http://localhost:8081,http://127.0.0.1:8081
MITAIR_DATABASE_URL=sqlite+aiosqlite:///./data/mitair.db
MITAIR_STORAGE_PROVIDER=local
MITAIR_SUPABASE_AUTH_REQUIRED=false
MITAIR_WEATHER_PROVIDER=open-meteo
MITAIR_OBJECT_CONTEXT_PROVIDER=osm
MITAIR_VISION_PROVIDER=mock
MITAIR_EXPOSURE_MODEL_PROVIDER=heuristic
MITAIR_DEMO_MODE=true
```

Для полного Supabase/Auth-профиля заполните `.env`:

```dotenv
DATABASE_URL=postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres
MITAIR_SUPABASE_URL=https://PROJECT_REF.supabase.co
MITAIR_SUPABASE_SERVICE_ROLE_KEY=server_only_service_role_key
MITAIR_SUPABASE_AUTH_REQUIRED=true
MITAIR_STORAGE_PROVIDER=supabase
MITAIR_SUPABASE_STORAGE_BUCKET=scan-media

# Optional Gemini Copilot — server-side only
MITAIR_GEMINI_API_KEY=your_gemini_api_key
MITAIR_GEMINI_MODEL=gemini-3.5-flash
```

Примените Supabase migrations и запустите API:

```powershell
python scripts\apply_supabase_migrations.py
python -m uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```

Проверка: [http://127.0.0.1:8001/health](http://127.0.0.1:8001/health) · [Swagger UI](http://127.0.0.1:8001/docs)

### 3. Mobile client

Во втором терминале:

```powershell
cd Mitair\mobile
Copy-Item .env.local.example .env.local
npm ci
```

Заполните только публичные client-переменные:

```dotenv
# Web/local browser:
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8001/api/v1

# Android emulator вместо строки выше:
# EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8001/api/v1

EXPO_PUBLIC_SUPABASE_URL=https://PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
EXPO_PUBLIC_MITAIR_API_KEY=
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=
```

Запуск:

```powershell
npm run web       # browser preview
npm run android   # native Android build/emulator
```

Для физического телефона `EXPO_PUBLIC_API_BASE_URL` должен указывать на доступный телефону LAN/HTTPS адрес, а не `127.0.0.1` или `10.0.2.2`.

### 4. Supabase Auth

В Supabase Dashboard:

1. Включите Email provider и при необходимости подтверждение email.
2. Для Google OAuth добавьте callback `https://PROJECT_REF.supabase.co/auth/v1/callback` в Google Cloud.
3. В Supabase Redirect URLs разрешите `mitair://auth/callback`, локальный Expo URL и production origin.
4. Выполните migrations `001–006` строго по порядку.
5. Никогда не помещайте `service_role`, Google Client Secret или пароль Postgres в `EXPO_PUBLIC_*`.

---

## Проверка и сборка

```powershell
# Backend
cd Mitair\backend
.\.venv\Scripts\python.exe -m pytest -q

# Frontend
cd ..\mobile
npm run typecheck
npm run build:web

# Release APK with embedded JS bundle and signature verification
npm run android:verified-release
```

Текущая проверка TypeScript проходит (`tsc --noEmit`). Backend suite содержит 90 тестов; запускать его следует с изолированным test/demo env — production `.env` с обязательной Supabase Auth закономерно превращает anonymous write-сценарии в `401`.

---

## Основные API endpoints

```text
GET  /health
GET  /api/v1/air-quality/world
GET  /api/v1/air-quality/cities/{slug}
GET  /api/v1/air-quality/point
GET  /api/v1/air-quality/history
GET  /api/v1/air-quality/routes
POST /api/v1/air-quality/exposure
POST /api/v1/air-quality/exposure/reduce
POST /api/v1/air-quality/predict
POST /api/v1/air-quality/assistant
POST /api/v1/incidents/{report_id}/impact
GET  /api/v1/schools
POST /api/v1/schools/{school_key}/status
POST /api/v1/schools/{school_key}/notify-parents
```

---

## Безопасность и приватность

- Publishable Supabase key допустим в приложении; безопасность обеспечивается RLS, а не сокрытием client key.
- `service_role`, Postgres password, Google Client Secret и Gemini key существуют только на backend/secret manager.
- Все write endpoints могут требовать Supabase Bearer JWT; дополнительно доступны rate limiting и shared automation key.
- Координаты валидируются, изображения ограничены 10 МБ и форматами JPEG/PNG/WEBP.
- Приватные saved places не отображаются в публичной community-карте.
- Community reports могут публиковать приблизительную геолокацию; перед production launch необходимы consent, retention policy и account deletion flow.
- Mitair предоставляет экологическую навигацию, а не медицинский диагноз.

Подробный checklist: [`Mitair/docs/SECURITY.md`](Mitair/docs/SECURITY.md).

---

## Что после хакатона

1. Провести и задокументировать минимум 10 реальных problem interviews; заменить synthetic personas подтверждёнными инсайтами.
2. Подключить официальный/контрактный Almaty station feed с полями `pm1` и `um003` и включить LightGBM в live pipeline.
3. Развернуть scene classifier Smoke/Dust/Haze и измерить precision/recall на локальном датасете.
4. Подключить Expo Push для подписчиков School Safety и контролировать delivery rate/alert lead time.
5. Добавить managed routing/tiles и Redis rate limiting для production нагрузки.
6. Провести pilot с одной школой: измерять decision change rate и estimated avoidable exposure reduction.

---

## Документация

- [`Mitair/README.md`](Mitair/README.md) — технический обзор приложения
- [`Mitair/docs/SUPABASE_SETUP.md`](Mitair/docs/SUPABASE_SETUP.md) — Supabase и OAuth
- [`Mitair/docs/AIR_DEPLOYMENT.md`](Mitair/docs/AIR_DEPLOYMENT.md) — deployment
- [`Mitair/docs/NO_MOCKS_CHECKLIST.md`](Mitair/docs/NO_MOCKS_CHECKLIST.md) — граница real/demo
- [`Mitair/docs/RELEASE_APK.md`](Mitair/docs/RELEASE_APK.md) — Android release
- [`Mitair/docs/adr/001-android-stack.md`](Mitair/docs/adr/001-android-stack.md) — архитектурное решение

---

<p align="center"><strong>Mitair: не просто измерить воздух, а выбрать действие с меньшим воздействием.</strong></p>
