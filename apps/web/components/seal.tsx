export type SealState = "whole" | "broken" | "empty";

const SIZE = 200;
const CENTRE = SIZE / 2;

/** One wavy ring, like the fine lines printed on certificates and banknotes. */
function ring(radius: number, wave: number, petals: number, turn: number): string {
  const steps = 240;
  const points = Array.from({ length: steps }, (_, i) => {
    const angle = (i / steps) * 2 * Math.PI;
    const r = radius + wave * Math.cos(petals * angle + turn);
    const x = CENTRE + r * Math.cos(angle);
    const y = CENTRE + r * Math.sin(angle);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return `M${points.join("L")}Z`;
}

const edge = ring(90, 3.5, 24, 0);
const rosette = Array.from({ length: 6 }, (_, i) => ring(62, 15, 12, (i * Math.PI) / 3));
const crack = "M104 0 L92 38 L110 70 L90 104 L108 138 L94 168 L102 200";
const halves = {
  left: `${crack} L0 200 L0 0 Z`,
  right: `${crack} L200 200 L200 0 Z`,
};

function Face() {
  return (
    <>
      <path d={edge} className="fill-wax" />
      <g className="fill-none stroke-sheet" strokeWidth="0.9">
        {rosette.map((d) => (
          <path key={d} d={d} opacity="0.75" />
        ))}
        <circle cx={CENTRE} cy={CENTRE} r="81" strokeWidth="1.5" />
      </g>
      <circle cx={CENTRE} cy={CENTRE} r="42" className="fill-wax-dark" />
      <text
        x={CENTRE}
        y={CENTRE + 18}
        textAnchor="middle"
        className="fill-sheet font-bold"
        fontSize="50"
        lang="ta"
      >
        மு
      </text>
    </>
  );
}

/** The Muthirai seal. It is decoration: the words next to it say the result. */
export function Seal({ state, className = "" }: { state: SealState; className?: string }) {
  if (state === "empty") {
    return (
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" className={className}>
        <path
          d={edge}
          className="fill-none stroke-muted"
          strokeWidth="2.5"
          strokeDasharray="7 6"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
      className={`overflow-visible ${state === "broken" ? "seal-broken" : ""} ${className}`}
    >
      <defs>
        <clipPath id="seal-left">
          <path d={halves.left} />
        </clipPath>
        <clipPath id="seal-right">
          <path d={halves.right} />
        </clipPath>
      </defs>
      {(["left", "right"] as const).map((side) => (
        <g key={side} className={`seal-half seal-${side}`} style={{ transformOrigin: "center" }}>
          <g clipPath={`url(#seal-${side})`}>
            <Face />
          </g>
        </g>
      ))}
      {/* Covers the fine line where the two halves meet. */}
      {state === "whole" && <Face />}
    </svg>
  );
}
