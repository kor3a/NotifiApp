import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Animated, StyleSheet, View, useColorScheme} from 'react-native';
import Svg, {Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop} from 'react-native-svg';

import {isHolidaySeason, useReduceMotion} from '../../theme/holiday';

// Port of iOS Theme/HolidayDecorations.swift: the smaller holiday trimmings
// hung around the app from December 1 to January 6 — a twinkling string of
// lights, a sprig of holly and the cap that turns a store's logo into a tree
// ornament. Each renders nothing outside the season, so callers can place
// them unconditionally.

const BULB_COLORS = ['#EB3338', '#FAC233', '#29A861', '#388FF2']; // red, gold, green, blue

/** The height the string of lights needs: the swag plus a hanging bulb. */
export const HOLIDAY_LIGHTS_HEIGHT = 30;

interface Bulb {
  x: number;
  y: number;
  color: string;
  tilt: number;
}

/** One bulb's halo, breathing at its own pace on the native driver. */
function BulbHalo({bulb, index, dark, still}: {bulb: Bulb; index: number; dark: boolean; still: boolean}) {
  const glow = useRef(new Animated.Value(still ? 0.8 : 0.3)).current;

  useEffect(() => {
    if (still) {
      glow.setValue(0.8);
      return;
    }
    const half = 700 + ((index * 7) % 5) * 220;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, {toValue: 1, duration: half, useNativeDriver: true}),
        Animated.timing(glow, {toValue: 0.3, duration: half, useNativeDriver: true}),
      ]),
    );
    // Staggered so the string twinkles rather than pulsing in unison.
    const start = setTimeout(() => loop.start(), (index * 380) % 1500);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [glow, index, still]);

  return (
    <Animated.View
      style={[
        styles.halo,
        {
          left: bulb.x - 8,
          top: bulb.y - 1,
          backgroundColor: bulb.color,
          opacity: Animated.multiply(glow, dark ? 0.45 : 0.28),
        },
      ]}
    />
  );
}

/**
 * A string of lights swagged across the full width it's given, the bulbs
 * slowly twinkling (still with Remove animations on). Never takes a touch and
 * is hidden from TalkBack.
 */
