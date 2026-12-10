import React, {useEffect, useRef} from 'react';
import {Animated, Easing, StyleSheet, View, useColorScheme} from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

import {useReduceMotion} from '../../theme/holiday';

// Port of the iOS SnowmanAvatar (Theme/SnowmanAvatar.swift), which stands in
// for the Profile button over the holidays: a chubby little snowman in a knit
// beanie, striped scarf and red mittens. He bobs, tilts his head, his pom-pom
// swings a beat behind, one mitten waves now and then, and he blinks.
//
// Drawn on the iOS 40 × 46 grid. Each moving part is its own layer so the
// motion runs on the native animation driver.

const GRID_W = 40;
const GRID_H = 46;
// Room around the grid so the pom-pom and the waving mitten aren't clipped.
const PAD = 3;
const VIEWBOX = `${-PAD} ${-PAD} ${GRID_W + PAD * 2} ${GRID_H + PAD * 2}`;

function palette(dark: boolean) {
  const red = dark ? '#F26161' : '#D12B33';
  return {
    snowTop: dark ? '#F2F2F2' : '#FFFFFF',
    snowBottom: dark ? '#C7D9EB' : '#E6F0FA',
    snowRim: dark ? 'rgba(255,255,255,0.35)' : 'rgba(128,153,184,0.85)',
    coal: dark ? '#242424' : '#1F1F1F',
    carrot: '#F28C28',
    cheek: dark ? 'rgba(255,140,153,0.5)' : 'rgba(255,140,153,0.6)',
    fur: dark ? '#EDEDED' : '#FFFFFF',
    beanie: dark ? '#38A86B' : '#1C854F',
    stripe: red,
    scarf: red,
    mitten: dark ? '#F26161' : '#CC262E',
  };
}

type Palette = ReturnType<typeof palette>;

function Layer({size, children}: {size: number; children: React.ReactNode}) {
  const scale = size / GRID_W;
  return (
    <Svg
      width={(GRID_W + PAD * 2) * scale}
      height={(GRID_H + PAD * 2) * scale}
      viewBox={VIEWBOX}
      style={StyleSheet.absoluteFill}>
      {children}
    </Svg>
  );
}

function Mitten({x, y, c}: {x: number; y: number; c: Palette}) {
  return (
    <G>
      <Ellipse cx={x} cy={y} rx={3} ry={3.3} fill={c.mitten} />
      <Ellipse cx={x - 2.4} cy={y + 0.6} rx={1.3} ry={1.7} fill={c.mitten} />
      <Rect x={x - 3} y={y + 2.4} width={6} height={1.6} rx={0.8} fill={c.fur} />
    </G>
  );
}

function Body({c}: {c: Palette}) {
  return (
    <>
      <Defs>
        <LinearGradient id="snowBody" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.snowTop} />
          <Stop offset="1" stopColor={c.snowBottom} />
        </LinearGradient>
      </Defs>
      <Mitten x={7.5} y={34} c={c} />
      <Circle cx={20} cy={34} r={12.1} fill="url(#snowBody)" stroke={c.snowRim} strokeWidth={0.8} />
      <Circle cx={20} cy={33.3} r={1.1} fill={c.coal} />
      <Circle cx={20} cy={38.7} r={1.1} fill={c.coal} />
      {/* Scarf band with knitted stripes, and its tail. */}
      <Rect x={10.5} y={25.9} width={19} height={4.2} rx={2.1} fill={c.scarf} />
      {[13.1, 17.3, 21.5, 25.7].map(x => (
        <Rect key={x} x={x} y={25.9} width={1.2} height={4.2} fill={c.fur} />
      ))}
      <G rotation={10} origin="15, 33">
        <Rect x={12.9} y={29} width={4.2} height={8} rx={1.2} fill={c.scarf} />
        <Rect x={12.9} y={33.4} width={4.2} height={1.2} fill={c.fur} />
      </G>
    </>
  );
}

function Head({c}: {c: Palette}) {
  return (
    <>
      <Defs>
        <LinearGradient id="snowHead" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.snowTop} />
          <Stop offset="1" stopColor={c.snowBottom} />
        </LinearGradient>
        <ClipPath id="crownStripe">
          <Rect x={10} y={7.9} width={20} height={1.6} />
        </ClipPath>
      </Defs>
      <Circle cx={20} cy={18} r={10.1} fill="url(#snowHead)" stroke={c.snowRim} strokeWidth={0.8} />
      {/* Carrot nose. */}
      <Path d="M20.05,18.7 L25.55,20 L20.05,21.3 Q19,20 20.05,18.7 Z" fill={c.carrot} />
      {/* Coal smile. */}
      <Path
        d="M17.5,22.1 Q20,25 22.5,22.1"
        stroke={c.coal}
        strokeWidth={1}
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx={13.5} cy={21.2} r={1.5} fill={c.cheek} />
      <Circle cx={26.5} cy={21.2} r={1.5} fill={c.cheek} />
      {/* Beanie: crown, a stripe across it, and the folded band. */}
      <Path d="M11,12 C11,0.75 29,0.75 29,12 Z" fill={c.beanie} />
      <Path d="M11,12 C11,0.75 29,0.75 29,12 Z" fill={c.stripe} clipPath="url(#crownStripe)" />
      <Rect
        x={10}
        y={9.8}
        width={20}
        height={4.4}
        rx={2.2}
        fill={c.beanie}
        stroke="rgba(0,0,0,0.12)"
        strokeWidth={0.5}
      />
    </>
  );
}

