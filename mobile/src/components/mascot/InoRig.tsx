import React, { memo } from "react";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";

/**
 * Ino, the HAIN chef robot, as separate vector parts so it can move.
 *
 * Traced from assets/images/inoRobot.png (same shapes, proportions and
 * colours sampled from it) — not a redesign. Every part is drawn on the
 * PNG's own 277×306 canvas, so stacked layers line up exactly; InoMascot
 * wraps each layer in an Animated.View to move it.
 *
 * Back → front: whisk arm · body · bowl arm · head · face (eyes, mouth) · hat
 */

export const INO_W = 277;
export const INO_H = 306;

/** Rotation / scale pivots for each part, in canvas units. */
export const PIVOT = {
  neck: { x: 117, y: 197 }, // head turns around here
  shoulderL: { x: 57, y: 212 }, // whisk arm waves around here
  hatBase: { x: 130, y: 92 }, // hat wobbles on the head
  eyeLine: { x: 124, y: 140 }, // eyes blink toward this line
  feet: { x: 116, y: 288 }, // breathing / squash from the bottom
};

export type EyeShape = "open" | "happy" | "closed" | "wide" | "hearts";
export type MouthShape = "smile" | "grin" | "open" | "o" | "flat";

const PALE = "#c1cdc0"; // eyes + mouth on the screen
const SCREEN = "#282c27";
const ORANGE = "#CD6C37";

function Canvas({ size, children }: { size: number; children: React.ReactNode }) {
  const w = (size * INO_W) / INO_H;
  return (
    <Svg width={w} height={size} viewBox={`0 0 ${INO_W} ${INO_H}`}>
      {children}
    </Svg>
  );
}

/** Whisk + left arm + hand (behind the body). */
function InoWhiskArmArt({ size }: { size: number }) {
  return (
    <Canvas size={size}>
      <Defs>
        <RadialGradient id="handL" cx="40%" cy="35%" r="70%">
          <Stop offset="0" stopColor="#8fba8b" />
          <Stop offset="1" stopColor="#5d7d5a" />
        </RadialGradient>
        <LinearGradient id="armL" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#86b282" />
          <Stop offset="1" stopColor="#6c9469" />
        </LinearGradient>
      </Defs>
      {/* Whisk wires (balloon) */}
      <G stroke="#707070" strokeWidth={1.8} fill="none" opacity={0.9}>
        <Ellipse cx={18} cy={137} rx={16} ry={30} />
        <Ellipse cx={18} cy={137} rx={10} ry={30} />
        <Ellipse cx={18} cy={137} rx={4} ry={30} />
      </G>
      {/* Handle + hanging ring */}
      <Rect x={15} y={164} width={10} height={52} rx={3} fill="#7a7a7a" />
      <Circle cx={20} cy={219} r={3.2} stroke="#7a7a7a" strokeWidth={1.6} fill="none" />
      {/* Arm reaching from the body to the hand */}
      <Path d="M60 203 C47 196 37 189 27 184 L23 203 C33 209 45 216 60 224 Z" fill="url(#armL)" />
      {/* Hand wrapped round the handle */}
      <Circle cx={20} cy={195} r={14} fill="url(#handL)" />
    </Canvas>
  );
}

/** Neck + body + chest disc. */
function InoBodyArt({ size }: { size: number }) {
  return (
    <Canvas size={size}>
      <Defs>
        <LinearGradient id="body" x1="0" y1="0" x2="0.25" y2="1">
          <Stop offset="0" stopColor="#9ad095" />
          <Stop offset="0.45" stopColor="#759d72" />
          <Stop offset="1" stopColor="#455544" />
        </LinearGradient>
        <RadialGradient id="discIn" cx="50%" cy="40%" r="60%">
          <Stop offset="0" stopColor="#84ab80" />
          <Stop offset="1" stopColor="#467a42" />
        </RadialGradient>
      </Defs>
      <Rect x={100} y={190} width={34} height={12} rx={3} fill="#375134" />
      <Path
        d="M54 232 C54 206 66 198 92 198 L146 198 C170 198 180 208 180 232 L180 240 C180 272 152 289 117 289 C82 289 54 272 54 240 Z"
        fill="url(#body)"
      />
      <Circle cx={114} cy={238} r={27} fill="#3a6034" />
      <Circle cx={114} cy={238} r={20.5} fill="url(#discIn)" />
    </Canvas>
  );
}

/** Mixing bowl + right hand holding its rim (in front of the body). */
function InoBowlArmArt({ size }: { size: number }) {
  return (
    <Canvas size={size}>
      <Defs>
        <LinearGradient id="bowlOut" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#5c5c5c" />
          <Stop offset="0.6" stopColor="#727272" />
          <Stop offset="1" stopColor="#8b8c8b" />
        </LinearGradient>
        <LinearGradient id="bowlIn" x1="0" y1="0.5" x2="1" y2="0">
          <Stop offset="0" stopColor="#cfcbcf" />
          <Stop offset="0.6" stopColor="#b3afb3" />
          <Stop offset="1" stopColor="#8e8a8e" />
        </LinearGradient>
        <RadialGradient id="handR" cx="40%" cy="35%" r="70%">
          <Stop offset="0" stopColor="#8db889" />
          <Stop offset="1" stopColor="#5e7d5b" />
        </RadialGradient>
      </Defs>
      {/* Outside of the bowl, under the rim */}
      <Path d="M149 244 C151 274 186 291 216 287 C247 283 266 254 261 212 Z" fill="url(#bowlOut)" />
      {/* Rim + the inside you can see */}
      <Ellipse
        cx={205}
        cy={228}
        rx={58}
        ry={16}
        transform="rotate(-16 205 228)"
        fill="url(#bowlIn)"
        stroke="#656365"
        strokeWidth={2.2}
      />
      <Circle cx={256} cy={223} r={11.5} fill="url(#handR)" />
    </Canvas>
  );
}

