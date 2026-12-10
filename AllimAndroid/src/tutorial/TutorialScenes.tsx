import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Animated,
  ColorSchemeName,
  Easing,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
  useColorScheme,
} from 'react-native';
import Svg, {Circle, Line, Path, Polyline, Rect as SvgRect} from 'react-native-svg';
import Icon from '../components/AppIcon';
import ProfileAvatar from '../components/ProfileAvatar';
import StoreLogo from '../components/StoreLogo';
import {
  Colors,
  backgroundGradient,
  cardBackground,
  sheetBackground,
  sheetFill,
  textPrimary,
  textSecondary,
} from '../theme/AppTheme';

/**
 * The demos behind each tutorial chapter. Every scene is a short, looping film
 * of one idea in the app, acted out by an on-screen pointer on a mock of the
 * real screen — the user only watches. Nothing here reads or writes real data,
 * and each scene calls `onDone` once its first loop has played through.
 * Port of the iOS TutorialScenes.
 */

type IconName = React.ComponentProps<typeof Icon>['name'];

// ─── Tutorial type ────────────────────────────────────────────────────────────

type Weight = '400' | '500' | '600' | '700' | '800' | '900';

/**
 * The tutorial's own voice, kept apart from the app's type so the tour reads
 * as a guide laid over the app rather than one more screen of it.
 *
 * Besley, a Clarendon revival — the slab serif of old shop fascias and produce
 * price cards — sets the headlines. Atkinson Hyperlegible Next, drawn by the
 * Braille Institute for readers with low vision, sets everything read at
 * length. Both are embedded by the expo-font plugin (assets/fonts); on Android
 * each weight is its own family, named after its file.
 *
 * The mock screens inside each demo keep the app's own type: they are meant
 * to look like the screens the user is about to use.
 */
export const TutorialType = {
  /** Page headlines and the chapter number. */
  headline(size: number, weight: Weight = '700'): TextStyle {
    const face =
      weight === '900'
        ? 'Besley-Black'
        : weight === '800'
          ? 'Besley-ExtraBold'
          : weight === '700'
            ? 'Besley-Bold'
            : 'Besley-SemiBold';
    return {fontFamily: face, fontSize: size};
  },
  /** Descriptions, captions, eyebrows and buttons. */
  text(size: number, weight: Weight = '400'): TextStyle {
    const face =
      weight === '500'
        ? 'AtkinsonHyperlegibleNext-Medium'
        : weight === '600'
          ? 'AtkinsonHyperlegibleNext-SemiBold'
          : weight === '400'
            ? 'AtkinsonHyperlegibleNext-Regular'
            : 'AtkinsonHyperlegibleNext-Bold';
    return {fontFamily: face, fontSize: size};
  },
};

// ─── Palette ──────────────────────────────────────────────────────────────────

/** The tutorial's roles, in the Android app's palette. */
export function tutorialPalette(scheme: ColorSchemeName) {
  const dark = scheme === 'dark';
  return {
    accent: Colors.blue,
    onAccent: Colors.white,
    blush: dark ? 'rgba(0,122,255,0.24)' : 'rgba(0,122,255,0.10)',
    inkOnBlush: dark ? '#7DBBFF' : '#0A5DC2',
    // The warm one, kept for the thing the app is telling you about.
    highlight: Colors.orange,
    highlightWash: dark ? 'rgba(255,149,0,0.22)' : 'rgba(255,149,0,0.14)',
    sage: dark ? '#1F3A28' : '#DDF3E3',
    sageInk: dark ? '#5FD982' : '#1E7A35',
    rust: Colors.red,
    rustWash: dark ? 'rgba(255,59,48,0.20)' : 'rgba(255,59,48,0.10)',
    outline: dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)',
    outlineStrong: dark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.22)',
    // The card a demo plays on, the panels inside it, and anything raised
    // above those (chips, menus, sheets).
    surface: cardBackground(scheme),
    inset: sheetFill(scheme),
    raised: sheetBackground(scheme),
    canvas: backgroundGradient(scheme)[0],
    ink: textPrimary(scheme),
    inkSoft: textSecondary(scheme),
    inkMuted: dark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.38)',
  };
}

type Palette = ReturnType<typeof tutorialPalette>;

type Category = 'Produce' | 'Dairy' | 'Bakery';

const CATEGORY_COLORS: Record<
  Category,
  {dot: [string, string]; tint: [string, string]; label: [string, string]; icon: IconName}
> = {
  Produce: {
    dot: ['#3FA96B', '#5FC489'],
    tint: ['#E7F4EC', '#14301F'],
    label: ['#1C6640', '#A9E3C0'],
    icon: 'leaf',
  },
  Dairy: {
    dot: ['#4F8FD6', '#74ABE6'],
    tint: ['#E7F0FA', '#14243A'],
    label: ['#1F5490', '#B3D2F2'],
    icon: 'water',
  },
  Bakery: {
    dot: ['#B98A5A', '#D3A87A'],
    tint: ['#F4EBE1', '#2E2318'],
    label: ['#7A5432', '#E6CBAB'],
    icon: 'pizza',
  },
};

function categoryColors(category: Category, scheme: ColorSchemeName) {
  const index = scheme === 'dark' ? 1 : 0;
  const c = CATEGORY_COLORS[category];
  return {dot: c.dot[index], tint: c.tint[index], label: c.label[index], icon: c.icon};
}

// ─── Shared pieces ────────────────────────────────────────────────────────────

/** Springs its children in when it mounts. */
export function Appear({
  children,
  from = 'below',
  delay = 0,
  style,
}: {
  children: React.ReactNode;
  from?: 'below' | 'above' | 'scale' | 'fade';
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(value, {
      toValue: 1,
      friction: 8,
      tension: 70,
      delay,
      useNativeDriver: true,
    }).start();
  }, [value, delay]);

  const transform =
    from === 'fade'
      ? []
      : from === 'scale'
        ? [{scale: value.interpolate({inputRange: [0, 1], outputRange: [0.6, 1]})}]
        : [
            {
              translateY: value.interpolate({
                inputRange: [0, 1],
                outputRange: [from === 'below' ? 22 : -22, 0],
              }),
            },
          ];
  return <Animated.View style={[style, {opacity: value, transform}]}>{children}</Animated.View>;
}

/** A list item drawn as a chip, with the dot of the category it belongs to. */
export function Chip({name, category}: {name: string; category: Category}) {
  const scheme = useColorScheme();
  const p = tutorialPalette(scheme);
  return (
    <View style={[styles.chip, {backgroundColor: p.raised, borderColor: p.outline}]}>
      <View style={[styles.chipDot, {backgroundColor: categoryColors(category, scheme).dot}]} />
      <Text style={[styles.chipText, {color: p.ink}]} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

/** A 0…1 value that springs to follow a flag. */
function useFlag(on: boolean, gentle = false) {
  const value = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(value, {
      toValue: on ? 1 : 0,
      friction: gentle ? 12 : 9,
      tension: gentle ? 60 : 80,
      useNativeDriver: true,
    }).start();
  }, [on, gentle, value]);
  return value;
}

// ─── Demo playback ────────────────────────────────────────────────────────────

class Cancelled extends Error {}

/** One playing of a demo. Cancelling it rejects every pause still waiting. */
class DemoRun {
  cancelled = false;
  private waiting = new Set<{timer: ReturnType<typeof setTimeout>; reject: () => void}>();

  pause = (seconds: number) =>
    new Promise<void>((resolve, reject) => {
      if (this.cancelled) {
        reject(new Cancelled());
        return;
      }
      const entry = {
        timer: setTimeout(() => {
          this.waiting.delete(entry);
          resolve();
        }, seconds * 1000),
        reject: () => reject(new Cancelled()),
      };
      this.waiting.add(entry);
    });

  cancel() {
    this.cancelled = true;
    this.waiting.forEach(entry => {
      clearTimeout(entry.timer);
      entry.reject();
    });
    this.waiting.clear();
  }
}

