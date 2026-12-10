import React, {useEffect, useState} from 'react';
import {StyleSheet, View, useColorScheme} from 'react-native';
import Svg, {Defs, LinearGradient, Path, Stop} from 'react-native-svg';

import {isHolidaySeason, useReduceMotion} from '../../theme/holiday';

// Port of the iOS SnowPile / SnowCapView (Theme/HolidaySnow.swift): snow that
// settles on a Stores row's top edge, up to three mounds that grow and merge.
//
// iOS lands each falling flake on the row it crosses. Here the flakes run on
// the native animation driver, out of JS's sight, so each row collects snow on
// its own slow schedule instead — the same look, a mound at a time.

interface SnowBump {
  x: number; // center, as a fraction of the row's width
  height: number; // dp above the row's top edge
  width: number; // dp
}

const MAX_BUMPS = 3;
const MAX_HEIGHT = 9;
const MAX_WIDTH = 54;
const HEADROOM = 10;
const DRAPE = 2.5;

/** One row's snow, kept for the session so a row scrolled away keeps its pile. */
class SnowPile {
  bumps: SnowBump[] = [];
  private listeners = new Set<() => void>();

  get isFull(): boolean {
    return (
      this.bumps.length >= MAX_BUMPS &&
      this.bumps.every(b => b.height >= MAX_HEIGHT && b.width >= MAX_WIDTH)
    );
  }

  /** A flake landing at `fraction` across a row `rowWidth` wide (iOS SnowPile.land). */
  land(fraction: number, rowWidth: number) {
    let nearest = -1;
    this.bumps.forEach((b, i) => {
      if (nearest < 0 || Math.abs(b.x - fraction) < Math.abs(this.bumps[nearest].x - fraction)) {
        nearest = i;
      }
    });
    const touches =
      nearest >= 0 &&
      Math.abs(this.bumps[nearest].x - fraction) * rowWidth < this.bumps[nearest].width * 0.6;

    if (nearest >= 0 && (touches || this.bumps.length >= MAX_BUMPS)) {
      const b = this.bumps[nearest];
      this.bumps = this.bumps.map((bump, i) =>
        i === nearest
          ? {
              height: Math.min(b.height + 0.9, MAX_HEIGHT),
              width: Math.min(b.width + 3, MAX_WIDTH),
              x: b.x + (fraction - b.x) * 0.08,
            }
          : bump,
      );
    } else {
      this.bumps = [...this.bumps, {x: fraction, height: 3.4, width: 20}];
    }
    this.listeners.forEach(l => l());
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

const piles = new Map<string, SnowPile>();
function pileFor(id: string): SnowPile {
  let pile = piles.get(id);
  if (!pile) {
    pile = new SnowPile();
    piles.set(id, pile);
  }
  return pile;
}

/**
 * The snow line: every mound a smooth bell, the taller winning where mounds
 * overlap so neighbours merge into one drift, with a shallow lip hanging over
 * the edge so it looks settled rather than floating (iOS SnowCapShape).
 */
function capPath(bumps: SnowBump[], rowWidth: number): string {
  if (bumps.length === 0 || rowWidth <= 0) {
    return '';
  }
  const heightAt = (x: number) =>
    bumps.reduce((tallest, b) => {
      const t = (x - b.x * rowWidth) / (b.width / 2);
      if (Math.abs(t) >= 1) {
        return tallest;
      }
      return Math.max(tallest, (b.height * (Math.cos(Math.PI * t) + 1)) / 2);
    }, 0);

  let d = '';
  let run: {x: number; h: number}[] = [];
  const closeRun = () => {
    if (run.length > 1) {
      const first = run[0];
      const last = run[run.length - 1];
      d += `M${first.x},${HEADROOM}`;
      run.forEach(p => (d += `L${p.x},${HEADROOM - p.h}`));
      d += `L${last.x},${HEADROOM}`;
      [...run].reverse().forEach(p => (d += `L${p.x},${HEADROOM + Math.min(p.h * 0.25, DRAPE)}`));
      d += 'Z';
    }
    run = [];
  };
  for (let x = 0; x <= rowWidth; x += 1.5) {
    const h = heightAt(x);
    if (h > 0.05) {
      run.push({x, h});
    } else {
      closeRun();
    }
  }
  closeRun();
  return d;
}

/**
 * Snow on a row's top edge. Place it as the last child of the row's wrapper;
 * it sits just above the card and never takes a touch. `id` keeps each row's
 * pile its own. Renders nothing outside the holiday season.
 */
export default function SnowCap({
  id,
  edge = 0,
}: {
  id: string;
  /** How far below the top of its container the card's top edge is drawn. */
  edge?: number;
}) {
  const dark = useColorScheme() === 'dark';
  const reduceMotion = useReduceMotion();
  const [rowWidth, setRowWidth] = useState(0);
  const pile = pileFor(id);
  const [bumps, setBumps] = useState(pile.bumps);
  const active = isHolidaySeason();

  useEffect(() => pile.subscribe(() => setBumps(pile.bumps)), [pile]);

  // A flake lands every few seconds, at a random spot clear of the rounded
  // corners (18dp in from each end, as on iOS), until the row is full.
  useEffect(() => {
    if (!active || reduceMotion || rowWidth <= 0) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        if (pile.isFull) {
          return;
        }
        const inset = 18 / rowWidth;
        pile.land(inset + Math.random() * (1 - 2 * inset), rowWidth);
        next();
      }, 1500 + Math.random() * 4000);
    };
    next();
    return () => clearTimeout(timer);
  }, [active, reduceMotion, rowWidth, pile]);

  if (!active) {
    return null;
  }

  const top = dark ? '#EDEDED' : '#FFFFFF';
  const bottom = dark ? '#C2D4E6' : '#EDF5FC';
  const rim = dark ? 'rgba(255,255,255,0.25)' : 'rgba(140,166,194,0.5)';
  const d = capPath(bumps, rowWidth);

  return (
    <View
      pointerEvents="none"
      style={[styles.cap, {top: edge - HEADROOM}]}
      onLayout={e => setRowWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {d ? (
        <Svg width={rowWidth} height={HEADROOM + DRAPE}>
          <Defs>
            <LinearGradient id="snow" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={top} />
              <Stop offset="1" stopColor={bottom} />
            </LinearGradient>
          </Defs>
          <Path d={d} fill="url(#snow)" stroke={rim} strokeWidth={0.5} />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -HEADROOM,
    height: HEADROOM + DRAPE,
  },
});
