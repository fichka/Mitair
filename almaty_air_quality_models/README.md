# Almaty PM2.5 Forecast — готовые веса

Модели прогнозируют PM2.5 одной станции через **1, 6, 12 и 24 часа**.

## Архитектура

Победитель на каждом горизонте: residual LightGBM. Модель предсказывает изменение PM2.5, а итог считается так:

```python
prediction = max(0, current_pm25 + alpha * predicted_delta)
```

Это устойчивее прямого прогноза абсолютного значения и гарантирует сравнение с сильным persistence baseline.

## Честный temporal holdout

- Validation: 2025-07-15 — 2025-09-01 UTC
- Test: 2025-09-01 — 2025-10-15 UTC
- На test: 32 867 наблюдений для каждого горизонта
- После выбора архитектуры финальные веса переобучены на всей доступной истории до 2026-01-07

| Горизонт | Persistence MAE | Model MAE | Улучшение | RMSE | sMAPE |
|---:|---:|---:|---:|---:|---:|
| 1 час | 2.624 | 2.383 | 9.2% | 11.802 | 21.83% |
| 6 часов | 6.981 | 5.466 | 21.7% | 22.278 | 36.72% |
| 12 часов | 8.559 | 6.499 | 24.1% | 25.226 | 40.28% |
| 24 часа | 7.941 | 7.234 | 8.9% | 31.672 | 42.15% |

Точные метрики всех кандидатов находятся в `reports/evaluation_metrics.json`.

## Инференс

Установить минимальные зависимости:

```bash
pip install -r requirements-inference.txt
```

CSV должен содержать минимум 169 последних почасовых строк на станцию и колонки:

```text
datetime, location_id, pm25, pm1, pm10, relativehumidity,
temperature, um003, lat, lon, provider_name
```

Запуск:

```bash
python predict.py --input recent_air_quality.csv --weights weights --output predictions.csv
```

Результат:

```text
datetime,location_id,pm25_current,pm25_pred_h1,pm25_pred_h6,pm25_pred_h12,pm25_pred_h24
```

## Оптимизация

- Используются нативные LightGBM weights `.lgb.txt` без Python-pickle зависимости.
- В модели оставлено только число деревьев, выбранное early stopping.
- Для удобства также приложены сжатые `.joblib` копии.
- Single-thread CPU latency на одной строке: примерно 0.06–0.21 мс после загрузки.
- Самая большая модель h1: около 11.5 МБ native и 4.7 МБ joblib.

## Важное

`location_id_map.json` фиксирует кодирование станций. Новая неизвестная станция получает category `-1`, но модель продолжает использовать координаты, историю PM2.5 и городские признаки.

## Переобучение на исходном Kaggle CSV

```bash
python retrain.py --data air_quality_data.csv --weights weights
```

Команда использует зафиксированную схему признаков, кодирование станций и число деревьев из финального manifest.