type Rect = {x: number; y: number; width: number; height: number};
type Anchor = {x: number; y: number};
const CENTER: Anchor = {x: 0.5, y: 0.5};

/** The curve the pointer glides on. */
const GLIDE = Easing.bezier(0.45, 0, 0.2, 1);

/**
 * The pointer that acts out a demo. Scenes script it — move here, click,
 * hold — and it glides between the controls its scene has tagged with
 * <DemoTarget>.
 */
class DemoCursor {
  point = new Animated.ValueXY({x: 0, y: 0});
  visible = new Animated.Value(0);
  pressed = new Animated.Value(0);
  /** 0…1 while a touch-and-hold fills. Drives an SVG prop, so JS-driven. */
  holding = new Animated.Value(0);
  /** Where the tip is, kept alongside the animated value. */
  at = {x: 0, y: 0};
  root: View | null = null;
  targets = new Map<string, View>();
  run = new DemoRun();

  place(x: number, y: number) {
    this.at = {x, y};
    this.point.setValue({x, y});
  }

  show() {
    Animated.timing(this.visible, {toValue: 1, duration: 250, useNativeDriver: true}).start();
  }

  hide() {
    Animated.timing(this.visible, {toValue: 0, duration: 250, useNativeDriver: true}).start();
  }

  /** The frame of a tagged control, in the demo's own coordinates. */
  frame(id: string): Promise<Rect | null> {
    const node = this.targets.get(id);
    const root = this.root;
    if (!node || !root) {
      return Promise.resolve(null);
    }
    return new Promise(resolve =>
      node.measureLayout(
        root as never,
        (x, y, width, height) => resolve({x, y, width, height}),
        () => resolve(null),
      ),
    );
  }

  async moveTo(id: string, anchor: Anchor = CENTER, duration = 0.75) {
    const frame = await this.frame(id);
    if (!frame) {
      await this.run.pause(duration);
      return;
    }
    await this.glide(
      {x: frame.x + frame.width * anchor.x, y: frame.y + frame.height * anchor.y},
      duration,
    );
  }

  async glide(to: {x: number; y: number}, duration = 0.75) {
    this.at = to;
    Animated.timing(this.point, {
      toValue: to,
      duration: duration * 1000,
      easing: GLIDE,
      useNativeDriver: true,
    }).start();
    await this.run.pause(duration);
  }

  press() {
    Animated.timing(this.pressed, {toValue: 1, duration: 100, useNativeDriver: true}).start();
  }

  release() {
    Animated.timing(this.pressed, {toValue: 0, duration: 250, useNativeDriver: true}).start();
  }

  async click() {
    this.press();
    await this.run.pause(0.14);
    this.release();
    await this.run.pause(0.12);
  }

