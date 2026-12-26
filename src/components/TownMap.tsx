import { DistrictDef } from '../game/types';

interface TownMapProps {
  x: number;
  z: number;
  headingDeg: number;
  districts: DistrictDef[];
  visitedIds: string[];
  onClose: () => void;
}

const WORLD_SPAN = 196;
const SIZE = 180;

function toMap(val: number): number {
  return ((val + WORLD_SPAN / 2) / WORLD_SPAN) * SIZE;
}

export function TownMap({ x, z, headingDeg, districts, visitedIds, onClose }: TownMapProps) {
  const px = Math.max(8, Math.min(SIZE - 8, toMap(x)));
  const pz = Math.max(8, Math.min(SIZE - 8, toMap(z)));
  // In SVG, +X right, +Y down (+Z). Heading 0 faces -Z (up), positive heading rotates CCW.
  const svgRot = -headingDeg;

  return (
    <div
      className="pointer-events-auto fixed bottom-32 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-slate-900/12 bg-white/95 p-3 shadow-lg sm:bottom-28"
      role="region"
      aria-label="Mapa del vecindario"
    >
      <div className="mb-2 flex items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-800">Mapa del pueblo</span>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        >
          Cerrar
        </button>
      </div>

      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="block rounded-lg border border-slate-200 bg-[#dce7cf]"
      >
        {/* Park lake */}
        <ellipse cx={toMap(-37)} cy={toMap(-37)} rx={14} ry={11} fill="#69abc2" />

        {/* Roads */}
        <rect x={0} y={toMap(-5)} width={SIZE} height={toMap(5) - toMap(-5)} fill="#66707a" />
        <rect x={toMap(-5)} y={0} width={toMap(5) - toMap(-5)} height={SIZE} fill="#66707a" />
        <rect x={0} y={toMap(-73)} width={SIZE} height={toMap(-63) - toMap(-73)} fill="#77818a" />
        <rect x={0} y={toMap(63)} width={SIZE} height={toMap(73) - toMap(63)} fill="#77818a" />
        <rect x={toMap(-73)} y={0} width={toMap(-63) - toMap(-73)} height={SIZE} fill="#77818a" />
        <rect x={toMap(63)} y={0} width={toMap(73) - toMap(63)} height={SIZE} fill="#77818a" />

        {/* Central Plaza Mayor */}
        <circle cx={toMap(0)} cy={toMap(0)} r={19} fill="#cdc8bd" stroke="#9e998f" strokeWidth="1" />
        <circle cx={toMap(0)} cy={toMap(0)} r={4} fill="#5ca4bd" />

        {/* District Markers */}
        {districts.map((d) => {
          const visited = visitedIds.includes(d.id);
          return (
            <g key={d.id}>
              <circle
                cx={toMap(d.x)}
                cy={toMap(d.z)}
                r={visited ? 4.5 : 5.5}
                fill={visited ? d.color : '#ffffff'}
                stroke={d.color}
                strokeWidth="2"
              />
            </g>
          );
        })}

        {/* Cyclist Arrow */}
        <g transform={`translate(${px}, ${pz}) rotate(${svgRot})`}>
          <polygon points="0,-8 5,6 0,3 -5,6" fill="#0d7a73" stroke="#ffffff" strokeWidth="1.5" />
        </g>
      </svg>

      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
        {districts.map((d) => {
          const visited = visitedIds.includes(d.id);
          return (
            <div key={d.id} className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: visited ? d.color : '#cbd5e1' }}
              />
              <span className={visited ? 'font-medium text-slate-800' : 'text-slate-500'}>
                {d.name.replace('Barrio ', '').replace('Calle del ', '').replace('Zona ', '')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
