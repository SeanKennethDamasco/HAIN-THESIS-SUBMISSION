import React from "react";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

/**
 * HAIN's verified badge for Pro accounts — a scalloped seal with a white
 * check (the style people know from Facebook / TikTok / Instagram), in the
 * HAIN orange. Drawn as vectors so it's crisp at every size.
 */

const BUMPS = 10;
const VIEWBOX = 24;

// Scalloped outline: a circle whose radius waves BUMPS times around it,
// sampled finely enough to be smooth at any size. Built once.
const SEAL_PATH = (() => {
  const c = VIEWBOX / 2;
  const base = 10.95;
  const wave = 0.72;
  const steps = 360;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = base + wave * Math.cos(BUMPS * t);
    const x = c + r * Math.sin(t);
    const y = c - r * Math.cos(t);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`;
  }
  return `${d}Z`;
})();

const CHECK_PATH = "M7.7 12.2 L10.6 15.0 L16.4 9.2";

export default function VerifiedBadge({
  size = 16,
  colors = ["#F0884A", "#CD6C37"],
}: {
  size?: number;
  /** Gradient, top to bottom. Defaults to the HAIN orange. */
  colors?: [string, string];
}) {
  // A unique gradient id per badge size/color avoids clashes between badges.
  const gradientId = `hainVerified-${colors[0].slice(1)}-${colors[1].slice(1)}`;
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      accessibilityRole="image"
      accessibilityLabel="Verified Pro account"
    >
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors[0]} />
          <Stop offset="1" stopColor={colors[1]} />
        </LinearGradient>
      </Defs>
      <Path d={SEAL_PATH} fill={`url(#${gradientId})`} />
      <Path
        d={CHECK_PATH}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
