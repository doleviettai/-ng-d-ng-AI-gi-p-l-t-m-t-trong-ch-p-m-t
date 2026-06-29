"""
FastAPI Backend - AI Face Style Changer
Nhận frame + mask từ browser, gọi FAL.ai FLUX inpainting, trả kết quả
"""

import base64
import io
import os
import time
import asyncio
from typing import Optional

import fal_client
import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from PIL import Image

from dotenv import load_dotenv
load_dotenv()  # ← thêm 2 dòng này

app = FastAPI(title="Face Style API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ===================== STYLES =====================
STYLES: dict[str, str] = {
    "anime":      "Transform only the masked face into anime style, large expressive eyes, smooth skin, beautiful hair, vibrant colors, keep the same face identity, preserve facial structure, do not change background, do not change clothes, masterpiece, high detail",
    "vangogh":    "Transform only the masked face into Van Gogh oil painting style, visible brush strokes, thick oil paint texture, warm colors, Post-Impressionism, keep the same face identity, preserve facial structure, do not change background, museum quality",
    "cyberpunk":  "Transform only the masked face into cyberpunk neon style, neon blue and pink lights, glowing effects, futuristic atmosphere, high contrast, keep the same face identity, preserve facial structure, do not change background, ultra detailed",
    "cartoon":    "Transform only the masked face into cartoon style, cute expression, clean outlines, bright colors, Pixar inspired, keep the same face identity, do not change background, high quality",
    "pencil":     "Transform only the masked face into pencil sketch, graphite drawing, fine lines, white paper background, realistic shading, keep the same face identity, preserve facial structure, do not change background, high detail",
    "fantasy":    "Transform only the masked face into fantasy style, magical atmosphere, golden light, beautiful ornaments, glowing effects, keep the same face identity, preserve facial structure, do not change background, epic artwork",
    "3d":         "Transform only the masked face into a realistic 3D character, Pixar quality, smooth skin, soft lighting, cinematic rendering, keep the same face identity, do not change background, octane render, ultra detailed",
    "watercolor": "Transform only the masked face into watercolor painting, soft edges, flowing pigments, light pastel colors, paper texture, keep the same face identity, preserve facial structure, do not change background, artistic",
    "zombie":     "Transform only the masked face into zombie horror style, damaged skin, dark veins, horror atmosphere, dark muted colors, keep the same face structure, do not change background, cinematic lighting, high detail",
    "samurai":    "Transform only the masked face into Japanese samurai warrior style, traditional armor, dramatic lighting, historical Japanese painting, keep the same face identity, do not change background, ultra detailed",
}

NEGATIVE_PROMPT = (
    "blurry, low quality, low resolution, extra face, extra eyes, "
    "deformed, cropped, duplicate, bad anatomy, text, watermark, logo, "
    "disfigured, mutated, ugly, extra limbs"
)


# ===================== SCHEMAS =====================
class StyleRequest(BaseModel):
    image_b64: str          # base64 của frame gốc (JPEG)
    mask_b64: str           # base64 của mask (PNG grayscale)
    style: str              # key trong STYLES
    strength: float = 0.85  # 0.7-0.95


class StyleResponse(BaseModel):
    result_b64: str         # base64 ảnh kết quả (JPEG)
    style: str
    elapsed_ms: int


# ===================== HELPER =====================
def b64_to_pil(b64: str) -> Image.Image:
    data = base64.b64decode(b64)
    return Image.open(io.BytesIO(data)).convert("RGB")


def pil_to_b64(img: Image.Image, fmt="JPEG", quality=90) -> str:
    buf = io.BytesIO()
    img.save(buf, format=fmt, quality=quality)
    return base64.b64encode(buf.getvalue()).decode()


def pil_to_fal_url(img: Image.Image, fmt="PNG") -> str:
    """Convert PIL Image → base64 data URL để gửi lên FAL"""
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    b64 = base64.b64encode(buf.getvalue()).decode()
    mime = "image/png" if fmt == "PNG" else "image/jpeg"
    return f"data:{mime};base64,{b64}"


async def run_fal_flux(image: Image.Image, mask: Image.Image, prompt: str, strength: float) -> Image.Image:
    """Gọi FAL.ai FLUX inpainting async"""
    # Resize về 768x768 để cân bằng quality vs speed
    target = (768, 768)
    orig_size = image.size
    image_resized = image.resize(target, Image.LANCZOS)
    mask_resized  = mask.resize(target, Image.LANCZOS).convert("L")

    result = await asyncio.to_thread(
        fal_client.run,
        "fal-ai/flux/dev/image-to-image",   # hoặc fal-ai/flux-pro/v1/fill cho inpainting
        arguments={
            "image_url":       pil_to_fal_url(image_resized, "JPEG"),
            "mask_url":        pil_to_fal_url(mask_resized,  "PNG"),
            "prompt":          prompt,
            "negative_prompt": NEGATIVE_PROMPT,
            "num_inference_steps": 28,
            "strength":        strength,
            "guidance_scale":  3.5,
            "num_images":      1,
            "enable_safety_checker": False,
        }
    )

    # Download ảnh kết quả
    image_url = result["images"][0]["url"]
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.get(image_url)
        resp.raise_for_status()

    result_img = Image.open(io.BytesIO(resp.content)).convert("RGB")
    # Resize về kích thước gốc
    return result_img.resize(orig_size, Image.LANCZOS)


# ===================== ENDPOINTS =====================
@app.get("/api/styles")
def get_styles():
    return {"styles": list(STYLES.keys())}


@app.get("/health")
def health():
    return {"status": "ok", "fal_key_set": bool(os.getenv("FAL_KEY"))}


@app.post("/api/style", response_model=StyleResponse)
async def apply_style(req: StyleRequest):
    if req.style not in STYLES:
        raise HTTPException(400, f"Style '{req.style}' không hợp lệ. Chọn: {list(STYLES.keys())}")

    if not os.getenv("FAL_KEY"):
        raise HTTPException(500, "FAL_KEY chưa được set. Thêm vào file .env")

    t0 = time.time()

    try:
        image = b64_to_pil(req.image_b64)
        mask  = b64_to_pil(req.mask_b64)
        prompt = STYLES[req.style]

        result_img = await run_fal_flux(image, mask, prompt, req.strength)
        result_b64 = pil_to_b64(result_img, quality=88)

        elapsed_ms = int((time.time() - t0) * 1000)
        return StyleResponse(result_b64=result_b64, style=req.style, elapsed_ms=elapsed_ms)

    except Exception as e:
        raise HTTPException(500, f"Lỗi xử lý: {str(e)}")