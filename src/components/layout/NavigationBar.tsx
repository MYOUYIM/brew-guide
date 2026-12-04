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
sidebarCollapseControl?: React.ReactNode;
  sidebarControlVisibility?: 'reveal' | 'always';
  showDesktopBorder?: boolean;
}

// 意式咖啡相关工具函数 - 优化为更简洁的实现
// const espressoUtils = {
//     isEspresso: (method: { params?: { stages?: Array<{ pourType?: string; [key: string]: unknown }> } } | null) =>
//         method?.params?.stages?.some((stage) =>
//             ['extraction', 'beverage'].includes(stage.pourType || '')) || false,

//     getExtractionTime: (method: { params?: { stages?: Array<{ pourType?: string; time?: number; [key: string]: unknown }> } } | null) =>
//         method?.params?.stages?.find((stage) => stage.pourType === 'extraction')?.time || 0,

//     formatTime: (seconds: number) => `${seconds}`
// }

// 导航相关常量和工具
const NAVIGABLE_STEPS: Record<BrewingStep, BrewingStep | null> = {
  brewing: 'method',
  method: 'coffeeBean',
  coffeeBean: null,
  notes: 'brewing',
};

// 自定义Hook：处理导航逻辑
const useNavigation = (
  activeBrewingStep: BrewingStep,
  activeMainTab: MainTabType,
  hasCoffeeBeans?: boolean,
  showCoffeeBeanSelectionStep?: boolean
) => {
  const canGoBack = useCallback((): boolean => {
    // 如果当前在笔记页面，不显示返回按钮
    if (activeMainTab === '笔记') return false;

    // 如果当前在咖啡豆页面，不显示返回按钮
    if (activeMainTab === '咖啡豆') return false;

    // 只有在冲煮页面才考虑返回逻辑
    if (activeMainTab !== '冲煮') return false;

    // 咖啡豆步骤是第一步，不显示返回按钮
    if (activeBrewingStep === 'coffeeBean') return false;

    // 根据设置决定是否显示咖啡豆选择步骤
    const showBeanStep = showCoffeeBeanSelectionStep !== false;

    // 如果在方案步骤但没有咖啡豆或设置关闭，也是第一步，不显示返回按钮
    if (activeBrewingStep === 'method' && (!hasCoffeeBeans || !showBeanStep))
      return false;

    // 其他步骤检查是否有上一步
    return NAVIGABLE_STEPS[activeBrewingStep] !== null;
  }, [
    activeBrewingStep,
    activeMainTab,
    hasCoffeeBeans,
    showCoffeeBeanSelectionStep,
  ]);

  return { canGoBack };
};

