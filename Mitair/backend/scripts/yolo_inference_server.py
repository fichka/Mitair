from __future__ import annotations

import os
from io import BytesIO
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

try:
    from ultralytics import YOLO
except ImportError as exc:  # pragma: no cover - import guard for runtime setup
    raise RuntimeError(
        "ultralytics is required for the YOLO inference server. "
        "Install it with: pip install ultralytics"
    ) from exc


BASE_DIR = Path(__file__).resolve().parent.parent


def _load_env_file() -> None:
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return

    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file()

DEFAULT_MODEL_PATH = os.getenv("MITAIR_YOLO_MODEL_PATH", "models/best.pt")
DEFAULT_HOST = os.getenv("MITAIR_YOLO_SERVER_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.getenv("MITAIR_YOLO_SERVER_PORT", "9000"))
DEFAULT_DEVICE = os.getenv("MITAIR_YOLO_DEVICE", "cpu")
DEFAULT_CONFIDENCE = float(os.getenv("MITAIR_YOLO_CONFIDENCE", "0.25"))
DEFAULT_IOU = float(os.getenv("MITAIR_YOLO_IOU", "0.45"))
DEFAULT_MAX_DETECTIONS = int(os.getenv("MITAIR_YOLO_MAX_DETECTIONS", "300"))


class DetectionOut(BaseModel):
    label: str
    confidence: float
    x: float
    y: float
    width: float
    height: float


class InferenceResponse(BaseModel):
    detections: list[DetectionOut]
    particle_count: int
    image_width: int
    image_height: int


def _resolve_model_path(raw_path: str) -> Path:
    candidate = Path(raw_path)
    if not candidate.is_absolute():
        candidate = BASE_DIR / candidate
    return candidate


MODEL_PATH = _resolve_model_path(DEFAULT_MODEL_PATH)
if not MODEL_PATH.exists():
    raise RuntimeError(
        f"YOLO model not found at {MODEL_PATH}. "
        "Set MITAIR_YOLO_MODEL_PATH to your .pt file before starting the server."
    )

model = YOLO(str(MODEL_PATH))
app = FastAPI(title="Mitair YOLO Inference Server")


@app.get("/")
async def root() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "yolo-inference",
        "model_path": str(MODEL_PATH),
        "device": DEFAULT_DEVICE,
    }


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "model_path": str(MODEL_PATH), "device": DEFAULT_DEVICE}


@app.post("/infer", response_model=InferenceResponse)
async def infer(
    image: UploadFile = File(...),
    latitude: str = Form(""),
    longitude: str = Form(""),
    water_source_type: str = Form(""),
    note: str = Form(""),
) -> InferenceResponse:
    del latitude, longitude, water_source_type, note

    try:
        raw_bytes = await image.read()
        source_image = Image.open(BytesIO(raw_bytes)).convert("RGB")
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=422, detail="Uploaded file is not a valid image") from exc

    image_width, image_height = source_image.size
    prediction = model.predict(
        source_image,
        device=DEFAULT_DEVICE,
        conf=DEFAULT_CONFIDENCE,
        iou=DEFAULT_IOU,
        max_det=DEFAULT_MAX_DETECTIONS,
        verbose=False,
    )
    if not prediction:
        return InferenceResponse(
            detections=[],
            particle_count=0,
            image_width=image_width,
            image_height=image_height,
        )

    result = prediction[0]
    detections: list[DetectionOut] = []
    boxes = getattr(result, "boxes", None)
    if boxes is not None and boxes.xywhn is not None:
        xywhn = boxes.xywhn.cpu().tolist()
        confidences = boxes.conf.cpu().tolist() if boxes.conf is not None else []
        classes = boxes.cls.cpu().tolist() if boxes.cls is not None else []
        names = result.names if isinstance(result.names, dict) else {}

        for index, values in enumerate(xywhn):
            if len(values) != 4:
                continue
            center_x, center_y, width, height = [float(value) for value in values]
            x = max(0.0, min(1.0, center_x - (width / 2)))
            y = max(0.0, min(1.0, center_y - (height / 2)))
            width = max(0.0, min(1.0, width))
            height = max(0.0, min(1.0, height))
            class_id = int(classes[index]) if index < len(classes) else -1
            label = str(names.get(class_id, "microplastic particle"))
            confidence = float(confidences[index]) if index < len(confidences) else 0.0
            detections.append(
                DetectionOut(
                    label=label,
                    confidence=round(confidence, 4),
                    x=round(x, 4),
                    y=round(y, 4),
                    width=round(width, 4),
                    height=round(height, 4),
                )
            )

    return InferenceResponse(
        detections=detections,
        particle_count=len(detections),
        image_width=image_width,
        image_height=image_height,
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=DEFAULT_HOST, port=DEFAULT_PORT)
