# Implementing the real incident image classifier (B1)

The **code path is already complete** — `YoloIncidentVisionAdapter.classify`
(`app/services/incident_vision.py`) POSTs the image to `yolo_inference_url` and
parses the response, and the client already sends the photo as `image_base64`
(`MitairApp.uriToBase64` → `fetchIncidentImpact`). What is missing is **an
actual model deployed behind that URL**. This doc specifies exactly what to build
and deploy. No further app code is required.

## Why a new model (not the existing one)

`notebooks/microplastic_yolov8s` is a **particle detector** for water scans; it
cannot classify smoke/dust/haze scenes. The incident engine needs a **scene
classifier** over the whole photo.

## Contract the backend already expects

`YoloIncidentVisionAdapter.classify` (incident_vision.py) calls:

```
POST {MITAIR_YOLO_INFERENCE_URL}
Headers: Authorization: {MITAIR_YOLO_AUTH_SCHEME} {MITAIR_YOLO_API_KEY}   # if key set
Body (multipart/form-data):
  image = <jpeg bytes>            # field name MUST be "image"
  note  = <user's report note>   # optional text hint
```

Expected JSON response (any missing field falls back gracefully):

```json
{ "category": "Smoke" | "Dust" | "Haze" | "Other",
  "confidence": 0.0-1.0,
  "visibility_score": 0.0-1.0 }
```

- `category` outside the four labels is coerced to `"Other"`.
- `confidence` and `visibility_score` are clamped to `[0,1]`.
- On any HTTP/parse failure or 5xx-after-retries the adapter falls back to the
  deterministic `MockIncidentVisionAnalyzer` — so a flaky endpoint degrades, it
  does not crash. Retries honor `yolo_max_retries` / `yolo_retry_backoff_seconds`.

## Build options (pick one)

1. **YOLOv8-cls** fine-tuned on 4 classes (Smoke/Dust/Haze/Other). Fastest
   inference; needs a labeled scene dataset (~500–2000 imgs/class). Map the top-1
   class → `category`, its softmax prob → `confidence`. Derive `visibility_score`
   from a simple contrast/haze metric (e.g. dark-channel prior) or a second head.
2. **CLIP zero-shot** (no training): score the image against prompts
   `["a photo of thick smoke", "a photo of dust", "a photo of haze/smog",
   "a clear scene"]`; softmax over the 4 → `category` + `confidence`. Lower
   accuracy, zero labeling cost — good first cut.

## Serving

Wrap the model in a tiny FastAPI/Flask service exposing the multipart contract
above. Reference implementation shape:

```python
@app.post("/classify")
async def classify(image: UploadFile, note: str = Form("")):
    img = Image.open(io.BytesIO(await image.read())).convert("RGB")
    probs = model.predict(img)                 # {Smoke:..,Dust:..,Haze:..,Other:..}
    category = max(probs, key=probs.get)
    return {"category": category,
            "confidence": round(float(probs[category]), 2),
            "visibility_score": round(float(haze_metric(img)), 2)}
```

Deploy anywhere reachable over HTTPS (Modal, Cloud Run, a GPU box). Note
`modal_air_quality.py` already exists as a Modal-hosting precedent in this repo.

## Wire it on

Set backend env (see `docs/NO_MOCKS_CHECKLIST.md`):

```
MITAIR_VISION_PROVIDER=yolo
MITAIR_YOLO_INFERENCE_URL=https://<your-service>/classify
MITAIR_YOLO_API_KEY=<optional>
```

`_build_incident_analyzer` (incident_vision.py) switches to the real adapter when
`vision_provider == "yolo"`.

## Verify

- Unit parity test already exists: `tests/test_incident_vision.py::test_yolo_adapter_parses_real_model_response`
  (mocks `httpx.Client`). Point it at a live URL in a manual integration test.
- End-to-end: submit a community report with a smoke photo → the impact card's
  `classification.category` should reflect the **pixels**, and change if you swap
  the photo while keeping the note constant (proving it is not note-only).