function Eyes({c, open}: {c: Palette; open: boolean}) {
  return (
    <>
      {[16.05, 23.95].map(x =>
        open ? (
          <G key={x}>
            <Rect x={x - 1.2} y={16} width={2.4} height={3} rx={1.2} fill={c.coal} />
            <Circle cx={x + 0.4} cy={16.9} r={0.45} fill="rgba(255,255,255,0.85)" />
          </G>
        ) : (
          <Rect key={x} x={x - 1.2} y={17.25} width={2.4} height={0.5} rx={0.25} fill={c.coal} />
        ),
      )}
    </>
  );
}

/** Rotates a full-size layer about a point given in grid units. */
function rotateAbout(
  angle: Animated.AnimatedInterpolation<string>,
  px: number,
  py: number,
  scale: number,
) {
  const dx = (px + PAD - (GRID_W + PAD * 2) / 2) * scale;
  const dy = (py + PAD - (GRID_H + PAD * 2) / 2) * scale;
  return [
    {translateX: dx},
    {translateY: dy},
    {rotate: angle},
    {translateX: -dx},
    {translateY: -dy},
  ];
}

function useLoop(make: () => Animated.CompositeAnimation, enabled: boolean, delay = 0) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const loop = Animated.loop(make());
    const timer = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
    // `make` is recreated each render; the loop only needs starting once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, delay]);
}

const sine = (to: number, duration: number, v: Animated.Value) =>
  Animated.timing(v, {
    toValue: to,
    duration,
    easing: Easing.inOut(Easing.sin),
    useNativeDriver: true,
  });

// The right mitten's wave (iOS wave(_:)): about a second of waggle, sampled.
const WAVE_IN = Array.from({length: 13}, (_, i) => i / 12);
const WAVE_OUT = WAVE_IN.map(p => Math.sin(p * Math.PI * 3) * 4 * Math.sin(p * Math.PI));

export default function SnowmanAvatar({size = 40}: {size?: number}) {
  const c = palette(useColorScheme() === 'dark');
  const moving = !useReduceMotion();
  const scale = size / GRID_W;

  const hop = useRef(new Animated.Value(0)).current;
  const tilt = useRef(new Animated.Value(0)).current;
  const pom = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(0)).current;

  // A soft hop, |sin 2t|: up and back about every 1.6 s.
  useLoop(
    () =>
      Animated.sequence([
        Animated.timing(hop, {toValue: 1, duration: 785, easing: Easing.out(Easing.sin), useNativeDriver: true}),
        Animated.timing(hop, {toValue: 0, duration: 785, easing: Easing.in(Easing.sin), useNativeDriver: true}),
      ]),
    moving,
  );
  // The head leans side to side a little slower than he bobs (sin 1.3t × 7°).
  useLoop(() => Animated.sequence([sine(1, 2416, tilt), sine(-1, 2416, tilt)]), moving);
  // The pom-pom trails the head, a beat behind.
  useLoop(() => Animated.sequence([sine(1, 2416, pom), sine(-1, 2416, pom)]), moving, 615);
  // The mitten waves for about a second every four and a half.
  useLoop(
    () =>
      Animated.sequence([
        Animated.timing(wave, {toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true}),
        Animated.timing(wave, {toValue: 0, duration: 0, useNativeDriver: true}),
        Animated.delay(3300),
      ]),
    moving,
  );
  // A blink every 3.3 s.
  useLoop(
    () =>
      Animated.sequence([
        Animated.delay(3180),
        Animated.timing(blink, {toValue: 1, duration: 40, useNativeDriver: true}),
        Animated.delay(40),
        Animated.timing(blink, {toValue: 0, duration: 40, useNativeDriver: true}),
      ]),
    moving,
  );

  const waveY = wave.interpolate({inputRange: WAVE_IN, outputRange: WAVE_OUT});
  const waveAngle = wave.interpolate({
    inputRange: WAVE_IN,
    outputRange: WAVE_OUT.map(w => `${w * 4}deg`),
  });
  const tiltAngle = tilt.interpolate({inputRange: [-1, 1], outputRange: ['-7deg', '7deg']});

  const frame = {
    width: (GRID_W + PAD * 2) * scale,
    height: (GRID_H + PAD * 2) * scale,
  };

  return (
    <View
      style={{width: size, height: size * (GRID_H / GRID_W), alignItems: 'center', justifyContent: 'center'}}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={[
          frame,
          {transform: [{translateY: Animated.multiply(hop, -1.5 * scale)}]},
        ]}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [
                {translateY: Animated.multiply(waveY, -scale)},
                ...rotateAbout(waveAngle, 32.5, 34, scale),
              ],
            },
          ]}>
          <Layer size={size}>
            <Mitten x={32.5} y={34} c={c} />
          </Layer>
        </Animated.View>
        <Layer size={size}>
          <Body c={c} />
        </Layer>
        <Animated.View
          style={[StyleSheet.absoluteFill, {transform: rotateAbout(tiltAngle, 20, 27.6, scale)}]}>
          <Layer size={size}>
            <Head c={c} />
          </Layer>
          <Animated.View style={[StyleSheet.absoluteFill, {opacity: Animated.subtract(1, blink)}]}>
            <Layer size={size}>
              <Eyes c={c} open />
            </Layer>
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, {opacity: blink}]}>
            <Layer size={size}>
              <Eyes c={c} open={false} />
            </Layer>
          </Animated.View>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {transform: [{translateX: Animated.multiply(pom, 1.4 * scale)}]},
            ]}>
            <Layer size={size}>
              <Circle cx={20} cy={2.5} r={3} fill={c.fur} stroke={c.snowRim} strokeWidth={0.6} />
            </Layer>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}
