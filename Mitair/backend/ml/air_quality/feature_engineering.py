from __future__ import annotations
import json
from pathlib import Path
import numpy as np
import pandas as pd

BASE_NUMERIC = ['pm25','pm1','pm10','relativehumidity','temperature','um003','lat','lon']
REQUIRED = ['datetime','location_id','pm25']


def load_mappings(weights_dir: str | Path):
    weights_dir = Path(weights_dir)
    location_map_raw = json.loads((weights_dir/'location_id_map.json').read_text())
    location_map = {int(k): int(v) for k,v in location_map_raw.items()}
    summary = json.loads((weights_dir/'data_summary.json').read_text())
    provider_map = {str(k): int(v) for k,v in summary['provider_map'].items()}
    return location_map, provider_map


def build_features(raw: pd.DataFrame, weights_dir: str | Path) -> pd.DataFrame:
    missing = [c for c in REQUIRED if c not in raw.columns]
    if missing:
        raise ValueError(f'Отсутствуют обязательные колонки: {missing}')
    d = raw.copy()
    d['datetime'] = pd.to_datetime(d['datetime'], utc=True, errors='coerce')
    d = d.dropna(subset=['datetime','location_id']).copy()
    for c in BASE_NUMERIC:
        if c not in d.columns: d[c] = np.nan
        d[c] = pd.to_numeric(d[c], errors='coerce').astype('float32')
    if 'provider_name' not in d.columns: d['provider_name'] = 'unknown'
    d['location_id_raw'] = pd.to_numeric(d['location_id'], errors='coerce').astype('Int64')
    d = d.dropna(subset=['location_id_raw']).copy()
    d['location_id_raw'] = d['location_id_raw'].astype('int64')
    d = d.sort_values(['location_id_raw','datetime']).drop_duplicates(['location_id_raw','datetime'],keep='last').reset_index(drop=True)
    location_map, provider_map = load_mappings(weights_dir)
    d['location_id'] = d['location_id_raw'].map(location_map).fillna(-1).astype('int16')
    d['provider_code'] = d['provider_name'].astype(str).map(provider_map).fillna(-1).astype('int8')
    d.drop(columns=['provider_name'], inplace=True)

    t=d.datetime; hr=t.dt.hour.to_numpy(); dw=t.dt.dayofweek.to_numpy(); dy=t.dt.dayofyear.to_numpy(); mo=t.dt.month.to_numpy()
    tf=pd.DataFrame({
        'hour_sin':np.sin(2*np.pi*hr/24).astype('float32'),'hour_cos':np.cos(2*np.pi*hr/24).astype('float32'),
        'dow_sin':np.sin(2*np.pi*dw/7).astype('float32'),'dow_cos':np.cos(2*np.pi*dw/7).astype('float32'),
        'doy_sin':np.sin(2*np.pi*dy/365.25).astype('float32'),'doy_cos':np.cos(2*np.pi*dy/365.25).astype('float32'),
        'month_sin':np.sin(2*np.pi*mo/12).astype('float32'),'month_cos':np.cos(2*np.pi*mo/12).astype('float32'),
        'is_weekend':(dw>=5).astype('int8')})
    d=pd.concat([d,tf],axis=1)

    # Группировка по raw ID нужна, чтобы все новые станции (-1) не смешивались.
    g=d.groupby('location_id_raw',sort=False)
    ps=[]
    for lag in [1,2,3,6,12,24,48,72,168]:
        s=g.pm25.shift(lag).astype('float32');s.name=f'pm25_lag_{lag}';ps.append(s)
    for col in ['temperature','relativehumidity','pm1','pm10','um003']:
        for lag in [1,6,24]:
            s=g[col].shift(lag).astype('float32');s.name=f'{col}_lag_{lag}';ps.append(s)
    for w in [3,6,12,24,48,72,168]:
        r=g.pm25.rolling(w,min_periods=max(2,w//4))
        for name,x in [('mean',r.mean()),('std',r.std()),('min',r.min()),('max',r.max())]:
            s=x.reset_index(level=0,drop=True).astype('float32');s.name=f'pm25_roll_{name}_{w}';ps.append(s)
    for span in [6,24,72]:
        s=g.pm25.ewm(span=span,adjust=False,min_periods=2).mean().reset_index(level=0,drop=True).astype('float32')
        s.name=f'pm25_ewm_{span}';ps.append(s)
    d=pd.concat([d,pd.concat(ps,axis=1)],axis=1)
    for lag in [1,3,6,24]: d[f'pm25_diff_{lag}']=(d.pm25-d[f'pm25_lag_{lag}']).astype('float32')
    d['temp_diff_1']=(d.temperature-d.temperature_lag_1).astype('float32')
    d['humidity_diff_1']=(d.relativehumidity-d.relativehumidity_lag_1).astype('float32')
    d['pm25_vs_roll24']=(d.pm25-d.pm25_roll_mean_24).astype('float32')
    d['pm25_ratio_roll24']=(d.pm25/(d.pm25_roll_mean_24.abs()+1)).clip(0,20).astype('float32')

    city=d.groupby('datetime').pm25.agg(['median','mean','std','min','max','count']).sort_index()
    city.columns=[f'city_pm25_{x}' for x in city.columns]
    city=city.reindex(pd.date_range(city.index.min(),city.index.max(),freq='h',tz='UTC'))
    for lag in [1,6,24]:
        city[f'city_pm25_median_lag_{lag}']=city.city_pm25_median.shift(lag)
        city[f'city_pm25_mean_lag_{lag}']=city.city_pm25_mean.shift(lag)
    city['city_pm25_median_roll24']=city.city_pm25_median.rolling(24,min_periods=6).mean()
    city['city_pm25_median_roll168']=city.city_pm25_median.rolling(168,min_periods=24).mean()
    city=city.astype('float32').reset_index(names='datetime')
    d=d.merge(city,on='datetime',how='left').sort_values(['location_id_raw','datetime']).reset_index(drop=True)
    d['station_minus_city']=(d.pm25-d.city_pm25_median).astype('float32')
    return d
