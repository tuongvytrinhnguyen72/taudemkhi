import { useCallback, useEffect, useRef, useState } from 'react';
import { PartLabelsOverlay } from './components/PartLabelsOverlay';
import { SprayerHUD } from './components/SprayerHUD';
import { INITIAL_WATER_FRACTION, P0_KPA } from './physics/sprayerPhysics';
import { SprayerScene } from './three/SprayerScene';
import {
  DEFAULT_CONTROLS,
  type ProjectedPartLabel,
  type SprayerControls,
  type SprayerMetrics,
  type SprayerPartId,
} from './types/simulation';

const INITIAL_METRICS: SprayerMetrics = {
  p0Kpa: P0_KPA,
  pGasKpa: P0_KPA,
  deltaPKpa: 0,
  waterPercent: Math.round(INITIAL_WATER_FRACTION * 100),
  waterVolumeMl: Math.round(INITIAL_WATER_FRACTION * 1000),
  airVolumeMl: Math.round((1 - INITIAL_WATER_FRACTION) * 1000),
  pumpPosition: 0,
  valveOpen: false,
  nozzleState: 'closed',
  nozzleStateLabel: 'Đang đóng kín',
  sprayIntensity: 0,
  sprayRangeCm: 0,
  pumpCount: 0,
  isLowPressureWarning: false,
  statusExplanation:
    'Bình ở trạng thái cân bằng (p_khí = p₀ = 101,3 kPa). Kéo/ấn Tay bơm vàng trên bình hoặc bấm "Bơm khí" để nén không khí vào bình.',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SprayerScene | null>(null);

  const [controls, setControls] = useState<SprayerControls>(DEFAULT_CONTROLS);
  const [metrics, setMetrics] = useState<SprayerMetrics>(INITIAL_METRICS);
  const [labels, setLabels] = useState<ProjectedPartLabel[]>([]);
  const [selectedPart, setSelectedPart] = useState<SprayerPartId | null>(null);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [webglError, setWebglError] = useState(false);

  // Mount Three.js scene once in isolated container
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    try {
      const engine = new SprayerScene(container, DEFAULT_CONTROLS, {
        onMetrics: (next) => setMetrics(next),
        onLabelsUpdate: (nextLabels) => setLabels(nextLabels),
        onPartSelect: (partId) => setSelectedPart(partId),
        onContextLost: (lost) => setWebglError(lost),
      });
      sceneRef.current = engine;

      return () => {
        engine.dispose();
        sceneRef.current = null;
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
  }, []);

  // Sync React controls to Three.js engine without tearing down canvas
  useEffect(() => {
    sceneRef.current?.updateControls(controls);
  }, [controls]);

  useEffect(() => {
    sceneRef.current?.highlightPart(selectedPart);
  }, [selectedPart]);

  const handlePumpOnce = useCallback(() => {
    setControls((prev) => (prev.autoPump ? { ...prev, autoPump: false } : prev));
    sceneRef.current?.pumpOnce();
  }, []);

  const handleToggleAutoPump = useCallback(() => {
    setControls((prev) => ({ ...prev, autoPump: !prev.autoPump }));
  }, []);

  const handleValveHoldChange = useCallback((held: boolean) => {
    sceneRef.current?.setValveHeldUI(held);
  }, []);

  const handleToggleValveLock = useCallback(() => {
    setControls((prev) => ({ ...prev, valveLockedOpen: !prev.valveLockedOpen }));
  }, []);

  const handleToggleLabels = useCallback(() => {
    setControls((prev) => ({
      ...prev,
      showLabelsAndArrows: !prev.showLabelsAndArrows,
    }));
  }, []);

  const handleToggleAudio = useCallback(() => {
    setControls((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }));
  }, []);

  const handleResetExperiment = useCallback(() => {
    setControls((prev) => ({
      ...prev,
      autoPump: false,
      valveLockedOpen: false,
    }));
    sceneRef.current?.setValveHeldUI(false);
    sceneRef.current?.resetExperiment();
  }, []);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.resetCamera();
  }, []);

  // Keyboard shortcuts: Space (hold to open valve), P (1 pump stroke), R (reset), H (collapse panel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        sceneRef.current?.setValveHeldUI(true);
      } else if (e.key === 'p' || e.key === 'P') {
        handlePumpOnce();
      } else if (e.key === 'r' || e.key === 'R') {
        handleResetExperiment();
      } else if (e.key === 'h' || e.key === 'H') {
        setControlsCollapsed((v) => !v);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        sceneRef.current?.setValveHeldUI(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handlePumpOnce, handleResetExperiment]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-slate-100">
      {/* Isolated WebGL Canvas Mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="Không gian thí nghiệm 3D bình xịt nước đơn giản"
      />

      {/* Graceful WebGL Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm">
            <h2
              className="text-lg font-bold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Không thể khởi tạo đồ họa 3D WebGL
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Trình duyệt hoặc thiết bị hiện tại chưa sẵn sàng WebGL. Hãy tải lại trang hoặc
              bật tăng tốc phần cứng để tương tác với mô phỏng bình xịt nước 3D.
            </p>
          </div>
        </div>
      )}

      {/* Projected 3D Labels (6 exact textbook labels from Hình 16.11) */}
      <PartLabelsOverlay
        labels={labels}
        visible={controls.showLabelsAndArrows && !webglError}
        selectedPart={selectedPart}
        onSelectPart={(id) => setSelectedPart((prev) => (prev === id ? null : id))}
      />

      {/* Real-time Telemetry & Control Panel */}
      <SprayerHUD
        controls={controls}
        metrics={metrics}
        selectedPart={selectedPart}
        controlsCollapsed={controlsCollapsed}
        onToggleCollapse={() => setControlsCollapsed((v) => !v)}
        onPumpOnce={handlePumpOnce}
        onToggleAutoPump={handleToggleAutoPump}
        onValveHoldChange={handleValveHoldChange}
        onToggleValveLock={handleToggleValveLock}
        onToggleLabels={handleToggleLabels}
        onToggleAudio={handleToggleAudio}
        onResetExperiment={handleResetExperiment}
        onResetCamera={handleResetCamera}
        onClosePartInfo={() => setSelectedPart(null)}
      />
    </main>
  );
}