  /** Presses and holds, filling a ring around the tip, then lets go. */
  async hold(seconds: number) {
    this.press();
    this.holding.setValue(0);
    Animated.timing(this.holding, {
      toValue: 1,
      duration: seconds * 1000,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
    await this.run.pause(seconds);
    this.release();
    Animated.timing(this.holding, {toValue: 0, duration: 200, useNativeDriver: false}).start();
  }
}

/**
 * Plays `pass` over and over until the scene goes away (which cancels it),
 * calling `onFirstPass` once the first loop has finished.
 */
function useDemo(pass: (cursor: DemoCursor) => Promise<void>, onFirstPass: () => void) {
  const cursor = useMemo(() => new DemoCursor(), []);
  const latest = useRef({pass, onFirstPass});
  latest.current = {pass, onFirstPass};

  useEffect(() => {
    const run = cursor.run;
    let hasPlayed = false;
    (async () => {
      // Let the stage lay out before the first move is measured.
      try {
        await run.pause(0.05);
      } catch {
        return;
      }
      while (!run.cancelled) {
        try {
          await latest.current.pass(cursor);
        } catch {
          return;
        }
        if (!hasPlayed) {
          hasPlayed = true;
          latest.current.onFirstPass();
        }
      }
    })();
    return () => run.cancel();
  }, [cursor]);

  return cursor;
}

const CursorContext = createContext<DemoCursor | null>(null);

/** Names a control so the demo pointer can glide to it. */
function DemoTarget({
  id,
  style,
  children,
}: {
  id: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const cursor = useContext(CursorContext);
  return (
    <View
      collapsable={false}
      style={style}
      ref={node => {
        if (!cursor) {
          return;
        }
        if (node) {
          cursor.targets.set(id, node);
        } else {
          cursor.targets.delete(id);
        }
      }}>
      {children}
    </View>
  );
}

/**
 * The pointing hand that acts out each demo: a white glove with a dark
 * outline, the classic "click here" hand. Its position is the fingertip.
 */
const HAND_W = 26;
const HAND_H = (HAND_W * 28) / 24;
const TIP = {x: (8 / 24) * HAND_W, y: (1 / 28) * HAND_H};

function PointerHand() {
  return (
    <Svg width={HAND_W} height={HAND_H} viewBox="0 0 24 28">
      <Path
        d="M6,3 A2,2 0 0 1 10,3 V11.5 A2,2 0 0 1 14,11.5 V12.5 A2,2 0 0 1 18,12.5 V13.5 A2,2 0 0 1 22,13.5 V20 C22,24 19,27 15,27 H12 C9.5,27 8,26 6.5,24 L2.6,18.4 A1.9,1.9 0 0 1 5.6,16.2 L6,16.8 Z"
        fill="#FFFFFF"
        stroke="rgba(0,0,0,0.85)"
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      <Line x1={10} y1={11.5} x2={10} y2={15} stroke="rgba(0,0,0,0.6)" strokeWidth={1} strokeLinecap="round" />
      <Line x1={14} y1={12.5} x2={14} y2={15.5} stroke="rgba(0,0,0,0.6)" strokeWidth={1} strokeLinecap="round" />
      <Line x1={18} y1={13.5} x2={18} y2={16} stroke="rgba(0,0,0,0.6)" strokeWidth={1} strokeLinecap="round" />
    </Svg>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 2 * Math.PI * 18;

function DemoPointer({cursor, p}: {cursor: DemoCursor; p: Palette}) {
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pointer,
        {
          opacity: cursor.visible,
          transform: [{translateX: cursor.point.x}, {translateY: cursor.point.y}],
        },
      ]}>
      {/* The press, a soft disc that blooms under the tip. */}
      <Animated.View
        style={[
          styles.pressDisc,
          {
            backgroundColor: p.blush,
            opacity: cursor.pressed,
            transform: [
              {scale: cursor.pressed.interpolate({inputRange: [0, 1], outputRange: [0.3, 1]})},
            ],
          },
        ]}
      />
      {/* Touch and hold, a ring that fills around the tip. */}
      <Svg width={40} height={40} style={styles.holdRing}>
        <AnimatedCircle
          cx={20}
          cy={20}
          r={18}
          stroke={p.accent}
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${RING} ${RING}`}
          strokeDashoffset={cursor.holding.interpolate({inputRange: [0, 1], outputRange: [RING, 0]})}
          rotation={-90}
          origin="20, 20"
        />
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          left: -TIP.x,
          top: -TIP.y,
          transform: [
            {translateX: TIP.x - HAND_W / 2},
            {translateY: TIP.y - HAND_H / 2},
            {scale: cursor.pressed.interpolate({inputRange: [0, 1], outputRange: [1, 0.86]})},
            {translateX: HAND_W / 2 - TIP.x},
            {translateY: HAND_H / 2 - TIP.y},
          ],
        }}>
        <PointerHand />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The screen a demo plays on: the app's canvas, the scene laid out at the
 * stage's size, and the pointer over it.
 */
function DemoScreen({
  cursor,
  children,
}: {
  cursor: DemoCursor;
  children: (size: {width: number; height: number}) => React.ReactNode;
}) {
  const p = tutorialPalette(useColorScheme());
  const [size, setSize] = useState({width: 0, height: 0});
  return (
    <CursorContext.Provider value={cursor}>
      <View
        collapsable={false}
        ref={node => {
          cursor.root = node;
        }}
        style={[StyleSheet.absoluteFill, {backgroundColor: p.canvas}]}
        onLayout={e => {
          const {width, height} = e.nativeEvent.layout;
          setSize({width, height});
        }}>
        {size.width > 0 && children(size)}
        <DemoPointer cursor={cursor} p={p} />
      </View>
    </CursorContext.Provider>
  );
}

/** A blinking text caret. */
function Caret({color}: {color: string}) {
  const on = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(on, {toValue: 0, duration: 0, delay: 500, useNativeDriver: true}),
        Animated.timing(on, {toValue: 1, duration: 0, delay: 500, useNativeDriver: true}),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on]);
  return <Animated.View style={[styles.caret, {backgroundColor: color, opacity: on}]} />;
}

/** The shade laid over a demo's screen while a sheet or menu is up. */
function Dim({shown}: {shown: Animated.Value}) {
  return <Animated.View pointerEvents="none" style={[styles.dim, {opacity: shown}]} />;
}

/** A sheet that slides up over the demo, with its grabber. */
function Sheet({
  shown,
  height,
  p,
  children,
}: {
  shown: Animated.Value;
  height: number;
  p: Palette;
  children: React.ReactNode;
}) {
  return (
    <Animated.View
      style={[
        styles.sheet,
        {
          height,
          backgroundColor: p.raised,
          transform: [{translateY: shown.interpolate({inputRange: [0, 1], outputRange: [height + 30, 0]})}],
        },
      ]}>
      <View style={[styles.grabber, {backgroundColor: p.outlineStrong}]} />
      {children}
    </Animated.View>
  );
}

/** A switch that only ever changes when the demo flips it. */
function DemoSwitch({isOn, p}: {isOn: boolean; p: Palette}) {
  const on = useFlag(isOn);
  return (
    <View style={[styles.switchTrack, {backgroundColor: isOn ? p.accent : p.outlineStrong}]}>
      <Animated.View
        style={[
          styles.switchThumb,
          {transform: [{translateX: on.interpolate({inputRange: [0, 1], outputRange: [0, 18]})}]},
        ]}
      />
    </View>
  );
}

/** A store in the Stores list, drawn the way the real row draws it. */
function StoreCard({
  name,
  count,
  isShared = false,
  p,
}: {
  name: string;
  count: number;
  isShared?: boolean;
  p: Palette;
}) {
  return (
    <View style={[styles.storeCard, {backgroundColor: p.surface, borderColor: p.outline}]}>
      <StoreLogo storeName={name} size={44} />
      <Text style={[styles.storeName, {color: p.ink}]} numberOfLines={1}>
        {name}
      </Text>
      {isShared && (
        <Appear from="scale">
          <View style={[styles.sharedBadge, {backgroundColor: Colors.green + '2E'}]}>
            <Icon name="people" size={14} color={Colors.green} />
          </View>
        </Appear>
      )}
      {count > 0 && (
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>{count}</Text>
        </View>
      )}
    </View>
  );
}

/** The list screen's top bar: the store and what's left, with the gear. */
function ListNavBar({
  title,
  remaining,
  autoDelete = false,
  p,
}: {
  title: string;
  remaining: number;
  autoDelete?: boolean;
  p: Palette;
}) {
  return (
    <View style={styles.navBar}>
      <View style={styles.navSide}>
        <Icon
          name={autoDelete ? 'trash' : 'trash-outline'}
          size={19}
          color={autoDelete ? p.rust : p.inkSoft}
          style={{opacity: remaining > 0 ? 1 : 0}}
        />
      </View>
      <View style={styles.navTitle}>
        <Text style={[styles.navTitleText, {color: p.ink}]} numberOfLines={1}>
          {title}
        </Text>
        {remaining > 0 && (
          <Text style={[styles.navSubtitle, {color: p.inkSoft}]}>
            {remaining} reminder{remaining === 1 ? '' : 's'} remaining
          </Text>
        )}
      </View>
      <View style={[styles.navSide, styles.navRight]}>
        <Icon name="barcode-outline" size={19} color={p.accent} />
        <DemoTarget id="gear" style={styles.navButton}>
          <Icon name="settings-outline" size={19} color={p.accent} />
        </DemoTarget>
      </View>
    </View>
  );
}

/** An aisle heading in the list: its colored glyph, its name and its count. */
function CategoryHeader({category, count, p}: {category: Category; count: number; p: Palette}) {
  const colors = categoryColors(category, useColorScheme());
  return (
    <View style={styles.categoryHeader}>
      <View style={[styles.categoryGlyph, {backgroundColor: colors.tint}]}>
        <Icon name={colors.icon} size={13} color={colors.label} />
      </View>
      <Text style={[styles.categoryName, {color: p.ink}]}>{category}</Text>
      <View style={[styles.countBadge, styles.smallBadge]}>
        <Text style={[styles.countBadgeText, {fontSize: 11}]}>{count}</Text>
      </View>
      <View style={{flex: 1}} />
      <Icon name="chevron-down" size={14} color={p.inkSoft} />
    </View>
  );
}

/** One item in the list. */
function ItemRow({
  title,
  isOutOfStock = false,
  showsAutoDelete = false,
  isSorting = false,
  p,
}: {
  title: string;
  isOutOfStock?: boolean;
  showsAutoDelete?: boolean;
  isSorting?: boolean;
  p: Palette;
}) {
  return (
    <View style={[styles.itemRow, {backgroundColor: p.surface}]}>
      {showsAutoDelete && (
        <Appear from="scale">
          <Icon name="trash-outline" size={14} color={p.rust} />
        </Appear>
      )}
      <Icon
        name={isOutOfStock ? 'close-circle-outline' : 'square-outline'}
        size={24}
        color={isOutOfStock ? p.rust : p.ink}
      />
      <Text style={[styles.itemText, {color: p.ink}]} numberOfLines={1}>
        {title}
      </Text>
      <View style={{flex: 1}} />
      {isOutOfStock && (
        <Appear from="scale">
          <Text style={[styles.outTag, {color: p.rust, backgroundColor: p.rustWash}]}>
            Out of stock
          </Text>
        </Appear>
      )}
      {isSorting && (
        <Appear from="fade" style={styles.sorting}>
          <Icon name="sparkles" size={12} color={p.accent} />
          <Text style={[styles.sortingText, {color: p.accent}]}>Sorting</Text>
        </Appear>
      )}
    </View>
  );
}

type SceneProps = {onDone: () => void};

// ─── 01 · Add a store ─────────────────────────────────────────────────────────

const STORE_NAME = 'Whole Foods Market';
const TYPED_NAME = 'Whole Foods';

/**
 * + opens the menu, Add Store opens the search sheet, "Whole Foods" is typed
 * and added, and the store drops into the list.
 */
export function AddStoreScene({onDone}: SceneProps) {
  const p = tutorialPalette(useColorScheme());
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [isSheetOpen, setSheetOpen] = useState(false);
  const [isFieldFocused, setFieldFocused] = useState(false);
  const [query, setQuery] = useState('');
  const [isSearching, setSearching] = useState(false);
  const [showsResult, setShowsResult] = useState(false);
  const [isResultAdded, setResultAdded] = useState(false);
  const [isStoreAdded, setStoreAdded] = useState(false);

  const menu = useFlag(isMenuOpen);
  const sheet = useFlag(isSheetOpen, true);

  const cursor = useDemo(async c => {
    const pause = c.run.pause;
    setMenuOpen(false);
    setSheetOpen(false);
    setFieldFocused(false);
    setQuery('');
    setSearching(false);
    setShowsResult(false);
    setResultAdded(false);
    setStoreAdded(false);
    c.place(150, 250);

    await pause(0.5);
    c.show();
    await pause(0.3);

    await c.moveTo('fab');
    await c.click();
    setMenuOpen(true);
    await pause(0.6);

    await c.moveTo('menu.addStore', {x: 0.35, y: 0.5}, 0.55);
    await c.click();
    setMenuOpen(false);
    setSheetOpen(true);
    await pause(0.7);

    await c.moveTo('search', {x: 0.42, y: 0.55});
    await c.click();
    setFieldFocused(true);
    await pause(0.35);

    setSearching(true);
    for (let i = 1; i <= TYPED_NAME.length; i++) {
      setQuery(TYPED_NAME.slice(0, i));
      await pause(0.1);
    }
    await pause(0.45);
    setSearching(false);
    setShowsResult(true);
    await pause(0.6);

    await c.moveTo('result.add');
    await c.click();
    setResultAdded(true);
    await pause(0.5);

    setSheetOpen(false);
    await pause(0.35);
    setStoreAdded(true);
    await pause(0.2);
    await c.glide({x: c.at.x - 60, y: 205}, 0.6);
    await pause(2.2);

    c.hide();
    setStoreAdded(false);
    await pause(0.6);
  }, onDone);

  return (
    <DemoScreen cursor={cursor}>
      {() => (
        <>
          <View style={styles.screen}>
            <Text style={[styles.screenTitle, {color: p.ink}]}>Stores</Text>
            {isStoreAdded ? (
              <Appear from="scale">
                <StoreCard name={STORE_NAME} count={0} p={p} />
              </Appear>
            ) : (
              <View style={[styles.emptyCard, {borderColor: p.outlineStrong}]}>
                <Icon name="storefront-outline" size={18} color={p.inkMuted} />
                <Text style={[styles.emptyText, {color: p.inkMuted}]}>No stores yet</Text>
              </View>
            )}
          </View>

          {/* The + button, which turns into its menu. */}
          <Animated.View
            style={[
              styles.fabMenu,
              {
                opacity: menu,
                transform: [
                  {translateX: menu.interpolate({inputRange: [0, 1], outputRange: [90, 0]})},
                  {translateY: menu.interpolate({inputRange: [0, 1], outputRange: [80, 0]})},
                  {scale: menu.interpolate({inputRange: [0, 1], outputRange: [0.1, 1]})},
                ],
              },
            ]}>
            <DemoTarget id="menu.addStore">
              <FabMenuItem icon="cart-outline" title="Add Store" p={p} />
            </DemoTarget>
            <FabMenuItem icon="list-outline" title="Add Recipe" p={p} />
            <FabMenuItem icon="color-palette-outline" title="Colors" p={p} />
          </Animated.View>
          <Animated.View
            style={[
              styles.fabWrap,
              {
                opacity: menu.interpolate({inputRange: [0, 1], outputRange: [1, 0]}),
                transform: [{scale: menu.interpolate({inputRange: [0, 1], outputRange: [1, 0.5]})}],
              },
            ]}>
            <DemoTarget id="fab" style={[styles.fab, {backgroundColor: p.accent}]}>
              <Icon name="add" size={28} color={p.onAccent} />
            </DemoTarget>
          </Animated.View>

          <Dim shown={sheet} />
          <Sheet shown={sheet} height={340} p={p}>
            <Text style={[styles.sheetCancel, {color: p.accent}]}>Cancel</Text>
            <Text style={[styles.sheetTitle, {color: p.ink}]}>Add a store</Text>
            <DemoTarget id="search">
              <View style={[styles.searchField, {backgroundColor: p.inset}]}>
                <Icon name="search" size={16} color={p.inkSoft} />
                <View style={styles.searchText}>
                  {query.length > 0 && <Text style={[styles.searchQuery, {color: p.ink}]}>{query}</Text>}
                  {isFieldFocused && <Caret color={p.accent} />}
                  {query.length === 0 && (
                    <Text style={[styles.searchQuery, {color: p.inkMuted}]}>Store name</Text>
                  )}
                </View>
                {isSearching ? (
                  <ActivityIndicator size="small" color={p.accent} />
                ) : query.length > 0 ? (
                  <Icon name="close-circle" size={16} color={p.inkMuted} />
                ) : null}
              </View>
            </DemoTarget>
            {showsResult ? (
              <Appear from="above">
                <View style={[styles.resultRow, {backgroundColor: p.surface, borderColor: p.outline}]}>
                  <StoreLogo storeName={STORE_NAME} size={44} />
                  <View style={{flex: 1}}>
                    <Text style={[styles.resultName, {color: p.ink}]} numberOfLines={1}>
                      {STORE_NAME}
                    </Text>
                    <Text style={[styles.resultDetail, {color: p.inkSoft}]}>4 locations nearby</Text>
                    <View style={styles.resultNearest}>
                      <Icon name="location" size={10} color={p.accent} />
                      <Text style={[styles.resultDetail, {color: p.accent, fontSize: 12}]}>
                        Nearest: 0.8 mi
                      </Text>
                    </View>
                  </View>
                  <DemoTarget id="result.add">
                    <Icon
                      name={isResultAdded ? 'checkmark-circle' : 'add-circle'}
                      size={26}
                      color={isResultAdded ? p.sageInk : p.accent}
                    />
                  </DemoTarget>
                </View>
              </Appear>
            ) : query.length === 0 ? (
              <View style={styles.searchHint}>
                <View style={[styles.searchHintIcon, {backgroundColor: p.blush}]}>
                  <Icon name="search" size={24} color={p.accent} />
                </View>
                <Text style={[styles.searchHintTitle, {color: p.ink}]}>Search for nearby stores</Text>
                <Text style={[styles.searchHintText, {color: p.inkSoft}]}>
                  Type a store name to find locations near you.
                </Text>
              </View>
            ) : null}
          </Sheet>
        </>
      )}
    </DemoScreen>
  );
}

function FabMenuItem({icon, title, p}: {icon: IconName; title: string; p: Palette}) {
  return (
    <View style={[styles.fabMenuItem, {backgroundColor: p.raised, borderColor: p.outline}]}>
      <Icon name={icon} size={19} color={p.accent} />
      <Text style={[styles.fabMenuText, {color: p.ink}]}>{title}</Text>
    </View>
  );
}

// ─── 02 · Smart Category ──────────────────────────────────────────────────────

const GROCERIES: {name: string; category: Category}[] = [
  {name: 'Bananas', category: 'Produce'},
  {name: 'Whole Milk', category: 'Dairy'},
  {name: 'Sourdough bread', category: 'Bakery'},
];

/**
 * The store's list. Bananas, Whole Milk and Sourdough bread are typed in one
 * after another, and each is filed under its aisle a moment after it lands.
 */
export function SmartSortScene({onDone}: SceneProps) {
  const p = tutorialPalette(useColorScheme());
  const [sorted, setSorted] = useState<typeof GROCERIES>([]);
  const [pending, setPending] = useState<(typeof GROCERIES)[number] | null>(null);
  const [draft, setDraft] = useState('');
  const [isAdding, setAdding] = useState(false);

  const cursor = useDemo(async c => {
    const pause = c.run.pause;
    setSorted([]);
    setPending(null);
    setDraft('');
    setAdding(false);
    c.place(210, 330);

    await pause(0.5);
    c.show();
    await pause(0.2);

    await c.moveTo('addItem');
    await c.click();
    setAdding(true);
    // Out of the way of the words being typed.
    await c.glide({x: c.at.x + 90, y: c.at.y + 20}, 0.5);
    await pause(0.2);

    for (const grocery of GROCERIES) {
      for (let i = 1; i <= grocery.name.length; i++) {
        setDraft(grocery.name.slice(0, i));
        await pause(0.075);
      }
      await pause(0.35);
      setPending(grocery);
      setDraft('');
      await pause(1.0);
      setSorted(list => [...list, grocery]);
      setPending(null);
      await pause(0.8);
    }
    setAdding(false);
    await pause(2.4);

    c.hide();
    setSorted([]);
    await pause(0.7);
  }, onDone);

  // Aisles in the order their first item arrived.
  const categories: Category[] = [];
  sorted.forEach(g => {
    if (!categories.includes(g.category)) {
      categories.push(g.category);
    }
  });
  const isEmpty = sorted.length === 0 && pending === null && !isAdding;

  return (
    <DemoScreen cursor={cursor}>
      {() => (
        <View style={{flex: 1}}>
          <ListNavBar title="Whole Foods" remaining={sorted.length + (pending ? 1 : 0)} p={p} />
          {isEmpty ? (
            <Appear from="fade" style={styles.listEmpty}>
              <View style={[styles.listEmptyIcon, {backgroundColor: p.blush}]}>
                <Icon name="checkbox-outline" size={30} color={p.accent} />
              </View>
              <Text style={[styles.listEmptyTitle, {color: p.ink}]}>Nothing on the list</Text>
              <Text style={[styles.listEmptyText, {color: p.inkSoft}]}>
                Add what you need at Whole Foods and it will be waiting for you when you get there.
              </Text>
              <DemoTarget id="addItem" style={[styles.listEmptyButton, {backgroundColor: p.accent}]}>
                <Text style={styles.listEmptyButtonText}>Add an item</Text>
              </DemoTarget>
            </Appear>
          ) : (
            <BottomPinned>
              <View style={styles.list}>
                {categories.map(category => {
                  const items = sorted.filter(g => g.category === category);
                  return (
                    <View key={category} style={styles.listSection}>
                      <Appear from="fade">
                        <CategoryHeader category={category} count={items.length} p={p} />
                      </Appear>
                      {items.map(g => (
                        <Appear key={g.name} from="above">
                          <ItemRow title={g.name} p={p} />
                        </Appear>
                      ))}
                    </View>
                  );
                })}
                {pending && (
                  <Appear key={pending.name} from="scale">
                    <ItemRow title={pending.name} isSorting p={p} />
                  </Appear>
                )}
                {isAdding ? (
                  <View style={[styles.itemRow, {backgroundColor: p.surface}]}>
                    <Icon name="square-outline" size={24} color={p.inkMuted} />
                    <View style={styles.searchText}>
                      {draft.length > 0 && <Text style={[styles.itemText, {color: p.ink}]}>{draft}</Text>}
                      <Caret color={p.accent} />
                      {draft.length === 0 && (
                        <Text style={[styles.itemText, {color: p.inkMuted}]}>What do you need?</Text>
                      )}
                    </View>
                  </View>
                ) : (
                  <View style={[styles.addRow, {borderColor: p.blush}]}>
                    <Icon name="add" size={17} color={p.accent} />
                    <Text style={[styles.itemText, {color: p.accent}]}>Add item</Text>
                  </View>
                )}
              </View>
            </BottomPinned>
          )}
        </View>
      )}
    </DemoScreen>
  );
}

/**
 * Shows its content from the top while it fits, and pins it to the bottom
 * once it doesn't — a list that keeps its newest row in view the way the real
 * one scrolls to the add row.
 */
function BottomPinned({children}: {children: React.ReactNode}) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const overflow = Math.max(0, content - box);
  return (
    <View style={styles.pinned} onLayout={e => setBox(e.nativeEvent.layout.height)}>
      <View
        style={{transform: [{translateY: -overflow}]}}
        onLayout={e => setContent(e.nativeEvent.layout.height)}>
        {children}
      </View>
    </View>
  );
}

// ─── 03 · Nearby alerts ───────────────────────────────────────────────────────

/** The walk, in fractions of the map: up the diagonal street, then right
 *  along the main road to the store's door. */
const ROUTE = [
  {x: 0.05, y: 0.928},
  {x: 0.44, y: 0.52},
  {x: 0.575, y: 0.52},
];
const WALK_SECONDS = 4.2;

type Point = {x: number; y: number};

/** Cumulative distance along a polyline, as fractions of its length. */
function routeStops(points: Point[]) {
  const lengths = points.slice(1).map((pt, i) => Math.hypot(pt.x - points[i].x, pt.y - points[i].y));
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  const stops = [0];
  lengths.forEach(l => stops.push(stops[stops.length - 1] + l / total));
  return stops;
}

function pointAlong(points: Point[], stops: number[], f: number): Point {
  for (let i = 1; i < points.length; i++) {
    if (f <= stops[i]) {
      const t = (f - stops[i - 1]) / (stops[i] - stops[i - 1] || 1);
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    }
  }
  return points[points.length - 1];
}

/**
 * You walk the streets toward a saved store; the moment you cross into the
 * ring around it, the "You're near" notification drops in.
 */
export function NearbyScene({onDone}: SceneProps) {
  const p = tutorialPalette(useColorScheme());
  const [size, setSize] = useState({width: 0, height: 0});
  const [isInside, setInside] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const walker = useRef(new Animated.Value(0)).current;
  const ring = useFlag(isInside);

  const store = {x: size.width * 0.64, y: size.height * 0.52};
  const radius = Math.min(size.width, size.height) * 0.27;
  const points = ROUTE.map(pt => ({x: pt.x * size.width, y: pt.y * size.height}));
  const stops = routeStops(points);

  // How far along the route the walker first steps inside the ring.
  let entry = 1;
  for (let step = 0; step <= 200; step++) {
    const pt = pointAlong(points, stops, step / 200);
    if (Math.hypot(pt.x - store.x, pt.y - store.y) < radius) {
      entry = step / 200;
      break;
    }
  }

  const latest = useRef({entry});
  latest.current = {entry};

  // No pointer here; the scene plays its own film.
  useDemo(async c => {
    const pause = c.run.pause;
    progress.setValue(0);
    setInside(false);
    await pause(0.3);
    Animated.timing(walker, {toValue: 1, duration: 300, useNativeDriver: true}).start();
    await pause(0.6);

    const e = latest.current.entry;
    Animated.timing(progress, {
      toValue: 1,
      duration: WALK_SECONDS * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    await pause(WALK_SECONDS * e);
    setInside(true);
    await pause(WALK_SECONDS * (1 - e));
    await pause(2.6);

    setInside(false);
    Animated.timing(walker, {toValue: 0, duration: 400, useNativeDriver: true}).start();
    await pause(0.7);
  }, onDone);

  const ready = size.width > 0;
  const walkX = progress.interpolate({inputRange: stops, outputRange: points.map(pt => pt.x - 12)});
  const walkY = progress.interpolate({inputRange: stops, outputRange: points.map(pt => pt.y - 12)});

  return (
    <View
      style={[StyleSheet.absoluteFill, {backgroundColor: p.inset}]}
      onLayout={e => setSize({width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height})}>
      {ready && (
        <>
          {/* A few streets and a park — enough to read as a map. */}
          <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill}>
            <SvgRect
              x={size.width * 0.06}
              y={size.height * 0.1}
              width={size.width * 0.3}
              height={size.height * 0.34}
              rx={18}
              fill={p.sage}
            />
            {[0.52, 0.94].map(f => (
              <Line
                key={`h${f}`}
                x1={0}
                y1={size.height * f}
                x2={size.width}
                y2={size.height * f}
                stroke={p.surface}
                strokeWidth={13}
                strokeLinecap="round"
              />
            ))}
            {[0.44, 0.93].map(f => (
              <Line
                key={`v${f}`}
                x1={size.width * f}
                y1={0}
                x2={size.width * f}
                y2={size.height}
                stroke={p.surface}
                strokeWidth={13}
                strokeLinecap="round"
              />
            ))}
            <Line
              x1={0}
              y1={size.height * 0.98}
              x2={size.width * 0.44}
              y2={size.height * 0.52}
              stroke={p.surface}
              strokeWidth={13}
              strokeLinecap="round"
            />
          </Svg>

          {/* The area Allim watches around the store. */}
          <Animated.View
            style={{
              position: 'absolute',
              left: store.x - radius,
              top: store.y - radius,
              width: radius * 2,
              height: radius * 2,
              borderRadius: radius,
              borderWidth: 2,
              borderStyle: isInside ? 'solid' : 'dashed',
              borderColor: p.highlight,
              backgroundColor: p.highlightWash,
              transform: [{scale: ring.interpolate({inputRange: [0, 1], outputRange: [1, 1.06]})}],
            }}
          />

          {/* The way being walked. */}
          <Animated.View style={[StyleSheet.absoluteFill, {opacity: walker}]}>
            <Svg width={size.width} height={size.height}>
              <Polyline
                points={points.map(pt => `${pt.x},${pt.y}`).join(' ')}
                fill="none"
                stroke={p.accent}
                strokeOpacity={0.6}
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="1 8"
              />
            </Svg>
          </Animated.View>

          <View style={[styles.storePin, {left: store.x - 50, top: store.y - 13}]}>
            <View style={[styles.storePinDisc, {backgroundColor: p.accent}]}>
              <Icon name="storefront" size={19} color={p.onAccent} />
            </View>
            <Text style={[styles.storePinLabel, {color: p.ink, backgroundColor: p.raised}]}>
              Whole Foods
            </Text>
          </View>

          <Animated.View
            style={[
              styles.youDot,
              {
                backgroundColor: p.ink,
                borderColor: p.raised,
                opacity: walker,
                transform: [{translateX: walkX}, {translateY: walkY}],
              },
            ]}
          />

          {isInside && (
            <Appear from="above" style={styles.bannerWrap}>
              <View style={[styles.banner, {backgroundColor: p.raised}]}>
                <View style={[styles.bannerIcon, {backgroundColor: p.highlight}]}>
                  <Icon name="notifications" size={17} color={Colors.white} />
                </View>
                <View style={{flex: 1}}>
                  <Text style={[styles.bannerTitle, {color: p.ink}]}>You're near Whole Foods</Text>
                  <Text style={[styles.bannerDetail, {color: p.inkSoft}]} numberOfLines={1}>
                    3 items waiting: Bananas, Whole Milk…
                  </Text>
                </View>
                <Text style={[styles.bannerTime, {color: p.inkMuted}]}>now</Text>
              </View>
            </Appear>
          )}
        </>
      )}
    </View>
  );
}

// ─── 04 · Shortcuts ───────────────────────────────────────────────────────────

const MENU_ACTIONS: {title: string; icon: IconName}[] = [
  {title: 'Out of Stock', icon: 'close-circle-outline'},
  {title: 'Move to Store', icon: 'enter-outline'},
  {title: 'Add Photos', icon: 'images-outline'},
  {title: 'Add Quantity', icon: 'keypad-outline'},
  {title: 'Change Category', icon: 'pricetag-outline'},
];
const MENU_ROW = 42;

/**
 * Bananas is touched and held, its menu opens and it's marked out of stock;
 * then the gear opens the list's settings and Auto Delete is turned on.
 */
export function ShortcutsScene({onDone}: SceneProps) {
  const p = tutorialPalette(useColorScheme());
  const [pressing, setPressing] = useState<string | null>(null);
  const [heldItem, setHeldItem] = useState<string | null>(null);
  const [heldFrame, setHeldFrame] = useState<Rect | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [outOfStock, setOutOfStock] = useState<string[]>([]);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [autoDelete, setAutoDelete] = useState(false);

  const held = useFlag(heldItem !== null);
  const settings = useFlag(isSettingsOpen, true);

  const cursor = useDemo(async c => {
    const pause = c.run.pause;
    setPressing(null);
    setHeldItem(null);
    setHovered(null);
    setOutOfStock([]);
    setSettingsOpen(false);
    setAutoDelete(false);
    c.place(240, 330);

    await pause(0.5);
    c.show();
    await pause(0.2);

    setHeldFrame(await c.frame('row.Bananas'));
    await c.moveTo('row.Bananas', {x: 0.5, y: 0.55});
    setPressing('Bananas');
    await c.hold(0.7);
    setPressing(null);
    setHeldItem('Bananas');
    await pause(0.6);

    // Point out what's in the menu before picking from it.
    for (const title of ['Move to Store', 'Add Photos']) {
      await c.moveTo(`menu.${title}`, {x: 0.4, y: 0.5}, 0.4);
      setHovered(title);
      await pause(0.5);
    }
    await c.moveTo('menu.Out of Stock', {x: 0.4, y: 0.5}, 0.45);
    setHovered('Out of Stock');
    await c.click();
    setOutOfStock(['Bananas']);
    setHeldItem(null);
    setHovered(null);
    await pause(1.0);

    await c.moveTo('gear');
    await c.click();
    setSettingsOpen(true);
    await pause(0.8);

    await c.moveTo('toggle.autoDelete');
    await c.click();
    setAutoDelete(true);
    await pause(0.9);

    await c.moveTo('settings.done');
    await c.click();
    setSettingsOpen(false);
    await c.glide({x: 250, y: 360}, 0.6);
    await pause(1.6);

    c.hide();
    setOutOfStock([]);
    setAutoDelete(false);
    await pause(0.7);
  }, onDone);

  const row = (title: string) => (
    <DemoTarget id={`row.${title}`}>
      <View
        style={{
          opacity: heldItem === title ? 0 : 1,
          transform: [{scale: pressing === title ? 0.96 : 1}],
        }}>
        <ItemRow
          title={title}
          isOutOfStock={outOfStock.includes(title)}
          showsAutoDelete={autoDelete}
          p={p}
        />
      </View>
    </DemoTarget>
  );

  const menuHeight = MENU_ROW * MENU_ACTIONS.length + 4;

  return (
    <DemoScreen cursor={cursor}>
      {size => {
        // Like the system menu, rise when there isn't room below.
        const liftTop = heldFrame
          ? Math.min(heldFrame.y, size.height - heldFrame.height - 10 - menuHeight - 10)
          : 0;
        return (
          <>
            <View style={{flex: 1}}>
              <ListNavBar title="Whole Foods" remaining={3} autoDelete={autoDelete} p={p} />
              <View style={styles.list}>
                <CategoryHeader category="Produce" count={2} p={p} />
                {row('Bananas')}
                {row('Spinach')}
                <View style={{height: 4}} />
                <CategoryHeader category="Dairy" count={1} p={p} />
                {row('Whole Milk')}
              </View>
            </View>

            <Dim shown={held} />
            {heldItem !== null && heldFrame && (
              <Appear
                from="fade"
                style={[styles.lifted, {left: heldFrame.x, top: liftTop, width: heldFrame.width}]}>
                <View style={styles.liftedRow}>
                  <ItemRow
                    title={heldItem}
                    isOutOfStock={outOfStock.includes(heldItem)}
                    showsAutoDelete={autoDelete}
                    p={p}
                  />
                </View>
                <View style={[styles.contextMenu, {backgroundColor: p.raised}]}>
                  {MENU_ACTIONS.map((action, index) => (
                    <DemoTarget key={action.title} id={`menu.${action.title}`}>
                      <View
                        style={[
                          styles.contextRow,
                          hovered === action.title && {backgroundColor: p.inset},
                          index > 0 && {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.outline},
                        ]}>
                        <Text style={[styles.contextText, {color: p.ink}]}>{action.title}</Text>
                        <View style={{flex: 1}} />
                        {action.title === 'Move to Store' && (
                          <Icon name="chevron-forward" size={12} color={p.inkSoft} />
                        )}
                        <Icon name={action.icon} size={17} color={p.ink} />
                      </View>
                    </DemoTarget>
                  ))}
                </View>
              </Appear>
            )}

            <Dim shown={settings} />
            <Sheet shown={settings} height={310} p={p}>
              <View style={styles.settingsHeader}>
                <Text style={[styles.settingsTitle, {color: p.ink}]}>Settings</Text>
                <DemoTarget id="settings.done" style={styles.settingsDone}>
                  <Text style={[styles.settingsDoneText, {color: p.accent}]}>Done</Text>
                </DemoTarget>
              </View>
              <View style={[styles.settingsCard, {backgroundColor: p.surface}]}>
                <SettingsRow
                  p={p}
                  icon={autoDelete ? 'trash' : 'trash-outline'}
                  iconTint={autoDelete ? p.rust : undefined}
                  title="Auto Delete"
                  subtitle="Delete checked items automatically">
                  <DemoTarget id="toggle.autoDelete">
                    <DemoSwitch isOn={autoDelete} p={p} />
                  </DemoTarget>
                </SettingsRow>
                <SettingsRow p={p} divided icon="sparkles" title="Smart Category" subtitle="Sort new items into aisles">
                  <DemoSwitch isOn p={p} />
                </SettingsRow>
                <SettingsRow
                  p={p}
                  divided
                  icon="restaurant-outline"
                  title="Recipes"
                  subtitle="Add ingredients from a saved recipe">
                  <Icon name="chevron-forward" size={13} color={p.inkMuted} />
                </SettingsRow>
                <SettingsRow
                  p={p}
                  divided
                  icon="time-outline"
                  title="History"
                  subtitle="Checked-off items no longer in the list">
                  <Icon name="chevron-forward" size={13} color={p.inkMuted} />
                </SettingsRow>
              </View>
            </Sheet>
          </>
        );
      }}
    </DemoScreen>
  );
}

function SettingsRow({
  p,
  icon,
  iconTint,
  title,
  subtitle,
  divided,
  children,
}: {
  p: Palette;
  icon: IconName;
  iconTint?: string;
  title: string;
  subtitle: string;
  divided?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[
        styles.settingsRow,
        divided && {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.outline},
      ]}>
      <View style={[styles.settingsIcon, {backgroundColor: p.blush}]}>
        <Icon name={icon} size={15} color={iconTint ?? p.accent} />
      </View>
      <View style={{flex: 1}}>
        <Text style={[styles.settingsRowTitle, {color: p.ink}]}>{title}</Text>
        <Text style={[styles.settingsRowDetail, {color: p.inkSoft}]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {children}
    </View>
  );
}

// ─── 05 · Sharing ─────────────────────────────────────────────────────────────

const FAMILY = ['Sam', 'Mom'];
const SWIPE = 140;

/**
 * The store is swiped open and shared with two Family members, then one of
 * them adds an item and it shows up on your list straight away.
 */
export function ShareScene({onDone}: SceneProps) {
  const p = tutorialPalette(useColorScheme());
  const swipe = useRef(new Animated.Value(0)).current;
  const [isSwiped, setSwiped] = useState(false);
  const [isSheetOpen, setSheetOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [isShared, setShared] = useState(false);
  const [itemCount, setItemCount] = useState(3);
  const [showsLiveUpdate, setShowsLiveUpdate] = useState(false);

  const sheet = useFlag(isSheetOpen, true);

  const cursor = useDemo(async c => {
    const pause = c.run.pause;
    swipe.setValue(0);
    setSwiped(false);
    setSheetOpen(false);
    setSelected([]);
    setShared(false);
    setItemCount(3);
    setShowsLiveUpdate(false);
    c.place(170, 300);

    await pause(0.5);
    c.show();
    await pause(0.2);

    // Swipe the store to the left to reveal its actions.
    await c.moveTo('storeRow', {x: 0.8, y: 0.5});
    c.press();
    await pause(0.15);
    setSwiped(true);
    Animated.timing(swipe, {
      toValue: -SWIPE,
      duration: 600,
      easing: GLIDE,
      useNativeDriver: true,
    }).start();
    await c.glide({x: c.at.x - SWIPE, y: c.at.y}, 0.6);
    c.release();
    await pause(0.4);

    await c.moveTo('swipe.share', CENTER, 0.5);
    await c.click();
    setSheetOpen(true);
    Animated.spring(swipe, {toValue: 0, friction: 9, useNativeDriver: true}).start();
    await pause(0.8);
    setSwiped(false);

    for (const name of FAMILY) {
      await c.moveTo(`share.${name}`, {x: 0.92, y: 0.5}, 0.55);
      await c.click();
      setSelected(list => [...list, name]);
      await pause(0.3);
    }
    await pause(0.2);
    await c.moveTo('share.send');
    await c.click();
    setSheetOpen(false);
    setShared(true);
    await c.glide({x: 260, y: 230}, 0.6);
    c.hide();
    await pause(0.6);

    // Sam adds something from their phone; it lands here as it happens.
    setShowsLiveUpdate(true);
    setItemCount(4);
    await pause(2.8);

    setShowsLiveUpdate(false);
    setShared(false);
    setItemCount(3);
    await pause(0.7);
  }, onDone);

  return (
    <DemoScreen cursor={cursor}>
      {() => (
        <>
          <View style={styles.screen}>
            <Text style={[styles.screenTitle, {color: p.ink}]}>Stores</Text>
            <View>
              <View style={[styles.swipeActions, {opacity: isSwiped ? 1 : 0}]}>
                <DemoTarget id="swipe.share" style={[styles.swipeAction, {backgroundColor: p.accent}]}>
                  <Icon name="share-outline" size={19} color={Colors.white} />
                </DemoTarget>
                <View style={[styles.swipeAction, {backgroundColor: p.rust}]}>
                  <Icon name="trash-outline" size={19} color={Colors.white} />
                </View>
              </View>
              <DemoTarget id="storeRow">
                <Animated.View style={{transform: [{translateX: swipe}]}}>
                  <StoreCard name={STORE_NAME} count={itemCount} isShared={isShared} p={p} />
                </Animated.View>
              </DemoTarget>
            </View>
            <StoreCard name="Trader Joe's" count={2} p={p} />
          </View>

          {showsLiveUpdate && (
            <Appear from="below" style={styles.liveWrap}>
              <View style={[styles.banner, {backgroundColor: p.raised}]}>
                <ProfileAvatar name="Sam" size={34} />
                <View style={{flex: 1}}>
                  <Text style={[styles.bannerTitle, {color: p.ink}]}>Sam added Eggs</Text>
                  <Text style={[styles.bannerDetail, {color: p.inkSoft}]} numberOfLines={1}>
                    {STORE_NAME} · just now
                  </Text>
                </View>
                <Icon name="radio-outline" size={16} color={p.sageInk} />
              </View>
            </Appear>
          )}

          <Dim shown={sheet} />
          <Sheet shown={sheet} height={360} p={p}>
            <View style={styles.settingsHeader}>
              <Text style={[styles.sheetCancelInline, {color: p.accent}]}>Cancel</Text>
              <Text style={[styles.settingsTitle, {color: p.ink}]}>Share Store</Text>
              <DemoTarget id="share.send" style={styles.settingsDone}>
                <Text
                  style={[
                    styles.settingsDoneText,
                    {color: p.accent, opacity: selected.length ? 1 : 0.4},
                  ]}>
                  Share
                </Text>
              </DemoTarget>
            </View>
            <View style={styles.tabs}>
              <ShareTab p={p} icon="home" title="Family" selected />
              <ShareTab p={p} icon="people" title="Friends" />
            </View>
            <View style={[styles.segments, {backgroundColor: p.inset}]}>
              <View style={[styles.segment, {backgroundColor: p.accent}]}>
                <Icon name="pencil" size={11} color={p.onAccent} />
                <Text style={[styles.segmentText, {color: p.onAccent}]}>Can Edit</Text>
              </View>
              <View style={styles.segment}>
                <Icon name="eye-outline" size={11} color={p.inkSoft} />
                <Text style={[styles.segmentText, {color: p.inkSoft}]}>View Only</Text>
              </View>
            </View>
            <View style={[styles.recipients, {backgroundColor: p.surface, borderColor: p.outline}]}>
              <Recipient
                p={p}
                name="All Family"
                selected={selected.length === FAMILY.length}
                avatar={
                  <View style={[styles.familyAvatar, {backgroundColor: p.sage}]}>
                    <Icon name="home" size={17} color={p.sageInk} />
                  </View>
                }
              />
              {FAMILY.map(name => (
                <DemoTarget key={name} id={`share.${name}`}>
                  <Recipient
                    p={p}
                    divided
                    name={name}
                    selected={selected.includes(name)}
                    avatar={<ProfileAvatar name={name} size={40} />}
                  />
                </DemoTarget>
              ))}
            </View>
          </Sheet>
        </>
      )}
    </DemoScreen>
  );
}

function ShareTab({p, icon, title, selected = false}: {p: Palette; icon: IconName; title: string; selected?: boolean}) {
  const color = selected ? p.sageInk : p.inkSoft;
  return (
    <View style={[styles.tab, {backgroundColor: selected ? p.sage : p.inset}]}>
      <Icon name={icon} size={13} color={color} />
      <Text style={[styles.tabText, {color}]}>{title}</Text>
    </View>
  );
}

function Recipient({
  p,
  name,
  avatar,
  selected,
  divided,
}: {
  p: Palette;
  name: string;
  avatar: React.ReactNode;
  selected: boolean;
  divided?: boolean;
}) {
  return (
    <View
      style={[
        styles.recipient,
        divided && {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.outline},
      ]}>
      {avatar}
      <Text
        style={[
          styles.recipientName,
          {color: selected ? p.accent : p.ink, fontWeight: selected ? '600' : '500'},
        ]}
        numberOfLines={1}>
        {name}
      </Text>
      <View style={{flex: 1}} />
      <Icon
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={23}
        color={selected ? p.accent : p.outlineStrong}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipDot: {width: 8, height: 8, borderRadius: 4},
  chipText: {...TutorialType.text(14, '600')},

  pointer: {position: 'absolute', left: 0, top: 0, width: 0, height: 0},
  pressDisc: {position: 'absolute', left: -17, top: -17, width: 34, height: 34, borderRadius: 17},
  holdRing: {position: 'absolute', left: -20, top: -20},
  caret: {width: 2, height: 20, marginHorizontal: 1},
  dim: {...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.25)'},
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    elevation: 16,
  },
  grabber: {alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginTop: 7},

  switchTrack: {width: 46, height: 28, borderRadius: 14, padding: 2.5},
  switchThumb: {width: 23, height: 23, borderRadius: 12, backgroundColor: Colors.white, elevation: 2},

  screen: {flex: 1, paddingHorizontal: 18, gap: 12},
  screenTitle: {fontSize: 30, fontWeight: '700', marginTop: 20},
  emptyCard: {
    height: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  emptyText: {fontSize: 15, fontWeight: '600'},
  storeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    height: 72,
    borderRadius: 20,
    borderWidth: 1,
  },
  storeName: {flex: 1, fontSize: 17, fontWeight: '600'},
  sharedBadge: {width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center'},
  countBadge: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 7,
    backgroundColor: Colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBadge: {minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5},
  countBadgeText: {color: Colors.white, fontSize: 13, fontWeight: '700'},

  fabWrap: {position: 'absolute', right: 20, bottom: 20},
  fab: {width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', elevation: 6},
  fabMenu: {position: 'absolute', right: 20, bottom: 20, gap: 10},
  fabMenuItem: {
    width: 200,
    height: 54,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    elevation: 4,
  },
  fabMenuText: {fontSize: 16, fontWeight: '600'},

  sheetCancel: {fontSize: 17, marginTop: 16},
  sheetCancelInline: {fontSize: 16, position: 'absolute', left: 0},
  sheetTitle: {fontSize: 26, fontWeight: '700', marginTop: 8, marginBottom: 12},
  searchField: {
    height: 52,
    borderRadius: 26,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchText: {flex: 1, flexDirection: 'row', alignItems: 'center'},
  searchQuery: {fontSize: 17},
  searchHint: {alignItems: 'center', gap: 6, marginTop: 20},
  searchHintIcon: {width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center'},
  searchHintTitle: {fontSize: 19, fontWeight: '700'},
  searchHintText: {fontSize: 14, textAlign: 'center'},
  resultRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  resultName: {fontSize: 16, fontWeight: '600'},
  resultDetail: {fontSize: 13},
  resultNearest: {flexDirection: 'row', alignItems: 'center', gap: 4},

  navBar: {height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6},
  navSide: {width: 88, height: 44, justifyContent: 'center', paddingLeft: 10},
  navRight: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingLeft: 0},
  navButton: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  navTitle: {flex: 1, alignItems: 'center'},
  navTitleText: {fontSize: 17, fontWeight: '700'},
  navSubtitle: {fontSize: 12},
  categoryHeader: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4},
  categoryGlyph: {width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center'},
  categoryName: {fontSize: 19, fontWeight: '700'},
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 20,
  },
  itemText: {fontSize: 16, fontWeight: '600'},
  outTag: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  sorting: {flexDirection: 'row', alignItems: 'center', gap: 4},
  sortingText: {fontSize: 12, fontWeight: '700'},
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  list: {paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14, gap: 8},
  listSection: {gap: 8},
  pinned: {flex: 1, overflow: 'hidden'},
  listEmpty: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24, paddingBottom: 30},
  listEmptyIcon: {width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center'},
  listEmptyTitle: {fontSize: 21, fontWeight: '700'},
  listEmptyText: {fontSize: 14, lineHeight: 20, textAlign: 'center'},
  listEmptyButton: {height: 46, borderRadius: 23, paddingHorizontal: 24, justifyContent: 'center', marginTop: 4},
  listEmptyButtonText: {color: Colors.white, fontSize: 16, fontWeight: '700'},

  storePin: {position: 'absolute', width: 100, alignItems: 'center', gap: 4},
  storePinDisc: {width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center'},
  storePinLabel: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
  },
  youDot: {position: 'absolute', left: 0, top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 4, elevation: 4},
  bannerWrap: {position: 'absolute', top: 12, left: 12, right: 12},
  liveWrap: {position: 'absolute', bottom: 24, left: 18, right: 18},
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 20,
    elevation: 6,
  },
  bannerIcon: {width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  bannerTitle: {fontSize: 14, fontWeight: '700'},
  bannerDetail: {fontSize: 12},
  bannerTime: {fontSize: 11},

  lifted: {position: 'absolute', gap: 10},
  liftedRow: {elevation: 8, borderRadius: 20},
  contextMenu: {width: 240, borderRadius: 16, overflow: 'hidden', elevation: 12},
  contextRow: {height: MENU_ROW, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16},
  contextText: {fontSize: 15},

  settingsHeader: {
    marginTop: 14,
    marginBottom: 12,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsTitle: {fontSize: 17, fontWeight: '700'},
  settingsDone: {position: 'absolute', right: 0, paddingVertical: 6},
  settingsDoneText: {fontSize: 16, fontWeight: '700'},
  settingsCard: {borderRadius: 22},
  settingsRow: {height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14},
  settingsIcon: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  settingsRowTitle: {fontSize: 15, fontWeight: '600'},
  settingsRowDetail: {fontSize: 12},

  swipeActions: {position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row', gap: 8},
  swipeAction: {width: 62, height: 72, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
  tabs: {flexDirection: 'row', gap: 10},
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    borderRadius: 20,
  },
  tabText: {fontSize: 15, fontWeight: '700'},
  segments: {flexDirection: 'row', gap: 4, padding: 4, borderRadius: 20, marginTop: 12},
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 16,
  },
  segmentText: {fontSize: 13, fontWeight: '700'},
  recipients: {marginTop: 12, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1},
  recipient: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7},
  recipientName: {fontSize: 16},
  familyAvatar: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
});
