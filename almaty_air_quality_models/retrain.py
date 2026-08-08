from __future__ import annotations
import argparse,json
from pathlib import Path
import lightgbm as lgb
import pandas as pd
from feature_engineering import build_features

PARAMS = dict(
    objective='regression_l1', learning_rate=0.025, num_leaves=127,
    min_child_samples=80, subsample=0.85, subsample_freq=1,
    colsample_bytree=0.90, reg_alpha=0.20, reg_lambda=3.0,
    random_state=20260717, n_jobs=6, verbosity=-1,
    force_col_wise=True, max_bin=127,
)

def main():
    p=argparse.ArgumentParser(description='Переобучение финальных residual LightGBM моделей.')
    p.add_argument('--data',required=True)
    p.add_argument('--weights',default='weights')
    a=p.parse_args();wdir=Path(a.weights)
    manifest=json.loads((wdir/'model_manifest.json').read_text())
    raw=pd.read_csv(a.data);d=build_features(raw,wdir)
    f=manifest['features'];g=d.groupby('location_id_raw',sort=False)
    for h in manifest['horizons_hours']:
        target=g.pm25.shift(-int(h));ok=target.notna()&d.pm25.notna()
        delta=target.loc[ok]-d.loc[ok,'pm25']
        trees=int(manifest['models'][str(h)]['trees'])
        model=lgb.LGBMRegressor(n_estimators=trees,**PARAMS)
        model.fit(d.loc[ok,f],delta,categorical_feature=['location_id','provider_code'])
        path=wdir/manifest['models'][str(h)]['native_file'];model.booster_.save_model(str(path))
        print(f'h={h}: rows={int(ok.sum())}, trees={trees}, saved={path}')
if __name__=='__main__':main()
