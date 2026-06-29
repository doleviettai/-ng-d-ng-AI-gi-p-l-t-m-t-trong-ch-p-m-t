// App.jsx
import { useState, useCallback, useRef } from "react";
import { useBlinkDetector } from "./hooks/useBlinkDetector";
import { applyStyle } from "./utils/api";
import "./styles/app.css";

const STYLES = [
  { key: "anime",      label: "Anime",      emoji: "✨" },
  { key: "vangogh",    label: "Van Gogh",   emoji: "🎨" },
  { key: "cyberpunk",  label: "Cyberpunk",  emoji: "⚡" },
  { key: "cartoon",    label: "Cartoon",    emoji: "🎭" },
  { key: "pencil",     label: "Pencil",     emoji: "✏️" },
  { key: "fantasy",    label: "Fantasy",    emoji: "🔮" },
  { key: "3d",         label: "3D Render",  emoji: "🧊" },
  { key: "watercolor", label: "Watercolor", emoji: "💧" },
  { key: "zombie",     label: "Zombie",     emoji: "🧟" },
  { key: "samurai",    label: "Samurai",    emoji: "⚔️" },
];

export default function App() {
  const [currentStyleIdx, setCurrentStyleIdx] = useState(0);
  const [styledImageUrl, setStyledImageUrl]   = useState(null);
  const [isProcessing, setIsProcessing]       = useState(false);
  const [errorMsg, setErrorMsg]               = useState(null);
  const [elapsedMs, setElapsedMs]             = useState(null);
  const [showStyled, setShowStyled]           = useState(false);
  const processingRef = useRef(false);

  const currentStyle = STYLES[currentStyleIdx];

  const handleBlink = useCallback(async ({ frameB64, maskB64 }) => {
    // Tránh gọi API đồng thời
    if (processingRef.current) return;
    processingRef.current = true;
    setIsProcessing(true);
    setErrorMsg(null);
    setShowStyled(false);

    // Tự động chuyển sang style tiếp theo khi chớp
    const nextIdx = (currentStyleIdx + 1) % STYLES.length;
    setCurrentStyleIdx(nextIdx);
    const nextStyle = STYLES[nextIdx];

    try {
      const result = await applyStyle({
        imageB64: frameB64,
        maskB64:  maskB64,
        style:    nextStyle.key,
        strength: 0.85,
      });
      setStyledImageUrl(`data:image/jpeg;base64,${result.result_b64}`);
      setElapsedMs(result.elapsed_ms);
      setShowStyled(true);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsProcessing(false);
      processingRef.current = false;
    }
  }, [currentStyleIdx]);

  const { videoRef, canvasRef, maskCanvasRef, ear, faceFound, blinkCount, isReady } =
    useBlinkDetector({ onBlink: handleBlink, enabled: true });

  const handleReset = () => {
    setShowStyled(false);
    setStyledImageUrl(null);
    setErrorMsg(null);
  };

  const handleManualTrigger = () => {
    // Giả lập blink để test không cần nhắm mắt
    if (canvasRef.current && videoRef.current) {
      const video = videoRef.current;
      const fc = canvasRef.current;
      fc.width  = video.videoWidth;
      fc.height = video.videoHeight;
      fc.getContext("2d").drawImage(video, 0, 0);
      const frameB64 = fc.toDataURL("image/jpeg", 0.88).split(",")[1];
      // Mask toàn ảnh khi test thủ công
      const mc = maskCanvasRef.current;
      mc.width  = video.videoWidth;
      mc.height = video.videoHeight;
      const mctx = mc.getContext("2d");
      mctx.fillStyle = "white";
      mctx.fillRect(0, 0, mc.width, mc.height);
      const maskB64 = mc.toDataURL("image/png").split(",")[1];
      handleBlink({ frameB64, maskB64 });
    }
  };

  const earPercent = Math.max(0, Math.min(100, (ear / 0.4) * 100));

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-title">
          <span className="header-icon">👁</span>
          <h1>Face Style AI</h1>
          <span className="header-sub">Blink to Transform</span>
        </div>
        <div className="header-stats">
          <span className="stat">
            <span className="stat-num">{blinkCount}</span>
            <span className="stat-label">blinks</span>
          </span>
          {elapsedMs && (
            <span className="stat">
              <span className="stat-num">{(elapsedMs / 1000).toFixed(1)}s</span>
              <span className="stat-label">last render</span>
            </span>
          )}
        </div>
      </header>

      <main className="main">
        {/* LEFT: Webcam + result */}
        <section className="viewer">
          <div className="video-wrap">
            {/* Webcam luôn chạy nhưng ẩn khi có ảnh styled */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`webcam ${showStyled ? "webcam--hidden" : ""}`}
            />
            {/* Ảnh styled */}
            {showStyled && styledImageUrl && (
              <img
                src={styledImageUrl}
                alt="Styled face"
                className="styled-result"
              />
            )}
            {/* Canvas ẩn để lấy frame */}
            <canvas ref={canvasRef}     style={{ display: "none" }} />
            <canvas ref={maskCanvasRef} style={{ display: "none" }} />

            {/* Overlay trạng thái */}
            <div className="video-overlay">
              {/* Face indicator */}
              <div className={`face-dot ${faceFound ? "face-dot--found" : "face-dot--lost"}`}>
                {faceFound ? "● Face" : "○ No face"}
              </div>

              {/* EAR meter */}
              {faceFound && (
                <div className="ear-meter">
                  <span className="ear-label">EAR</span>
                  <div className="ear-bar">
                    <div
                      className={`ear-fill ${ear < 0.22 ? "ear-fill--blink" : ""}`}
                      style={{ width: `${earPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Processing spinner */}
              {isProcessing && (
                <div className="processing-badge">
                  <span className="spinner" /> Rendering {currentStyle.label}...
                </div>
              )}
            </div>

            {/* Init overlay */}
            {!isReady && (
              <div className="init-overlay">
                <div className="init-spinner" />
                <p>Loading MediaPipe...</p>
              </div>
            )}
          </div>

          {/* Error */}
          {errorMsg && (
            <div className="error-box">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Controls */}
          <div className="controls">
            <button
              className="btn btn--ghost"
              onClick={handleReset}
              disabled={!showStyled}
            >
              ↩ Reset
            </button>
            <button
              className="btn btn--primary"
              onClick={handleManualTrigger}
              disabled={isProcessing || !isReady}
            >
              ⚡ Manual Trigger
            </button>
          </div>
        </section>

        {/* RIGHT: Style picker */}
        <aside className="style-panel">
          <div className="style-panel-title">
            <span>Current style</span>
            <strong>{currentStyle.emoji} {currentStyle.label}</strong>
          </div>
          <p className="style-hint">
            Blink to auto-advance ↓ or tap to select
          </p>
          <div className="style-grid">
            {STYLES.map((s, i) => (
              <button
                key={s.key}
                className={`style-card ${i === currentStyleIdx ? "style-card--active" : ""}`}
                onClick={() => setCurrentStyleIdx(i)}
              >
                <span className="style-emoji">{s.emoji}</span>
                <span className="style-name">{s.label}</span>
                {i === currentStyleIdx && <span className="style-active-dot" />}
              </button>
            ))}
          </div>

          <div className="how-to">
            <div className="how-to-title">How it works</div>
            <ol>
              <li>👁 MediaPipe tracks your face in browser</li>
              <li>😉 Blink → captures frame + face mask</li>
              <li>🚀 FastAPI → FAL.ai FLUX inpainting</li>
              <li>🎨 Styled face blends back onto your photo</li>
            </ol>
          </div>
        </aside>
      </main>
    </div>
  );
}