import React, {useEffect, useMemo, useRef} from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';

import {isHolidaySeason, useReduceMotion} from '../../theme/holiday';

// Port of the iOS SnowfallView (Theme/HolidaySnow.swift): white flakes drifting
// down over the whole app, a light flurry rather than a blizzard. Each flake
// is a small view moved by the native animation driver, so JS only steps in
// when a flake reaches the bottom and starts again at the top.
//
// Mounted once at the root of the app, above the navigator and never taking a
// touch. React Native's Modal draws in a window of its own, so sheets shown
// that way cover the snow; iOS's separate snow window has no Android match.

interface FlakeSpec {
  depth: number; // 0 far … 1 near
  radius: number;
  speed: number; // dp per second
  swayAmount: number;
  swayPeriod: number; // ms for a full side-to-side swing
}

function makeSpec(): FlakeSpec {
  const depth = Math.random();
  return {
    depth,
    radius: 1.2 + depth * 2.6,
    speed: 28 + depth * 46 + (Math.random() * 12 - 6),
    swayAmount: 6 + depth * 14,
    swayPeriod: (2 * Math.PI * 1000) / (0.6 + Math.random() * 0.8),
  };
}

function Flake({
  width,
  height,
  dark,
}: {
  width: number;
  height: number;
  dark: boolean;
}) {
  const spec = useMemo(makeSpec, []);
  const y = useRef(new Animated.Value(-10)).current;
  const baseX = useRef(new Animated.Value(Math.random() * width)).current;
  const sway = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let stopped = false;
    const bottom = height + 10;

    // Start anywhere on screen the first time, so the app opens mid-flurry
    // instead of with every flake lined up along the top.
    const fall = (from: number) => {
      if (stopped) {
        return;
      }
      y.setValue(from);
      Animated.timing(y, {
        toValue: bottom,
        duration: ((bottom - from) / spec.speed) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({finished}) => {
        if (finished && !stopped) {
          baseX.setValue(Math.random() * width);
          fall(-10);
        }
      });
    };
    fall(-20 + Math.random() * (height + 20));

    const swing = Animated.loop(
      Animated.sequence([
        Animated.timing(sway, {
          toValue: 1,
          duration: spec.swayPeriod / 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(sway, {
          toValue: -1,
          duration: spec.swayPeriod / 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    sway.setValue(Math.random() * 2 - 1);
    swing.start();

    return () => {
      stopped = true;
      y.stopAnimation();
      swing.stop();
    };
  }, [width, height, spec, y, baseX, sway]);

  const size = spec.radius * 2;
  const translateX = Animated.add(
    baseX,
    Animated.multiply(sway, spec.swayAmount),
  );

  return (
    <Animated.View
      style={[
        styles.flake,
        {
          width: size,
          height: size,
          borderRadius: spec.radius,
          opacity: 0.55 + spec.depth * 0.4,
          // White in both modes. Light mode sits the flakes on the holiday
          // blue-grey canvas and gives each a cool rim, so a flake still shows
          // while it crosses a white card; dark mode dims them a touch so
          // they glow rather than glare.
          backgroundColor: dark ? 'rgba(247,247,247,0.9)' : '#FFFFFF',
          borderWidth: dark ? 0 : 0.6,
          borderColor: 'rgba(77,107,143,0.45)',
          transform: [{translateX}, {translateY: y}],
        },
      ]}
    />
  );
}

export default function Snowfall() {
  const {width, height} = useWindowDimensions();
  const dark = useColorScheme() === 'dark';
  const reduceMotion = useReduceMotion();

  if (!isHolidaySeason() || reduceMotion || width === 0) {
    return null;
  }

  // About one flake per 8dp of width, as on iOS.
  const count = Math.floor(width / 8);

  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {Array.from({length: count}, (_, i) => (
        <Flake key={`${i}-${width}-${height}`} width={width} height={height} dark={dark} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flake: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