export function HolidayLights({style}: {style?: object}) {
  const dark = useColorScheme() === 'dark';
  const still = useReduceMotion();
  const [width, setWidth] = useState(0);

  const {wire, bulbs} = useMemo(() => {
    if (width <= 0) {
      return {wire: '', bulbs: [] as Bulb[]};
    }
    const left = 2;
    const right = width - 2;
    const spans = Math.max(2, Math.round((right - left) / 58));
    const span = (right - left) / spans;
    const top = 3;
    const sag = 8;
    let d = `M${left},${top}`;
    const list: Bulb[] = [];
    for (let i = 0; i < spans; i++) {
      const sx = left + i * span;
      const cx = sx + span / 2;
      const cy = top + sag * 2;
      const ex = sx + span;
      d += ` Q${cx},${cy} ${ex},${top}`;
      [0.28, 0.72].forEach(t => {
        list.push({
          x: (1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t * t * ex,
          y: (1 - t) ** 2 * top + 2 * (1 - t) * t * cy + t * t * top,
          color: BULB_COLORS[list.length % BULB_COLORS.length],
          tilt: t < 0.5 ? -16 : 16,
        });
      });
    }
    return {wire: d, bulbs: list};
  }, [width]);

  if (!isHolidaySeason()) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={[styles.lights, style]}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {bulbs.map((bulb, i) => (
        <BulbHalo key={i} bulb={bulb} index={i} dark={dark} still={still} />
      ))}
      {width > 0 ? (
        <Svg width={width} height={HOLIDAY_LIGHTS_HEIGHT} style={StyleSheet.absoluteFill}>
          <Path d={wire} stroke={dark ? '#6B8C73' : '#295238'} strokeWidth={1.3} fill="none" />
          {bulbs.map((b, i) => (
            <G key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.tilt})`}>
              <Rect x={-2} y={-0.5} width={4} height={3.4} rx={0.8} fill={dark ? '#8C8C8C' : '#4D4D4D'} />
              <Ellipse cx={0} cy={7.1} rx={3.3} ry={4.7} fill={b.color} />
              <Ellipse cx={-1.05} cy={5.25} rx={0.85} ry={1.45} fill="rgba(255,255,255,0.75)" />
            </G>
          ))}
        </Svg>
      ) : null}
    </View>
  );
}

const HOLLY_LEAF = 'M0,50 Q16.7,40 33.3,15 Q50,30 66.7,5 Q83.3,40 100,50 Q83.3,60 66.7,85 Q50,70 33.3,95 Q16.7,60 0,50 Z';

/** Two holly leaves and a cluster of berries, drawn to fill `size`. */
export function HolidayHolly({width, height, style}: {width: number; height: number; style?: object}) {
  const dark = useColorScheme() === 'dark';
  if (!isHolidaySeason()) {
    return null;
  }
  const leaf = dark ? '#47B36B' : '#1A8047';
  const berry = dark ? '#FF5C5C' : '#DB1F29';
  return (
    <View
      pointerEvents="none"
      style={[{width, height}, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} viewBox="0 0 100 100" preserveAspectRatio="none">
        <G transform="translate(30 55) rotate(-28) scale(0.6 0.5) translate(-50 -50)">
          <Path d={HOLLY_LEAF} fill={leaf} />
        </G>
        <G transform="translate(70 55) rotate(28) scale(0.6 0.5) translate(-50 -50)">
          <Path d={HOLLY_LEAF} fill={leaf} />
        </G>
        {[0, 1, 2].map(i => {
          const angle = (i * 2 * Math.PI) / 3 - Math.PI / 2;
          const cx = 50 + Math.cos(angle) * 10;
          const cy = 45 + Math.sin(angle) * 10;
          return (
            <G key={i}>
              <Circle cx={cx} cy={cy} r={11} fill={berry} />
              <Circle cx={cx - 3} cy={cy - 3} r={3} fill="rgba(255,255,255,0.5)" />
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

/**
 * The gold cap and wire hook of a tree ornament, to sit on top of a round
 * logo disc `diameter` across so it hangs like a bauble. Position it as the
 * disc's last child; it places itself over the disc's top edge.
 */
export function OrnamentCap({diameter}: {diameter: number}) {
  if (!isHolidaySeason()) {
    return null;
  }
  const w = diameter * 0.3;
  const h = w * 1.05;
  return (
    <View
      pointerEvents="none"
      style={[styles.ornament, {width: w, height: h, top: -h + w * 0.18, left: (diameter - w) / 2}]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Svg width={w} height={h} viewBox="0 0 100 105">
        <Defs>
          <LinearGradient id="ornamentGold" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#9E7524" />
            <Stop offset="0.35" stopColor="#FCE699" />
            <Stop offset="0.7" stopColor="#DBAD47" />
            <Stop offset="1" stopColor="#9E7524" />
          </LinearGradient>
        </Defs>
        {/* Hook. */}
        <Circle cx={50} cy={25} r={19} stroke="#9E7524" strokeWidth={12} fill="none" />
        {/* Cap, with the crimped ridges a real one has. */}
        <Rect x={0} y={46} width={100} height={56} rx={14} fill="url(#ornamentGold)" />
        {[22, 41, 59, 78].map(x => (
          <Rect key={x} x={x - 2.5} y={54} width={5} height={40} fill="rgba(158,117,36,0.55)" />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  lights: {
    height: HOLIDAY_LIGHTS_HEIGHT,
    alignSelf: 'stretch',
  },
  halo: {
    position: 'absolute',
    width: 16,
    height: 18,
    borderRadius: 9,
  },
  ornament: {
    position: 'absolute',
  },
});
