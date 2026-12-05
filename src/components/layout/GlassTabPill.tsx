'use client';

/**
 * 顶部导航的玻璃胶囊：
 * - 滑块（indicator）只用 transform / opacity 动画，宽度仅在切换瞬间改一次
 * - 按下（点按/长按）放大滑块，松手回落；单个 spring 值驱动，连点不会叠加
 * - 左右拖动：滑块跟手，松手按「最近的标签 + 速度预判」切换，反向拖会跟手回位
 * - 开启系统「减少动态效果」时：不放大、不拖动、滑块直接跳到位，只保留状态切换
 * 点击仍由各标签自己的 onClick 处理，这里只负责拖动切换和按压反馈。
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type {
  CSSProperties,
  HTMLAttributes,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion';
import { useDrag } from '@use-gesture/react';

const PRESS_SCALE = 1.1;
const MIN_PRESS_MS = 90; // 点按也要让放大被看见
const SWIPE_PROJECTION_MS = 120; // 速度预判：按当前速度再滑多久
const CLICK_GUARD_MS = 80; // 拖动结束后短暂吞掉鼠标产生的 click
const SETTLE = { type: 'spring', stiffness: 520, damping: 40, mass: 0.8 } as const;

interface TabRect {
  id: string;
  left: number;
  width: number;
}

interface UseGlassTabPillOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  activeId: string;
  tabIds: string[];
  onSelect: (id: string) => void;
  enabled: boolean;
}

export function useGlassTabPill({
  containerRef,
  activeId,
  tabIds,
  onSelect,
  enabled,
}: UseGlassTabPillOptions) {
  const reduceMotion = useReducedMotion();
  const x = useMotionValue(0);
  const width = useMotionValue(0);
  const opacity = useMotionValue(0);
  const scale = useSpring(1, { stiffness: 600, damping: 32 });

  const latest = useRef({ activeId, tabIds, onSelect });
  useLayoutEffect(() => {
    latest.current = { activeId, tabIds, onSelect };
  });

  const controls = useRef<ReturnType<typeof animate> | null>(null);
  const target = useRef({ left: 0, width: 0 });
  const dragging = useRef(false);
  const dragStartX = useRef(0);
  const snapshot = useRef<TabRect[]>([]);
  const clickGuard = useRef(false);
  const guardTimer = useRef(0);
  const releaseTimer = useRef(0);
  const downAt = useRef(0);
  const stopPressListeners = useRef<(() => void) | null>(null);

  const measure = useCallback(
    (id: string): TabRect | null => {
      const container = containerRef.current;
      if (!container) return null;
      const el = Array.from(
        container.querySelectorAll<HTMLElement>('[data-tab]')
      ).find(node => node.dataset.tab === id);
      if (!el) return null;
      const c = container.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.width === 0) return null;
      // 用内容坐标（含 scrollLeft），滑块在滚动容器里跟着内容走
      return { id, left: r.left - c.left + container.scrollLeft, width: r.width };
    },
    [containerRef]
  );

  const placeAt = useCallback(
    (id: string, animated: boolean) => {
      const rect = measure(id);
      controls.current?.stop();
      if (!rect) {
        opacity.set(0);
        return;
      }
      target.current = { left: rect.left, width: rect.width };
      width.set(rect.width);
      if (!animated || reduceMotion || opacity.get() === 0) x.set(rect.left);
      else controls.current = animate(x, rect.left, SETTLE);
      opacity.set(1);
    },
    [measure, opacity, reduceMotion, width, x]
  );

  const tabKey = tabIds.join('|');

  // 选中项变化 / 开关变化：滑块移动到位
  useLayoutEffect(() => {
    if (!enabled || dragging.current) return;
    placeAt(activeId, true);
  }, [activeId, enabled, placeAt, tabKey]);

  // 标签宽度变化（字体加载、咖啡豆视图名称变化等）：直接对齐，不走动画
  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) return;
    const ro = new ResizeObserver(() => {
      if (dragging.current) return;
      const rect = measure(latest.current.activeId);
      if (!rect) return;
      const t = target.current;
      if (Math.abs(rect.left - t.left) < 0.5 && Math.abs(rect.width - t.width) < 0.5) {
        return;
      }
      placeAt(latest.current.activeId, false);
    });
    ro.observe(container);
    container
      .querySelectorAll<HTMLElement>('[data-tab]')
      .forEach(el => ro.observe(el));
    return () => ro.disconnect();
  }, [containerRef, enabled, measure, placeAt, tabKey, activeId]);

  // 按压反馈：一个 spring 值 + 一个释放计时器，连点只会重置，不会叠加
  const press = useCallback(() => {
    if (reduceMotion) return;
    window.clearTimeout(releaseTimer.current);
    downAt.current = performance.now();
    scale.set(PRESS_SCALE);
  }, [reduceMotion, scale]);

  const release = useCallback(() => {
    window.clearTimeout(releaseTimer.current);
    const wait = Math.max(0, MIN_PRESS_MS - (performance.now() - downAt.current));
    releaseTimer.current = window.setTimeout(() => scale.set(1), wait);
  }, [scale]);

  const handlePointerDownCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopPressListeners.current?.(); // 上一次没收尾的监听先清掉
    press();
    const stop = () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      stopPressListeners.current = null;
    };
    const end = () => {
      stop();
      release();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    stopPressListeners.current = stop;
  };

  const handleClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!clickGuard.current) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const bind = useDrag(
    ({ first, last, movement: [mx], velocity: [vx], direction: [dx], canceled, tap }) => {
      if (tap) return; // 点击交给标签自己的 onClick

      if (first) {
        controls.current?.stop();
        dragging.current = true;
        clickGuard.current = true;
        dragStartX.current = x.get();
        snapshot.current = latest.current.tabIds
          .map(id => measure(id))
          .filter((r): r is TabRect => r !== null);
      }

      const snap = snapshot.current;
      if (snap.length === 0) {
        if (last) dragging.current = false;
        return;
      }

      if (!last) {
        const min = snap[0].left;
        const max = snap[snap.length - 1].left;
        x.set(Math.min(max, Math.max(min, dragStartX.current + mx)));
        return;
      }

      dragging.current = false;
      window.clearTimeout(guardTimer.current);
      guardTimer.current = window.setTimeout(() => {
        clickGuard.current = false;
      }, CLICK_GUARD_MS);

      const current = latest.current.activeId;
      let targetId = current;
      if (!canceled) {
        const projected =
          x.get() + width.get() / 2 + dx * Math.min(vx, 1.5) * SWIPE_PROJECTION_MS;
        let best = Infinity;
        for (const t of snap) {
          const d = Math.abs(t.left + t.width / 2 - projected);
          if (d < best) {
            best = d;
            targetId = t.id;
          }
        }
      }

      if (targetId === current) {
        placeAt(current, true); // 没过线：跟手回位
        return;
      }
      latest.current.onSelect(targetId);
      // 父级没有真的切换时兜底回位
      requestAnimationFrame(() => {
        if (latest.current.activeId === current) placeAt(current, true);
      });
    },
    {
      axis: 'x',
      filterTaps: true,
      threshold: 6,
      pointer: { capture: false },
      enabled: enabled && !reduceMotion,
    }
  );

  useEffect(
    () => () => {
      stopPressListeners.current?.();
      window.clearTimeout(releaseTimer.current);
      window.clearTimeout(guardTimer.current);
      controls.current?.stop();
    },
    []
  );

  const containerProps: HTMLAttributes<HTMLDivElement> = enabled
    ? {
        ...bind(),
        onPointerDownCapture: handlePointerDownCapture,
        onClickCapture: handleClickCapture,
        style: {
          touchAction: 'pan-y', // 竖向滚动交给浏览器，横向归手势
          userSelect: 'none',
          WebkitUserSelect: 'none',
        } as CSSProperties,
      }
    : {};

  const indicator = (
    <motion.span
      aria-hidden="true"
      className="glass-indicator pointer-events-none absolute inset-y-0.5 left-0 -z-10 rounded-full"
      style={{ x, width, scale, opacity }}
    />
  );

  return { containerProps, indicator };
}