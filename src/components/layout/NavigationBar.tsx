'use client';

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import NavigationSection from './NavigationSection';
import {
  equipmentList,
  type Method,
  type CustomEquipment,
} from '@/lib/core/config';
import hapticsUtils from '@/lib/ui/haptics';
import { SettingsOptions } from '@/components/settings/Settings';
import {
  getBrewingNoteParams,
  isEspressoMethod,
  type BrewingParameter,
  getEquipmentName,
} from '@/lib/brewing/parameters';
import EquipmentBar from '@/components/equipment/EquipmentBar';
import GrindSizeInput from '@/components/ui/GrindSizeInput';
import {
  selectIsSyncing,
  useSyncStatusStore,
} from '@/lib/stores/syncStatusStore';
import LoadingSpinner from '@/components/ui/LoadingSpinner';
import {
  useScrollToSelected,
  useScrollBorder,
} from '@/lib/equipment/useScrollToSelected';
import { NavigationSettingsButton } from '@/components/layout/NavigationControls';
import { useGlassTabPill } from '@/components/layout/GlassTabPill';

import { Equal, ArrowLeft, ChevronsUpDown, RefreshCw } from 'lucide-react';

import { saveMainTabPreference } from '@/lib/navigation/navigationCache';
import {
  COFFEE_BEAN_VIEW_ORDER,
  deriveNavigationSettings,
} from '@/lib/navigation/navigationSettings';
import {
  ViewOption,
  VIEW_LABELS,
  SIMPLIFIED_VIEW_LABELS,
  VIEW_OPTIONS,
} from '@/components/coffee-bean/List/constants';

// 统一类型定义
type MainTabType = '冲煮' | '咖啡豆' | '笔记';
type BrewingStep = 'coffeeBean' | 'method' | 'brewing' | 'notes';

// 玻璃胶囊模式：滑块画在胶囊里，标签自己不画底
const GLASS_TAB_CLASS =
  'flex cursor-pointer items-center rounded-full px-3 py-1 text-xs font-medium tracking-widest whitespace-nowrap outline-none transition-[color,opacity] duration-100';

const TabButton = ({
  isActive,
  dataTab,
  glass = false,
  children,
  ...props
}: React.ComponentProps<'button'> & {
  isActive: boolean;
  dataTab: string;
  glass?: boolean;
}) => (
  <button
    type="button"
    {...props}
    aria-current={isActive ? 'page' : undefined}
    data-tab={dataTab}
    className={`${
      glass
        ? GLASS_TAB_CLASS
        : 'flex items-center rounded-sm pb-3 text-xs font-medium tracking-widest whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/50 focus-visible:ring-offset-4 focus-visible:ring-offset-neutral-50 md:pb-0 dark:focus-visible:ring-neutral-500/60 dark:focus-visible:ring-offset-neutral-900'
    } ${
      isActive
        ? 'text-neutral-800 dark:text-neutral-100'
        : 'cursor-pointer text-neutral-500 dark:text-neutral-400'
    }`}
  >
    <span className="relative inline-block">{children}</span>
  </button>
);

// 优化的EditableParameter组件 - 使用更简洁的逻辑和hooks
interface EditableParameterProps {
  value: string;
  onChange: (value: string) => void;
  unit: string;
  className?: string;
  prefix?: string;
  disabled?: boolean;
}

const EditableParameter: React.FC<EditableParameterProps> = ({
  value,
  onChange,
  unit,
  className = '',
  prefix = '',
  disabled = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [tempValue, setTempValue] = useState(value);

  useLayoutEffect(() => {
    if (!isEditing || !inputRef.current) return;

    const input = inputRef.current;
    input.focus({ preventScroll: true });

    const cursorPosition = input.value.length;
    input.setSelectionRange(cursorPosition, cursorPosition);
  }, [isEditing]);

  useEffect(() => {
    setTempValue(value);
  }, [value]);

  const handleSubmit = useCallback(() => {
    setIsEditing(false);
    if (tempValue !== value) onChange(tempValue);
  }, [tempValue, value, onChange]);

  const handleCancel = useCallback(() => {
    setTempValue(value);
    setIsEditing(false);
  }, [value]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') handleSubmit();
      else if (e.key === 'Escape') handleCancel();
    },
    [handleSubmit, handleCancel]
  );

  if (disabled) {
    return (
      <span className={`inline-flex items-center ${className}`}>
        {prefix && <span className="shrink-0">{prefix}</span>}
        <span className="whitespace-nowrap">{value}</span>
        {unit && <span className="ml-0.5 shrink-0">{unit}</span>}
      </span>
    );
  }

  // 计算输入框宽度：中文字符按2倍计算，英文字符按1倍计算
  const calculateInputSize = (str: string) => {
    let width = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str[i];
      // 检测中文字符（包括中文标点）
      if (/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/.test(char)) {
        width += 2;
      } else {
        width += 1;
      }
    }
    return Math.max(width || 1, 2);
  };

  return (
    <span
      className={`group relative inline-flex min-w-0 cursor-pointer items-center border-b border-dashed border-neutral-300 pb-0.5 dark:border-neutral-600 ${className}`}
      onClick={() => setIsEditing(true)}
    >
      {prefix && <span className="shrink-0">{prefix}</span>}
      {isEditing ? (
        <input
          ref={inputRef}
          type="text"
          value={tempValue}
          onChange={e => setTempValue(e.target.value)}
          onBlur={handleSubmit}
          onKeyDown={handleKeyDown}
          className="max-w-none min-w-0 bg-transparent text-center text-xs outline-hidden"
          size={calculateInputSize(tempValue)}
        />
      ) : (
        <span className="inline-flex items-center whitespace-nowrap">
          {value}
          {unit && <span className="ml-0.5 shrink-0">{unit}</span>}
        </span>
      )}
    </span>
  );
};

const getPwaBannerVisible = () => {
  if (typeof window === 'undefined') return false;
  return (window as any).__pwaInstallBannerVisible === true;
};

interface NavigationBarProps {
  activeMainTab: MainTabType;
  setActiveMainTab: (tab: MainTabType) => void;
  activeBrewingStep: BrewingStep;
  isTimerRunning: boolean;
  showComplete: boolean;
  selectedEquipment: string | null;
  selectedMethod: Method | null;
  handleParamChange: (type: BrewingParameter, value: string) => void;
  setShowHistory: (show: boolean) => void;
  onTitleDoubleClick: () => void;
  settings: SettingsOptions;
  hasCoffeeBeans?: boolean;
  alternativeHeader?: React.ReactNode;
  showAlternativeHeader?: boolean;
  currentBeanView?: ViewOption;
  showViewDropdown?: boolean;
  onToggleViewDropdown?: () => void;
  onBeanViewChange?: (view: ViewOption) => void;
  customEquipments?: CustomEquipment[];
  onEquipmentSelect?: (equipmentId: string) => void;
  onAddEquipment?: () => void;
  onEditEquipment?: (equipment: CustomEquipment) => void;
  onDeleteEquipment?: (equipment: CustomEquipment) => void;
  onShareEquipment?: (equipment: CustomEquipment) => void;
  onToggleEquipmentManagement?: () => void;
  onBackClick?: () => void;
  // 大屏幕宽度调整相关 props
  width?: number;
  isResizing?: boolean;
  isDesktopLayout?: boolean