/** Green screen-head (face drawn by InoEyes / InoMouth). Tilted 5° like the original. */
function InoHeadArt({ size }: { size: number }) {
  return (
    <Canvas size={size}>
      <Defs>
        <LinearGradient id="head" x1="56" y1="200" x2="195" y2="84" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#9cc597" />
          <Stop offset="0.5" stopColor="#80a67c" />
          <Stop offset="1" stopColor="#425a3f" />
        </LinearGradient>
      </Defs>
      <G transform="rotate(5 125 143)">
        <Rect x={56} y={84} width={139} height={117} rx={17} fill="url(#head)" />
        <Rect x={74} y={102} width={102} height={86} rx={13} fill={SCREEN} />
      </G>
    </Canvas>
  );
}

/** Eyes only (their own layer so they can blink and glance). */
function InoEyesArt({ size, shape }: { size: number; shape: EyeShape }) {
  const L = { x: 100, y: 139 };
  const R = { x: 147, y: 142 };
  const arc = (c: { x: number; y: number }, up: boolean) =>
    up
      ? `M${c.x - 11} ${c.y + 4} Q${c.x} ${c.y - 12} ${c.x + 11} ${c.y + 4}`
      : `M${c.x - 11} ${c.y} Q${c.x} ${c.y + 7} ${c.x + 11} ${c.y}`;
  const heart = (c: { x: number; y: number }) =>
    `M${c.x} ${c.y + 11} C${c.x - 17} ${c.y} ${c.x - 11} ${c.y - 13} ${c.x} ${c.y - 5} C${c.x + 11} ${c.y - 13} ${c.x + 17} ${c.y} ${c.x} ${c.y + 11} Z`;
  return (
    <Canvas size={size}>
      {shape === "open" && (
        <>
          <Circle cx={L.x} cy={L.y} r={13.5} fill={PALE} />
          <Circle cx={R.x} cy={R.y} r={13.5} fill={PALE} />
        </>
      )}
      {shape === "wide" && (
        <>
          <Circle cx={L.x} cy={L.y} r={16} fill={PALE} />
          <Circle cx={R.x} cy={R.y} r={16} fill={PALE} />
          <Circle cx={L.x + 5} cy={L.y - 5} r={4} fill="#ffffff" opacity={0.85} />
          <Circle cx={R.x + 5} cy={R.y - 5} r={4} fill="#ffffff" opacity={0.85} />
        </>
      )}
      {(shape === "happy" || shape === "closed") && (
        <G stroke={PALE} strokeWidth={5} strokeLinecap="round" fill="none">
          <Path d={arc(L, shape === "happy")} />
          <Path d={arc(R, shape === "happy")} />
        </G>
      )}
      {shape === "hearts" && (
        <>
          <Path d={heart(L)} fill={ORANGE} />
          <Path d={heart(R)} fill={ORANGE} />
        </>
      )}
    </Canvas>
  );
}

/** Mouth only. */
function InoMouthArt({ size, shape }: { size: number; shape: MouthShape }) {
  return (
    <Canvas size={size}>
      {shape === "smile" && (
        <Path d="M108 157 Q122 170 136 159" stroke={PALE} strokeWidth={4.5} strokeLinecap="round" fill="none" />
      )}
      {shape === "grin" && (
        <Path d="M104 155 Q122 175 140 157" stroke={PALE} strokeWidth={5} strokeLinecap="round" fill="none" />
      )}
      {shape === "open" && <Path d="M105 155 Q122 179 139 157 Q122 162 105 155 Z" fill={PALE} />}
      {shape === "o" && <Circle cx={122} cy={163} r={5.5} stroke={PALE} strokeWidth={3.5} fill="none" />}
      {shape === "flat" && (
        <Path d="M113 162 Q122 165 131 162" stroke={PALE} strokeWidth={3.5} strokeLinecap="round" fill="none" />
      )}
    </Canvas>
  );
}

/** Chef hat: three puffs over a band, lit from the left. */
function InoHatArt({ size }: { size: number }) {
  return (
    <Canvas size={size}>
      <Defs>
        {/* One gradient across the whole hat (user space), so the puffs blend */}
        <LinearGradient id="hat" x1="64" y1="20" x2="198" y2="70" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#e6e6e6" />
          <Stop offset="0.55" stopColor="#d0d0d0" />
          <Stop offset="1" stopColor="#a6a6a6" />
        </LinearGradient>
      </Defs>
      <G fill="url(#hat)">
        <Rect x={87} y={50} width={87} height={44} rx={5} />
        <Circle cx={92} cy={42} r={28} />
        <Circle cx={130} cy={30} r={30} />
        <Circle cx={168} cy={50} r={28} />
      </G>
      {/* Soft puff highlights */}
      <Circle cx={84} cy={34} r={14} fill="#ffffff" opacity={0.18} />
      <Circle cx={122} cy={20} r={15} fill="#ffffff" opacity={0.16} />
    </Canvas>
  );
}

// Memoised: these only re-render when their own props change, so a busy
// parent (screen state, overlay fade) never rebuilds their animated nodes
// while native animations are running on them.
export const InoWhiskArm = memo(InoWhiskArmArt);
export const InoBody = memo(InoBodyArt);
export const InoBowlArm = memo(InoBowlArmArt);
export const InoHead = memo(InoHeadArt);
export const InoEyes = memo(InoEyesArt);
export const InoMouth = memo(InoMouthArt);
export const InoHat = memo(InoHatArt);
