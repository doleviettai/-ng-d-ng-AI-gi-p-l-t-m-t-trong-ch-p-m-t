// utils/api.js
const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

export async function applyStyle({ imageB64, maskB64, style, strength = 0.85 }) {
  const res = await fetch(`${BASE_URL}/api/style`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      image_b64: imageB64,
      mask_b64:  maskB64,
      style,
      strength,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "API error");
  }

  return res.json();
}

export async function getStyles() {
  const res = await fetch(`${BASE_URL}/api/styles`);
  return res.json();
}