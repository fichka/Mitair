from pathlib import Path
from typing import Any

import modal


MODEL_LOCAL_PATH = Path("notebooks/microplastic_yolov8s/weights/best.onnx")
MODEL_REMOTE_PATH = "/models/best.onnx"
INPUT_SIZE = 1440

app = modal.App("mitair-yolo")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "fastapi[standard]==0.116.1",
        "numpy==2.4.5",
        "onnxruntime==1.26.0",
        "pillow==11.3.0",
        "python-multipart==0.0.20",
    )
    .add_local_file(MODEL_LOCAL_PATH, MODEL_REMOTE_PATH, copy=True)
)


@app.function(image=image, cpu=4, memory=4096, timeout=120)
@modal.asgi_app()
def yolo_api():
    import os
    from io import BytesIO

    import numpy as np
    import onnxruntime as ort
    from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
    from PIL import Image, ImageOps, UnidentifiedImageError

    session = ort.InferenceSession(MODEL_REMOTE_PATH, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    api = FastAPI(title="Mitair YOLO API")
    expected_api_key = os.getenv("MITAIR_YOLO_API_KEY")
    confidence_threshold = float(os.getenv("MITAIR_YOLO_CONFIDENCE", "0.25"))
    iou_threshold = float(os.getenv("MITAIR_YOLO_IOU", "0.45"))
    max_detections = int(os.getenv("MITAIR_YOLO_MAX_DETECTIONS", "300"))

    def require_api_key(authorization: str | None) -> None:
        if expected_api_key and authorization != f"Bearer {expected_api_key}":
            raise HTTPException(status_code=401, detail="Invalid YOLO API key")

    def preprocess(source_image: Image.Image) -> tuple[np.ndarray, float, int, int]:
        width, height = source_image.size
        scale = min(INPUT_SIZE / width, INPUT_SIZE / height)
        resized_width = int(round(width * scale))
        resized_height = int(round(height * scale))
        resized = source_image.resize((resized_width, resized_height), Image.Resampling.BILINEAR)
        pad_left = (INPUT_SIZE - resized_width) // 2
        pad_top = (INPUT_SIZE - resized_height) // 2
        canvas = Image.new("RGB", (INPUT_SIZE, INPUT_SIZE), (114, 114, 114))
        canvas.paste(resized, (pad_left, pad_top))
        array = np.asarray(canvas, dtype=np.float32) / 255.0
        array = np.transpose(array, (2, 0, 1))[None, ...]
        return array, scale, pad_left, pad_top

    def iou(box: np.ndarray, boxes: np.ndarray) -> np.ndarray:
        x1 = np.maximum(box[0], boxes[:, 0])
        y1 = np.maximum(box[1], boxes[:, 1])
        x2 = np.minimum(box[2], boxes[:, 2])
        y2 = np.minimum(box[3], boxes[:, 3])
        intersection = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
        box_area = np.maximum(0.0, box[2] - box[0]) * np.maximum(0.0, box[3] - box[1])
        boxes_area = np.maximum(0.0, boxes[:, 2] - boxes[:, 0]) * np.maximum(0.0, boxes[:, 3] - boxes[:, 1])
        return intersection / np.maximum(box_area + boxes_area - intersection, 1e-6)

    def nms(boxes: np.ndarray, scores: np.ndarray) -> list[int]:
        order = scores.argsort()[::-1]
        keep: list[int] = []
        while order.size > 0 and len(keep) < max_detections:
            current = int(order[0])
            keep.append(current)
            if order.size == 1:
                break
            remaining = order[1:]
            order = remaining[iou(boxes[current], boxes[remaining]) <= iou_threshold]
        return keep

    @api.get("/health")
    async def health() -> dict[str, Any]:
        return {"status": "ok", "service": "mitair-yolo", "model": MODEL_REMOTE_PATH}

    @api.post("/infer")
    async def infer(
        image: UploadFile = File(...),
        latitude: str = Form(""),
        longitude: str = Form(""),
        water_source_type: str = Form(""),
        note: str = Form(""),
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        del latitude, longitude, water_source_type, note
        require_api_key(authorization)

        try:
            source_image = ImageOps.exif_transpose(Image.open(BytesIO(await image.read()))).convert("RGB")
        except UnidentifiedImageError as exc:
            raise HTTPException(status_code=422, detail="Uploaded file is not a valid image") from exc

        image_width, image_height = source_image.size
        input_tensor, scale, pad_left, pad_top = preprocess(source_image)
        output = session.run(None, {input_name: input_tensor})[0][0]
        predictions = output.T
        if predictions.shape[1] < 5:
            return {"detections": [], "particle_count": 0, "image_width": image_width, "image_height": image_height}

        scores = predictions[:, 4]
        mask = scores >= confidence_threshold
        predictions = predictions[mask]
        scores = scores[mask]
        if predictions.size == 0:
            return {"detections": [], "particle_count": 0, "image_width": image_width, "image_height": image_height}

        cx, cy, w, h = predictions[:, 0], predictions[:, 1], predictions[:, 2], predictions[:, 3]
        boxes = np.stack((cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2), axis=1)
        boxes[:, [0, 2]] = (boxes[:, [0, 2]] - pad_left) / scale
        boxes[:, [1, 3]] = (boxes[:, [1, 3]] - pad_top) / scale
        boxes[:, [0, 2]] = np.clip(boxes[:, [0, 2]], 0, image_width)
        boxes[:, [1, 3]] = np.clip(boxes[:, [1, 3]], 0, image_height)

        detections: list[dict[str, Any]] = []
        for index in nms(boxes, scores):
            x1, y1, x2, y2 = boxes[index]
            width = max(0.0, float(x2 - x1))
            height = max(0.0, float(y2 - y1))
            if width <= 0.0 or height <= 0.0:
                continue
            detections.append(
                {
                    "label": "microplastic particle",
                    "confidence": round(float(scores[index]), 4),
                    "x": round(float(x1) / image_width, 4),
                    "y": round(float(y1) / image_height, 4),
                    "width": round(width / image_width, 4),
                    "height": round(height / image_height, 4),
                }
            )

        return {
            "detections": detections,
            "particle_count": len(detections),
            "image_width": image_width,
            "image_height": image_height,
        }

    return api
