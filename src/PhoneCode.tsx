import { encode } from "uqr";

/** The empty edge that cameras need to find a code. */
const EDGE = 4;

/** A code to scan. Drawn as one shape, because the page allows no pictures from elsewhere. */
export function PhoneCode({ link, label }: { link: string; label: string }) {
  const { data, size } = encode(link, { border: EDGE });
  const shape = data
    .flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg
      className="phone-code"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={shape} fill="#000" />
    </svg>
  );
}
