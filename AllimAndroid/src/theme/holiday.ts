import {useEffect, useState} from 'react';
import {AccessibilityInfo} from 'react-native';

// iOS HolidaySeason (Theme/HolidaySnow.swift). Snow, snow piles, the snowman
// and the Santa hat show from December 1 through January 6, so a build shipped
// for the holidays quiets down by itself afterwards.
export function isHolidaySeason(date: Date = new Date()): boolean {
  const month = date.getMonth() + 1;
  return month === 12 || (month === 1 && date.getDate() <= 6);
}

/**
 * Whether the system's Remove animations (Reduce Motion) setting is on. With
 * it on there's no falling or settling snow and the snowman stands still — a
 * screen of drifting dots is exactly the motion that setting asks to remove.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (alive) {
        setReduce(value);
      }
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}
