import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Animated, Easing, View } from "react-native";
import type { HostInstance } from "react-native";
import InoMascot, { InoMascotHandle, InoState } from "./InoMascot";
import { INO_H, INO_W } from "./InoRig";

/**
 * Ino strolling around a screen: hops out of its home spot (the Feed
 * header), lands on the top edge of a post card, waddles a few steps,
 * sits and comments on the post, then hops back home.
 *
 * Render it as an absolute-fill overlay (it never takes touches). The
 * parent supplies where "home" is and when to hide/show the home Ino:
 *
 *   <InoStroller ref={stroller} size={58}
 *     getHome={() => measure(headerIno)}           // window coords
 *     onStart={() => headerOpacity.setValue(0)}
 *     onEnd={() => headerOpacity.setValue(1)} />
 *   stroller.current?.visit({ x, y, width, mood: "happy", message: "Ooh!" });
 *   stroller.current?.cancel();                    // e.g. when the user scrolls
 */

export type StrollTarget = {
  /** Card top-left corner + width, in window coordinates. */
  x: number;
  y: number;
  width: number;
  mood?: Extract<InoState, "happy" | "excited" | "surprised">;
  message?: string;
};

export type InoStrollerHandle = {
  visit: (target: StrollTarget) => Promise<boolean>;
  cancel: () => void;
  isBusy: () => boolean;
};

type Point = { x: number; y: number };

type Props = {
  size: number;
  /** Window position (top-left) of the home Ino, or null if unknown. */
  getHome: () => Promise<Point | null>;
  onStart: () => void;
  onEnd: () => void;
};

const STEP = 26; // px per waddle step
const STEPS = 3;
const SIT_MS = 3200;

const timing = (v: Animated.Value, toValue: number, duration: number, easing = Easing.inOut(Easing.quad)) =>
  Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });

/** Measure a view's window position, never throwing, never hanging. */
export function measureWindow(view: HostInstance | null): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    let done = false;
    const t = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(null);
      }
    }, 300);
    try {
      view.measureInWindow((x, y, width, height) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve(Number.isFinite(x) && Number.isFinite(y) && width > 0 ? { x, y, width, height } : null);
      });
    } catch {
      done = true;
      clearTimeout(t);
      resolve(null);
    }
  });
}

const InoStroller = forwardRef<InoStrollerHandle, Props>(function InoStroller({ size, getHome, onStart, onEnd }, ref) {
  const [on, setOn] = useState(false);
  const v = useState(() => ({
    x: new Animated.Value(0),
    y: new Animated.Value(0),
    tilt: new Animated.Value(0),
    fade: new Animated.Value(1),
  }))[0];
  const rootRef = useRef<HostInstance>(null);
  const ino = useRef<InoMascotHandle>(null);
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const busy = useRef(false);
  const run = useRef(0); // bumps on cancel so stale steps stop

  const w = (size * INO_W) / INO_H;
  const h = size;

  const transform = useMemo(
    () => [
      { translateX: v.x },
      { translateY: v.y },
      { rotate: v.tilt.interpolate({ inputRange: [-45, 45], outputRange: ["-45deg", "45deg"] }) },
    ],
    [v],
  );

  const later = (ms: number) =>
    new Promise<void>((resolve) => {
      timers.current.push(setTimeout(resolve, ms));
    });
  const play = (a: Animated.CompositeAnimation) =>
    new Promise<boolean>((resolve) => {
      anim.current = a;
      a.start(({ finished }) => resolve(finished));
    });

  // Hop in an arc from (fromX, fromY) to (toX, toY), leaning into the jump.
  const arc = (fromX: number, fromY: number, toX: number, toY: number, ms = 650) => {
    const peak = Math.min(fromY, toY) - 34;
    const up = Math.round(ms * 0.42);
    return Animated.parallel([
      timing(v.x, toX, ms, Easing.inOut(Easing.quad)),
      Animated.sequence([timing(v.y, peak, up, Easing.out(Easing.quad)), timing(v.y, toY, ms - up, Easing.in(Easing.quad))]),
      Animated.sequence([timing(v.tilt, toX >= fromX ? 10 : -10, up), timing(v.tilt, 0, ms - up)]),
    ]);
  };

  const finish = useCallback(() => {
    busy.current = false;
    setOn(false);
    onEnd();
  }, [onEnd]);

  const cancel = useCallback(() => {
    if (!busy.current) return;
    run.current += 1;
    anim.current?.stop();
    timers.current.forEach(clearTimeout);
    timers.current = [];
    // Quick fade, then the home Ino is back.
    Animated.timing(v.fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => finish());
  }, [finish, v.fade]);

  const visit = useCallback(
    async (target: StrollTarget) => {
      if (busy.current) return false;
      busy.current = true;
      const myRun = ++run.current;
      const alive = () => run.current === myRun;
      try {
        const [home, origin] = await Promise.all([getHome(), measureWindow(rootRef.current)]);
        if (!alive()) return false;
        if (!home || !origin) {
          busy.current = false;
          return false;
        }
        // Everything below is in this overlay's coordinates.
        const homeX = home.x - origin.x;
        const homeY = home.y - origin.y;
        const landX = Math.max(8, target.x - origin.x + target.width - w - 44);
        const landY = target.y - origin.y - h + 10; // sitting on the card's top edge

        v.x.setValue(homeX);
        v.y.setValue(homeY);
        v.tilt.setValue(0);
        v.fade.setValue(1);
        setOn(true);
        onStart();
        await later(60); // let it mount where the home Ino is
        if (!alive()) return false;

        // 1) Hop down onto the card.
        if (!(await play(arc(homeX, homeY, landX, landY)))) return false;
        // 2) Waddle a few steps along the edge.
        for (let i = 1; i <= STEPS; i++) {
          const ok = await play(
            Animated.parallel([
              timing(v.x, landX - STEP * i, 280, Easing.linear),
              Animated.sequence([timing(v.y, landY - 7, 140, Easing.out(Easing.quad)), timing(v.y, landY, 140, Easing.in(Easing.quad))]),
              Animated.sequence([timing(v.tilt, i % 2 ? 7 : -7, 140), timing(v.tilt, 0, 140)]),
            ]),
          );
          if (!ok || !alive()) return false;
        }
        // 3) Sit, react, then look down at the post.
        ino.current?.play(target.mood ?? "happy", target.message);
        await later(1700);
        if (!alive()) return false;
        ino.current?.setScrolling(true);
        await later(SIT_MS - 1700);
        if (!alive()) return false;
        ino.current?.setScrolling(false);
        // 4) Hop back home.
        const sitX = landX - STEP * STEPS;
        if (!(await play(arc(sitX, landY, homeX, homeY, 700)))) return false;
        if (!alive()) return false;
        finish();
        return true;
      } catch {
        if (alive()) finish();
        return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finish, getHome, h, onStart, v, w],
  );

  useImperativeHandle(ref, () => ({ visit, cancel, isBusy: () => busy.current }), [visit, cancel]);

  // Unmount: stop everything quietly.
  useEffect(
    () => () => {
      run.current += 1;
      anim.current?.stop();
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  return (
    <View ref={rootRef} collapsable={false} pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: 30 }}>
      {on && (
        <Animated.View style={{ position: "absolute", left: 0, top: 0, opacity: v.fade, transform }}>
          <InoMascot ref={ino} size={size} sleepAfterMs={0} />
        </Animated.View>
      )}
    </View>
  );
});

export default InoStroller;
