import React, {useState} from 'react';
import {
  StyleSheet,
  Text,
  TextLayoutLine,
  TextProps,
  View,
  useColorScheme,
} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';

import {isHolidaySeason} from '../../theme/holiday';

// Port of the iOS santaHatOnFirstLetter (Theme/SantaHat.swift): over the
// holidays a tiny Santa hat sits on the first letter of a single line of text
// (the user's name in the Stores greeting).
//
// The hat is placed from the line's own font metrics — cap height, or
// x-height for a short lowercase letter — and follows the text down when
// adjustsFontSizeToFit shrinks a long name.

const ASCENDERS = new Set(['b', 'd', 'f', 'h', 'k', 'l', 't']);

/**
 * The hat: a red cone flopping over to one side, a white pom-pom on the tip
 * and a white fur brim. Drawn on a 100 × 100 box; the flopped tip and pom-pom
 * hang out past its right edge, so the canvas is 130 wide.
 */
export function SantaHat({width, height}: {width: number; height: number}) {
  const dark = useColorScheme() === 'dark';
  const red = dark ? '#F55454' : '#D6292E';
  const redShade = dark ? '#CC333D' : '#A3141F';
  const fur = dark ? '#F2F2F2' : '#FFFFFF';
  const furEdge = dark ? 'rgba(255,255,255,0.3)' : 'rgba(128,153,184,0.7)';
  return (
    <Svg width={width * 1.3} height={height} viewBox="0 0 130 100" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="hatRed" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={red} />
          <Stop offset="1" stopColor={redShade} />
        </LinearGradient>
      </Defs>
      <Path
        d="M8,86 C12,45 24,3 46,3 C76,3 102,16 112,46 C94,40 86,58 92,86 Z"
        fill="url(#hatRed)"
      />
      <Rect x={0} y={74} width={100} height={26} rx={13} fill={fur} stroke={furEdge} strokeWidth={0.6} />
      <Circle cx={112} cy={46} r={15} fill={fur} stroke={furEdge} strokeWidth={0.6} />
    </Svg>
  );
}

/**
 * A one-line Text that wears a Santa hat on its first letter over the
 * holidays, and is a plain Text the rest of the year.
 */
export default function SantaHatText({
  children,
  style,
  ...props
}: Omit<TextProps, 'children' | 'onTextLayout'> & {children: string}) {
  const [line, setLine] = useState<TextLayoutLine | null>(null);
  const [letter, setLetter] = useState<{width: number; capHeight: number} | null>(null);

  const first = children.charAt(0);
  // A letter (it has a case) or a digit; a name starting with anything else
  // stays bare, as on iOS.
  const decorated =
    isHolidaySeason() &&
    (first.toLowerCase() !== first.toUpperCase() || /[0-9]/.test(first));

  if (!decorated) {
    return (
      <Text style={style} {...props}>
        {children}
      </Text>
    );
  }

  let hat: React.ReactNode = null;
  if (line && letter && letter.capHeight > 0) {
    // adjustsFontSizeToFit draws a long name smaller; the line's cap height
    // against the full-size letter's says by how much.
    const scale = Math.min(1, line.capHeight / letter.capHeight);
    const letterWidth = letter.width * scale;
    const isShort = first === first.toLowerCase() && first !== first.toUpperCase() && !ASCENDERS.has(first);
    const letterHeight = isShort ? line.xHeight : line.capHeight;
    const letterTop = line.y + line.ascender - letterHeight;

    const hatWidth = Math.max(letterWidth * 1.1, 16);
    const hatHeight = hatWidth * 1.05;
    hat = (
      <View
        pointerEvents="none"
        style={[
          styles.hat,
          {
            left: line.x + letterWidth * 0.5 - hatWidth / 2,
            // The brim sits a touch down over the letter's top.
            top: letterTop - hatHeight * 0.78,
            width: hatWidth * 1.3,
            height: hatHeight,
            // Jaunty: tipped toward the rest of the name, about the brim.
            transform: [
              {translateX: -hatWidth * 0.15},
              {translateY: hatHeight / 2},
              {rotate: '14deg'},
              {translateY: -hatHeight / 2},
              {translateX: hatWidth * 0.15},
            ],
          },
        ]}>
        <SantaHat width={hatWidth} height={hatHeight} />
      </View>
    );
  }

  return (
    <View>
      <Text
        style={style}
        {...props}
        onTextLayout={e => setLine(e.nativeEvent.lines[0] ?? null)}>
        {children}
      </Text>
      {/* The first letter alone at full size, measured for its width. */}
      <Text
        style={[style, styles.measure]}
        numberOfLines={1}
        onTextLayout={e => {
          const l = e.nativeEvent.lines[0];
          if (l) {
            setLetter({width: l.width, capHeight: l.capHeight});
          }
        }}>
        {first}
      </Text>
      {hat}
    </View>
  );
}

const styles = StyleSheet.create({
  measure: {
    position: 'absolute',
    opacity: 0,
    left: 0,
    top: 0,
  },
  hat: {
    position: 'absolute',
  },
});