const NavigationBar: React.FC<NavigationBarProps> = ({
  activeMainTab,
  setActiveMainTab,
  activeBrewingStep,
  isTimerRunning,
  showComplete,
  selectedEquipment,
  selectedMethod,
  handleParamChange,
  setShowHistory,
  onTitleDoubleClick,
  settings,
  hasCoffeeBeans,
  alternativeHeader,
  showAlternativeHeader = false,
  currentBeanView,
  showViewDropdown,
  onToggleViewDropdown,
  onBeanViewChange,
  customEquipments = [],
  onEquipmentSelect,
  onAddEquipment: _onAddEquipment,
  onEditEquipment: _onEditEquipment,
  onDeleteEquipment: _onDeleteEquipment,
  onShareEquipment: _onShareEquipment,
  onToggleEquipmentManagement,
  onBackClick,
  width,
  isResizing,
  isDesktopLayout = false,
  sidebarCollapseControl,
  sidebarControlVisibility: _sidebarControlVisibility = 'reveal',
  showDesktopBorder = true,
}) => {
  const reduceMotion = useReducedMotion();
  const animateNavigation = !isDesktopLayout && !reduceMotion;
  const glass = !isDesktopLayout;
  const { canGoBack } = useNavigation(
    activeBrewingStep,
    activeMainTab,
    hasCoffeeBeans,
    settings.showCoffeeBeanSelectionStep
  );

  const isSyncing = useSyncStatusStore(selectIsSyncing);

  const isDesktopBackLayout = Boolean(canGoBack() && onBackClick);
  const showDesktopTopTabs = !isDesktopBackLayout;
  const [isSidebarControlVisible, setIsSidebarControlVisible] = useState(false);
  const showSidebarCollapseControl =
    isDesktopLayout && Boolean(sidebarCollapseControl);

  const derivedNavigation = deriveNavigationSettings(
    settings.navigationSettings
  );
  const { visibleTabs, coffeeBeanViews, showCoffeeBeanMainTab } =
    derivedNavigation;
  const typedPinnedViews = derivedNavigation.pinnedViews;
  const availableViewsCount = derivedNavigation.enabledUnpinnedViews.length;

  // 判断当前视图是否被固定
  const isCurrentViewPinned =
    currentBeanView && typedPinnedViews.includes(currentBeanView);

  // 计算当前选中的 tab 标识（用于滚动定位）
  const getSelectedTabId = useCallback(() => {
    if (activeMainTab === '咖啡豆') {
      if (isCurrentViewPinned && currentBeanView) {
        return currentBeanView;
      }
      return 'bean-view-selector';
    }
    return activeMainTab;
  }, [activeMainTab, currentBeanView, isCurrentViewPinned]);

  // 计算 tab 数量
  const tabCount =
    (visibleTabs.brewing ? 1 : 0) +
    (showCoffeeBeanMainTab ? 1 : 0) +
    typedPinnedViews.length +
    (visibleTabs.notes ? 1 : 0);

  // 可滚动导航栏
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // 使用现有的滚动 hooks
  useScrollToSelected({
    selectedItem: getSelectedTabId(),
    containerRef: scrollContainerRef,
    itemCount: tabCount,
  });

  const { showLeftBorder, showRightBorder } = useScrollBorder({
    containerRef: scrollContainerRef,
    itemCount: tabCount,
  });

  // 获取第一个未被固定且允许显示的视图作为默认视图
  const getFirstAvailableView = useCallback(() => {
    const availableView = COFFEE_BEAN_VIEW_ORDER.find(view => {
      // 必须未被固定
      if (typedPinnedViews.includes(view)) return false;
      // 必须允许显示 (默认为 true)
      return coffeeBeanViews[view] !== false;
    });
    // 如果没有可用的，回退到库存视图
    return availableView || VIEW_OPTIONS.INVENTORY;
  }, [typedPinnedViews, coffeeBeanViews]);

  // 自动纠正当前视图：如果当前视图既未被固定，又被禁用，则切换到第一个可用视图
  useEffect(() => {
    // 1. 如果没有当前视图，但有可用视图，立即选择一个
    if (!currentBeanView && availableViewsCount > 0) {
      const nextView = getFirstAvailableView();
      onBeanViewChange?.(nextView);
      return;
    }

    if (!currentBeanView) return;

    const isPinned = typedPinnedViews.includes(currentBeanView);
    const isEnabled = coffeeBeanViews[currentBeanView] !== false;

    // 2. 如果当前视图既没被固定，也没被启用显示，且还有其他可用视图
    if (!isPinned && !isEnabled && availableViewsCount > 0) {
      const nextView = getFirstAvailableView();
      if (nextView !== currentBeanView) {
        onBeanViewChange?.(nextView);
      }
    }
  }, [
    currentBeanView,
    typedPinnedViews,
    coffeeBeanViews,
    availableViewsCount,
    getFirstAvailableView,
    onBeanViewChange,
  ]);

  // 处理当所有非固定视图都被禁用时，如果当前处于咖啡豆主标签页，需要跳转
  useEffect(() => {
    if (
      activeMainTab === '咖啡豆' &&
      !isCurrentViewPinned &&
      availableViewsCount === 0
    ) {
      // 优先跳转到第一个固定的视图
      if (typedPinnedViews.length > 0) {
        onBeanViewChange?.(typedPinnedViews[0]);
      } else {
        // 如果没有固定视图，跳转到其他可见的主标签页
        if (visibleTabs.brewing) {
          setActiveMainTab('冲煮');
        } else if (visibleTabs.notes) {
          setActiveMainTab('笔记');
        }
      }
    }
  }, [
    activeMainTab,
    isCurrentViewPinned,
    availableViewsCount,
    typedPinnedViews,
    visibleTabs,
    setActiveMainTab,
    onBeanViewChange,
  ]);

  // 记录最后一次选中的非固定视图
  const lastUnpinnedViewRef = useRef<ViewOption | null>(null);

  // 初始化或更新 lastUnpinnedViewRef
  useEffect(() => {
    // 如果当前视图未被固定且启用，更新记录
    if (
      currentBeanView &&
      !typedPinnedViews.includes(currentBeanView) &&
      coffeeBeanViews[currentBeanView] !== false
    ) {
      lastUnpinnedViewRef.current = currentBeanView;
    }
    // 如果 ref 为空（初始化），尝试设置一个默认值
    else if (!lastUnpinnedViewRef.current) {
      lastUnpinnedVi