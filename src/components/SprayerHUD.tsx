import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ChevronDown,
  ChevronUp,
  Compass,
  Droplets,
  Play,
  RotateCcw,
  Square,
  Tag,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MAX_PRESSURE_KPA, P0_KPA } from '../physics/sprayerPhysics';
import {
  PART_ANNOTATIONS,
  type SprayerControls,
  type SprayerMetrics,
  type SprayerPartId,
} from '../types/simulation';

interface SprayerHUDProps {
  controls: SprayerControls;
  metrics: SprayerMetrics;
  selectedPart: SprayerPartId | null;
  controlsCollapsed: boolean;
  onToggleCollapse: () => void;
  onPumpOnce: () => void;
  onToggleAutoPump: () => void;
  onValveHoldChange: (held: boolean) => void;
  onToggleValveLock: () => void;
  onToggleLabels: () => void;
  onToggleAudio: () => void;
  onResetExperiment: () => void;
  onResetCamera: () => void;
  onClosePartInfo: () => void;
}

function fmt(n: number, decimals = 1): string {
  return n.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function SprayerHUD({
  controls,
  metrics,
  selectedPart,
  controlsCollapsed,
  onToggleCollapse,
  onPumpOnce,
  onToggleAutoPump,
  onValveHoldChange,
  onToggleValveLock,
  onToggleLabels,
  onToggleAudio,
  onResetExperiment,
  onResetCamera,
  onClosePartInfo,
}: SprayerHUDProps) {
  const [mobileStatsOpen, setMobileStatsOpen] = useState(false);

  const selectedAnnotation = selectedPart ? PART_ANNOTATIONS[selectedPart] : null;
  const pressureGaugePct = Math.min(
    100,
    Math.max(0, ((metrics.pGasKpa - 80) / (MAX_PRESSURE_KPA - 80)) * 100)
  );
  const p0MarkerPct = ((P0_KPA - 80) / (MAX_PRESSURE_KPA - 80)) * 100;

  return (
    <>
      {/* ================================================================
          TOP-LEFT: Real-Time Telemetry & Auto-Updating Explanation Card
          (Solid/opaque surface — zero backdrop-blur over WebGL)
          ================================================================ */}
      <header className="pointer-events-none fixed top-3 left-3 right-3 sm:right-auto z-20 max-w-[400px]">
        <div className="pointer-events-auto bg-white/95 border border-slate-200 rounded-xl px-3.5 py-3 shadow-sm">
          {/* Title Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1
                className="text-base sm:text-lg font-bold tracking-tight text-slate-900 leading-tight truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Bình xịt nước đơn giản 3D
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 truncate">
                KHTN 8 <span aria-hidden="true">·</span> Bài 16: Áp suất khí quyển{' '}
                <span aria-hidden="true">·</span> Hình 16.11
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMobileStatsOpen((v) => !v)}
              className="sm:hidden shrink-0 inline-flex items-center gap-1 px-2.5 h-9 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
              aria-expanded={mobileStatsOpen}
            >
              <span>Thông số</span>
              {mobileStatsOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Compact Key Readouts (Always visible on desktop, expandable on small mobile) */}
          <div
            className={`${
              mobileStatsOpen ? 'block' : 'hidden sm:block'
            } mt-2.5 pt-2.5 border-t border-slate-100 space-y-2.5`}
          >
            {/* Pressure Comparison Row */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] text-slate-500">Áp suất khí quyển (p₀)</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-800">
                  {fmt(metrics.p0Kpa, 1)} kPa
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Áp suất trong bình (p_khí)</div>
                <div
                  className={`font-mono tabular-nums text-sm font-bold ${
                    metrics.deltaPKpa > 1.2 ? 'text-sky-700' : 'text-slate-900'
                  }`}
                >
                  {fmt(metrics.pGasKpa, 1)} kPa
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-500">
                  Δp = +{fmt(metrics.deltaPKpa, 1)} kPa
                </div>
              </div>
            </div>

            {/* Visual Pressure Gauge Bar with p0 Equilibrium Notch */}
            <div>
              <div className="relative h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70">
                <div
                  className={`h-full transition-[width] duration-100 ${
                    metrics.deltaPKpa > 95
                      ? 'bg-orange-500'
                      : metrics.deltaPKpa > 20
                        ? 'bg-sky-600'
                        : 'bg-slate-400'
                  }`}
                  style={{ width: `${pressureGaugePct}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                  style={{ left: `${p0MarkerPct}%` }}
                  title="Mốc áp suất khí quyển p₀ = 101,3 kPa"
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 font-mono tabular-nums">
                <span>p₀ = 101,3 kPa</span>
                <span>
                  {metrics.deltaPKpa > 1.2 ? 'p_khí > p₀' : 'p_khí = p₀'}
                </span>
                <span>285 kPa</span>
              </div>
            </div>

            {/* Water Level & Nozzle Status Row */}
            <div className="grid grid-cols-2 gap-3 pt-1.5 border-t border-slate-100">
              <div>
                <div className="text-[11px] text-slate-500">Lượng nước còn lại</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                  {metrics.waterPercent}%{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({metrics.waterVolumeMl} ml)
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Trạng thái vòi phun</div>
                <div
                  className={`text-xs font-semibold leading-snug mt-0.5 ${
                    metrics.nozzleState === 'spraying'
                      ? 'text-sky-700'
                      : metrics.isLowPressureWarning
                        ? 'text-amber-700'
                        : 'text-slate-700'
                  }`}
                >
                  {metrics.nozzleStateLabel}
                </div>
                {metrics.sprayRangeCm > 0 && (
                  <div className="font-mono tabular-nums text-[11px] text-sky-700">
                    Tầm xa ≈ {metrics.sprayRangeCm} cm
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Contextual Scientific Explanation (Always visible, crisp alert if p_gas <= p0) */}
          <div
            className={`mt-2.5 pt-2.5 border-t ${
              metrics.isLowPressureWarning
                ? 'border-amber-200 bg-amber-50/90 -mx-3.5 -mb-3 px-3.5 pb-3 rounded-b-xl'
                : 'border-slate-100'
            }`}
          >
            <div className="flex items-start gap-2">
              {metrics.isLowPressureWarning && (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <p
                className={`text-xs leading-relaxed ${
                  metrics.isLowPressureWarning
                    ? 'text-amber-900 font-medium'
                    : 'text-slate-700'
                }`}
              >
                {metrics.statusExplanation}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* ================================================================
          TOP-RIGHT (Conditional): Clicked Part Explanation Card
          ================================================================ */}
      {selectedAnnotation && (
        <aside className="fixed top-3 right-3 z-20 w-[280px] sm:w-[310px] bg-white/95 border border-slate-200 rounded-xl p-3.5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-sky-700">
                Cấu tạo Hình 16.11
              </div>
              <h2
                className="text-base font-bold text-slate-900 leading-snug"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {selectedAnnotation.label}
              </h2>
              <div className="text-xs text-slate-500">{selectedAnnotation.subtitle}</div>
            </div>
            <button
              type="button"
              onClick={onClosePartInfo}
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              aria-label="Đóng thông tin bộ phận"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-700 leading-relaxed">
            {selectedAnnotation.description}
          </p>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-800">
            <span className="font-semibold text-sky-800">Nguyên lí: </span>
            {selectedAnnotation.physicsRole}
          </div>
        </aside>
      )}

      {/* ================================================================
          BOTTOM-RIGHT: Compact Collapsible Control Panel
          (Zero viewport occlusion in the center & unobstructed spray arc)
          ================================================================ */}
      <section
        aria-label="Bảng điều khiển thí nghiệm bình xịt nước"
        className="pointer-events-none fixed bottom-3 right-3 left-3 sm:left-auto z-20 sm:w-[316px] flex flex-col items-end"
      >
        {/* Collapse / Expand Handle */}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3 h-8 text-xs font-semibold text-slate-700 bg-white/95 border border-slate-200 rounded-lg shadow-xs hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap"
          aria-expanded={!controlsCollapsed}
          title="Phím tắt: H"
        >
          {controlsCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Mở bảng điều khiển</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Thu gọn</span>
            </>
          )}
        </button>

        {/* Control Deck */}
        <div
          className={`pointer-events-auto w-full bg-white/96 border border-slate-200 rounded-2xl shadow-md transition-all duration-200 origin-bottom-right ${
            controlsCollapsed
              ? 'opacity-0 translate-y-4 pointer-events-none h-0 overflow-hidden border-0'
              : 'opacity-100 translate-y-0 p-3.5 space-y-2.5'
          }`}
        >
          {/* Group 1: Stage 1 — Pumping Compressed Air */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">1. Bơm nén khí</span>
              <span className="font-mono tabular-nums">
                Đã bơm: {metrics.pumpCount} nhịp
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onPumpOnce}
                className="inline-flex items-center justify-center gap-1.5 h-11 px-3 text-xs font-semibold text-slate-900 bg-amber-400 hover:bg-amber-300 active:bg-amber-500 rounded-xl border border-amber-500/40 transition-colors whitespace-nowrap"
              >
                <ArrowDownUp className="w-3.5 h-3.5 shrink-0" />
                <span>Bơm khí (1 nhịp)</span>
              </button>

              <button
                type="button"
                onClick={onToggleAutoPump}
                aria-pressed={controls.autoPump}
                className={`inline-flex items-center justify-center gap-1.5 h-11 px-3 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                  controls.autoPump
                    ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                    : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {controls.autoPump ? (
                  <Square className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Play className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{controls.autoPump ? 'Dừng bơm' : 'Bơm liên tục'}</span>
              </button>
            </div>
          </div>

          {/* Group 2: Stage 2 — Opening Spray Valve */}
          <div className="pt-2 border-t border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">2. Mở Van phun nước</span>
              <span>Phím Space</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  onValveHoldChange(true);
                }}
                onPointerUp={() => onValveHoldChange(false)}
                onPointerCancel={() => onValveHoldChange(false)}
                onLostPointerCapture={() => onValveHoldChange(false)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 h-11 px-3 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap touch-none ${
                  metrics.valveOpen
                    ? 'bg-sky-600 text-white border-sky-700'
                    : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                }`}
              >
                <Droplets className="w-4 h-4 shrink-0" />
                <span>
                  {metrics.valveOpen ? 'Van đang mở phun' : 'Nhấn giữ mở Van'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleValveLock}
                aria-pressed={controls.valveLockedOpen}
                className={`shrink-0 h-11 px-3 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                  controls.valveLockedOpen
                    ? 'bg-sky-100 text-sky-800 border-sky-300'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
                title="Giữ Van mở tự động để vừa bơm vừa phun"
              >
                {controls.valveLockedOpen ? 'Đóng Van' : 'Khóa mở'}
              </button>
            </div>
          </div>

          {/* Group 3: Labels, Reset, Audio & Camera Utilities */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <button
              type="button"
              onClick={onToggleLabels}
              aria-pressed={controls.showLabelsAndArrows}
              className={`w-full inline-flex items-center justify-between h-10 px-3 text-xs font-semibold rounded-xl border transition-colors ${
                controls.showLabelsAndArrows
                  ? 'bg-sky-50 text-sky-900 border-sky-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>Nhãn bộ phận & mũi tên áp suất</span>
              </span>
              <span className="font-mono text-[11px] shrink-0">
                {controls.showLabelsAndArrows ? 'BẬT' : 'TẮT'}
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onResetExperiment}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Châm đầy nước & Xả áp</span>
              </button>

              <button
                type="button"
                onClick={onToggleAudio}
                className={`w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-xl border transition-colors ${
                  controls.audioEnabled
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
                title={controls.audioEnabled ? 'Tắt âm thanh' : 'Bật âm thanh mô phỏng'}
                aria-label="Bật tắt âm thanh"
              >
                {controls.audioEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={onResetCamera}
                className="w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                title="Đưa góc nhìn 3D về mặc định"
                aria-label="Đặt lại góc nhìn camera"
              >
                <Compass className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] text-slate-500 leading-snug pt-0.5">
              Mẹo: Kéo trực tiếp <strong>Tay bơm vàng</strong> lên xuống hoặc nhấn giữ{' '}
              <strong>Cò xanh</strong> trên bình 3D.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
