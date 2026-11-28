import {
  PART_ANNOTATIONS,
  type ProjectedPartLabel,
  type SprayerPartId,
} from '../types/simulation';

interface PartLabelsOverlayProps {
  labels: ProjectedPartLabel[];
  visible: boolean;
  selectedPart: SprayerPartId | null;
  onSelectPart: (partId: SprayerPartId) => void;
}

// Carefully fanned directional offsets matching Hình 16.11 so all 6 Vietnamese labels
// never overlap each other or clutter the interior transparent view
const LABEL_OFFSETS: Record<
  SprayerPartId,
  { dx: number; dy: number; align: 'left' | 'right' | 'center' }
> = {
  pumpHandle: { dx: 64, dy: -22, align: 'left' },
  valve: { dx: -72, dy: -26, align: 'right' },
  nozzle: { dx: 54, dy: -28, align: 'left' },
  piston: { dx: -94, dy: -10, align: 'right' },
  cylinder: { dx: -92, dy: 24, align: 'right' },
  waterTube: { dx: 76, dy: 16, align: 'left' },
};

export function PartLabelsOverlay({
  labels,
  visible,
  selectedPart,
  onSelectPart,
}: PartLabelsOverlayProps) {
  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
      aria-label="Nhãn chú thích 6 bộ phận bình xịt nước theo Hình 16.11"
    >
      {labels.map((item) => {
        if (!item.visible) return null;
        const info = PART_ANNOTATIONS[item.id];
        const offset = LABEL_OFFSETS[item.id];
        const isSelected = selectedPart === item.id;

        const labelX = item.x + offset.dx;
        const labelY = item.y + offset.dy;

        return (
          <div key={item.id} className="absolute inset-0 pointer-events-none">
            <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
              <line
                x1={item.x}
                y1={item.y}
                x2={labelX}
                y2={labelY}
                stroke={isSelected ? '#0284c7' : '#334155'}
                strokeWidth={isSelected ? 1.8 : 1.2}
                strokeDasharray={isSelected ? undefined : '3 2'}
                opacity={0.78}
              />
              <circle
                cx={item.x}
                cy={item.y}
                r={isSelected ? 4.5 : 3.5}
                fill={isSelected ? '#0284c7' : '#ffffff'}
                stroke="#0f172a"
                strokeWidth={1.5}
              />
            </svg>

            <button
              type="button"
              onClick={() => onSelectPart(item.id)}
              style={{
                transform: `translate3d(${labelX}px, ${labelY}px, 0) translate(${
                  offset.align === 'right'
                    ? '-100%'
                    : offset.align === 'center'
                      ? '-50%'
                      : '0%'
                }, -50%)`,
              }}
              className={`pointer-events-auto absolute left-0 top-0 px-2.5 py-1 text-xs font-semibold tracking-tight rounded-md border shadow-xs transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isSelected
                  ? 'bg-sky-600 text-white border-sky-700'
                  : 'bg-white/95 text-slate-900 border-slate-300 hover:border-sky-500 hover:text-sky-700'
              }`}
            >
              {info.label}
            </button>
          </div>
        );
      })}
    </div>
  );
}
