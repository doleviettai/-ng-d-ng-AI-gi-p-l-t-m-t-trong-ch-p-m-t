// hooks/useBlinkDetector.js
// MediaPipe Face Mesh chạy 100% trên browser - không gửi video lên server
import { useEffect, useRef, useState, useCallback } from "react";

const EAR_THRESHOLD = 0.22;  // Ngưỡng mắt nhắm
const BLINK_FRAMES  = 2;     // Frame liên tiếp để tính blink
const COOLDOWN_MS   = 2000;  // ms giữa 2 blink

// MediaPipe landmark indices
const LEFT_EYE  = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE = [33,  160, 158, 133, 153, 144];

// Face oval để tạo mask
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109
];

function eyeAspectRatio(landmarks, indices, w, h) {
  const pts = indices.map(i => ({
    x: landmarks[i].x * w,
    y: landmarks[i].y * h,
  }));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const A = dist(pts[1], pts[5]);
  const B = dist(pts[2], pts[4]);
  const C = dist(pts[0], pts[3]);
  return (A + B) / (2 * C + 1e-6);
}

export function useBlinkDetector({ onBlink, enabled = true }) {
  const videoRef      = useRef(null);
  const canvasRef     = useRef(null);
  const maskCanvasRef = useRef(null);
  const faceMeshRef   = useRef(null);

  const blinkCounterRef  = useRef(0);
  const lastBlinkTimeRef = useRef(0);

  const [ear, setEar]               = useState(1.0);
  const [faceFound, setFaceFound]   = useState(false);
  const [blinkCount, setBlinkCount] = useState(0);
  const [isReady, setIsReady]       = useState(false);

  // Tạo face mask PNG dạng base64
  const getFaceMaskB64 = useCallback((landmarks, w, h) => {
    const mc = maskCanvasRef.current;
    if (!mc) return null;
    mc.width  = w;
    mc.height = h;
    const ctx = mc.getContext("2d");
    ctx.clearRect(0, 0, w, h);

    // Vẽ polygon khuôn mặt
    ctx.fillStyle = "white";
    ctx.beginPath();
    FACE_OVAL.forEach((idx, i) => {
      const x = landmarks[idx].x * w;
      const y = landmarks[idx].y * h;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();

    // Blur nhẹ mép mask
    ctx.filter = "blur(8px)";
    ctx.drawImage(mc, 0, 0);
    ctx.filter = "none";

    return mc.toDataURL("image/png").split(",")[1];
  }, []);

  // Lấy frame hiện tại dạng base64 JPEG
  const getFrameB64 = useCallback(() => {
    const video = videoRef.current;
    const fc    = canvasRef.current;
    if (!video || !fc) return null;
    fc.width  = video.videoWidth;
    fc.height = video.videoHeight;
    const ctx = fc.getContext("2d");
    ctx.drawImage(video, 0, 0);
    return fc.toDataURL("image/jpeg", 0.88).split(",")[1];
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let camera = null;

    const initMediaPipe = async () => {
      // Chờ CDN load xong
      while (!window.FaceMesh || !window.Camera) {
        await new Promise(r => setTimeout(r, 100));
      }

      const faceMesh = new window.FaceMesh({
        locateFile: (file) =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
      });

      faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      faceMesh.onResults((results) => {
        if (!results.multiFaceLandmarks?.length) {
          setFaceFound(false);
          return;
        }
        setFaceFound(true);

        const lms   = results.multiFaceLandmarks[0];
        const video = videoRef.current;
        if (!video) return;

        const w = video.videoWidth;
        const h = video.videoHeight;

        const leftEar  = eyeAspectRatio(lms, LEFT_EYE,  w, h);
        const rightEar = eyeAspectRatio(lms, RIGHT_EYE, w, h);
        const avgEar   = (leftEar + rightEar) / 2;
        setEar(avgEar);

        const now = Date.now();
        if (avgEar < EAR_THRESHOLD) {
          blinkCounterRef.current += 1;
        } else {
          if (blinkCounterRef.current >= BLINK_FRAMES) {
            if (now - lastBlinkTimeRef.current > COOLDOWN_MS) {
              lastBlinkTimeRef.current = now;
              setBlinkCount(prev => prev + 1);

              const frameB64 = getFrameB64();
              const maskB64  = getFaceMaskB64(lms, w, h);
              if (frameB64 && maskB64 && onBlink) {
                onBlink({ frameB64, maskB64 });
              }
            }
          }
          blinkCounterRef.current = 0;
        }
      });

      faceMeshRef.current = faceMesh;

      // Khởi tạo Camera
      camera = new window.Camera(videoRef.current, {
        onFrame: async () => {
          await faceMesh.send({ image: videoRef.current });
        },
        width: 640,
        height: 480,
      });

      await camera.start();
      setIsReady(true);
    };

    initMediaPipe().catch(console.error);

    return () => {
      camera?.stop();
      faceMeshRef.current?.close();
    };
  }, [enabled, onBlink, getFrameB64, getFaceMaskB64]);

  return {
    videoRef,
    canvasRef,
    maskCanvasRef,
    ear,
    faceFound,
    blinkCount,
    isReady,
  };
}