import { create } from 'zustand';
import { ContextMenuState, ModalState, RightPanelMode } from '../types/spotify';

export type GlassElevation = 'subtle' | 'elevated' | 'ultra';
export type GlassLegibility = 'standard' | 'high-contrast';

const GLASS_PREFS_KEY = 'verve-glass-prefs-v1';

interface SavedGlassPrefs {
  elevation?: GlassElevation;
  legibility?: GlassLegibility;
}

function loadGlassPrefs(): SavedGlassPrefs {
  try {
    const raw = localStorage.getItem(GLASS_PREFS_KEY);
    return raw ? (JSON.parse(raw) as SavedGlassPrefs) : {};
  } catch {
    return {};
  }
}

function saveGlassPrefs(prefs: SavedGlassPrefs): void {
  try {
    localStorage.setItem(GLASS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

const initialGlass = loadGlassPrefs();

export interface ToastMessage {
  id: number;
  text: string;
}

interface UIState {
  leftSidebarWidth: number;
  leftSidebarCollapsed: boolean;
  rightSidebarWidth: number;
  rightPanelMode: RightPanelMode;
  compactLibrary: boolean;
  explicitFilterEnabled: boolean;
  isFullscreen: boolean;
  activeHomeChip: string;
  activeDeviceName: string;
  glassElevation: GlassElevation;
  glassLegibility: GlassLegibility;
  contextMenu: ContextMenuState | null;
  modal: ModalState;
  toasts: ToastMessage[];

  setLeftSidebarWidth: (w: number) => void;
  toggleLeftSidebar: () => void;
  setRightSidebarWidth: (w: number) => void;
  setRightPanelMode: (mode: RightPanelMode) => void;
  toggleRightPanel: (mode: Exclude<RightPanelMode, null>) => void;
  setCompactLibrary: (v: boolean) => void;
  setExplicitFilterEnabled: (v: boolean) => void;
  setFullscreen: (v: boolean) => void;
  setActiveHomeChip: (chip: string) => void;
  setActiveDeviceName: (name: string) => void;
  setGlassElevation: (v: GlassElevation) => void;
  setGlassLegibility: (v: GlassLegibility) => void;
  openContextMenu: (cm: ContextMenuState) => void;
  closeContextMenu: () => void;
  openModal: (modal: ModalState) => void;
  closeModal: () => void;
  showToast: (text: string) => void;
}

let toastSeq = 1;

export const useUIStore = create<UIState>((set, get) => ({
  leftSidebarWidth: 320,
  leftSidebarCollapsed: false,
  rightSidebarWidth: 320,
  rightPanelMode: typeof window !== 'undefined' && window.innerWidth <= 767 ? null : 'npv',
  compactLibrary: false,
  explicitFilterEnabled: true,
  isFullscreen: false,
  activeHomeChip: 'All',
  activeDeviceName: 'This Web Browser (Demo Synth)',
  glassElevation: initialGlass.elevation || 'elevated',
  glassLegibility: initialGlass.legibility || 'standard',
  contextMenu: null,
  modal: null,
  toasts: [],

  setLeftSidebarWidth: (w) => {
    const clamped = Math.max(260, Math.min(440, w));
    document.documentElement.style.setProperty('--left-sidebar-width', `${clamped}px`);
    set({ leftSidebarWidth: clamped, leftSidebarCollapsed: false });
  },

  toggleLeftSidebar: () => {
    const next = !get().leftSidebarCollapsed;
    document.documentElement.style.setProperty('--left-sidebar-width', next ? '76px' : `${get().leftSidebarWidth}px`);
    set({ leftSidebarCollapsed: next });
  },

  setRightSidebarWidth: (w) => {
    const clamped = Math.max(280, Math.min(420, w));
    document.documentElement.style.setProperty('--right-sidebar-width', `${clamped}px`);
    set({ rightSidebarWidth: clamped });
  },

  setRightPanelMode: (mode) => set({ rightPanelMode: mode }),

  toggleRightPanel: (mode) => {
    set((s) => ({
      rightPanelMode: s.rightPanelMode === mode ? null : mode,
    }));
  },

  setCompactLibrary: (v) => set({ compactLibrary: v }),
  setExplicitFilterEnabled: (v) => set({ explicitFilterEnabled: v }),
  setFullscreen: (v) => set({ isFullscreen: v }),
  setActiveHomeChip: (chip) => set({ activeHomeChip: chip }),
  setActiveDeviceName: (name) => set({ activeDeviceName: name }),
  setGlassElevation: (v) => {
    saveGlassPrefs({ elevation: v, legibility: get().glassLegibility });
    set({ glassElevation: v });
  },
  setGlassLegibility: (v) => {
    saveGlassPrefs({ elevation: get().glassElevation, legibility: v });
    set({ glassLegibility: v });
  },
  openContextMenu: (cm) => set({ contextMenu: cm }),
  closeContextMenu: () => set({ contextMenu: null }),
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),

  showToast: (text) => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts, { id, text }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2800);
  },
}));
