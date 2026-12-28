import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  DEFAULT_SECTION_LAYOUT,
  SECTION_LAYOUT_STORAGE_KEY,
  SectionLayoutId,
  parseSectionLayout,
} from './sectionLayout';

type SectionLayoutContextValue = {
  layout: SectionLayoutId;
  setLayout: (id: SectionLayoutId) => void;
  ready: boolean;
};

const SectionLayoutContext = createContext<SectionLayoutContextValue>({
  layout: DEFAULT_SECTION_LAYOUT,
  setLayout: () => undefined,
  ready: false,
});

function readNativeStore() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

async function loadSectionLayout(): Promise<SectionLayoutId> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(SECTION_LAYOUT_STORAGE_KEY)
        : await readNativeStore().getItemAsync(SECTION_LAYOUT_STORAGE_KEY);
    return parseSectionLayout(raw) ?? DEFAULT_SECTION_LAYOUT;
  } catch {
    /* ignore */
  }
  return DEFAULT_SECTION_LAYOUT;
}

async function persistSectionLayout(id: SectionLayoutId) {
  try {
    if (Platform.OS === 'web') {
      localStorage.setItem(SECTION_LAYOUT_STORAGE_KEY, id);
      return;
    }
    const SecureStore = readNativeStore();
    await SecureStore.setItemAsync(SECTION_LAYOUT_STORAGE_KEY, id, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    });
  } catch {
    /* ignore */
  }
}

export function SectionLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [layout, setLayoutState] = useState<SectionLayoutId>(
    DEFAULT_SECTION_LAYOUT,
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSectionLayout().then((id) => {
      if (cancelled) return;
      setLayoutState(id);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLayout = useCallback((id: SectionLayoutId) => {
    setLayoutState(id);
    void persistSectionLayout(id);
  }, []);

  const value = useMemo(
    () => ({ layout, setLayout, ready }),
    [layout, setLayout, ready],
  );

  return (
    <SectionLayoutContext.Provider value={value}>
      {children}
    </SectionLayoutContext.Provider>
  );
}

export function useSectionLayout() {
  return useContext(SectionLayoutContext);
}
