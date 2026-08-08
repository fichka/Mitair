from __future__ import annotations
import argparse,json
from pathlib import Path
import lightgbm as lgb
import numpy as np
import pandas as pd
from .feature_engineering import build_features

class PM25Forecaster:
    def __init__(self, weights_dir: str | Path):
        self.weights_dir=Path(weights_dir)
        self.manifest=json.loads((self.weights_dir/'model_manifest.json').read_text())
        self.features=self.manifest['features']
        self.models={}
        for h,spec in self.manifest['models'].items():
            # LightGBM's Windows file loader cannot reliably open model paths
            # containing Cyrillic characters. Python can, so load the model
            # text first and construct the booster from memory on every OS.
            model_text=(self.weights_dir/spec['native_file']).read_text(encoding='utf-8')
            self.models[int(h)]=(lgb.Booster(model_str=model_text),float(spec['alpha']))
    def predict_engineered(self, rows: pd.DataFrame)->pd.DataFrame:
        missing=[c for c in self.features if c not in rows.columns]
        if missing: raise ValueError(f'Не хватает признаков: {missing[:10]}')
        X=rows[self.features].to_numpy(dtype=np.float32,copy=True)
        current=rows['pm25'].to_numpy(np.float32)
        out=rows[['datetime','location_id_raw']].rename(columns={'location_id_raw':'location_id'}).copy()
        out['pm25_current']=current
        for h,(model,alpha) in self.models.items():
            delta=model.predict(X,num_threads=1)
            out[f'pm25_pred_h{h}']=np.maximum(0,current+alpha*delta)
        return out
    def predict_raw(self,raw:pd.DataFrame,latest_only:bool=True)->pd.DataFrame:
        f=build_features(raw,self.weights_dir)
        if latest_only:
            f=f.sort_values('datetime').groupby('location_id_raw',as_index=False).tail(1)
        f=f[f.pm25.notna()].copy()
        return self.predict_engineered(f)

def main():
    p=argparse.ArgumentParser(description='Прогноз PM2.5 на 1/6/12/24 часа.')
    p.add_argument('--input',required=True,help='CSV минимум с 169 часами истории на станцию.')
    p.add_argument('--weights',default='weights')
    p.add_argument('--output',default='predictions.csv')
    p.add_argument('--all-rows',action='store_true')
    a=p.parse_args();raw=pd.read_csv(a.input);model=PM25Forecaster(a.weights);pred=model.predict_raw(raw,latest_only=not a.all_rows);pred.to_csv(a.output,index=False);print(pred.to_string(index=False));print('Saved:',Path(a.output).resolve())
if __name__=='__main__':main()
