'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import type { SortingState, Updater, VisibilityState } from '@tanstack/react-table';

export interface UseTableStorageStateOptions {
  storageKey: string;
  defaultPage?: number;
  defaultPageSize?: number;
  defaultSorting?: SortingState;
  validSortIds?: readonly string[];
  validHideableColumnIds?: readonly string[];
  debounceMs?: number;
}

interface PersistedTableState {
  page?: unknown;
  pageSize?: unknown;
  sorting?: unknown;
  columnVisibility?: unknown;
  search?: unknown;
}

function readPersistedState(
  storageKey: string,
  defaults: {
    page: number;
    pageSize: number;
    sorting: SortingState;
  },
  validSortIds?: readonly string[],
  validHideableColumnIds?: readonly string[]
): {
  page: number;
  pageSize: number;
  sorting: SortingState;
  columnVisibility: VisibilityState;
  search: string;
} | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTableState;
    if (!parsed || typeof parsed !== 'object') return null;

    const page =
      typeof parsed.page === 'number' && Number.isInteger(parsed.page) && parsed.page >= 1
        ? parsed.page
        : defaults.page;

    const pageSize =
      typeof parsed.pageSize === 'number' &&
      Number.isInteger(parsed.pageSize) &&
      parsed.pageSize >= 1 &&
      parsed.pageSize <= 100
        ? parsed.pageSize
        : defaults.pageSize;

    let sorting = defaults.sorting;
    if (Array.isArray(parsed.sorting)) {
      const valid = parsed.sorting.filter(
        (item): item is { id: string; desc: boolean } =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { id?: unknown }).id === 'string' &&
          typeof (item as { desc?: unknown }).desc === 'boolean' &&
          (!validSortIds || validSortIds.includes((item as { id: string }).id))
      );
      sorting = valid.length > 0 ? [valid[0]] : [];
    }

    const columnVisibility: VisibilityState = {};
    if (parsed.columnVisibility && typeof parsed.columnVisibility === 'object') {
      for (const [id, visible] of Object.entries(
        parsed.columnVisibility as Record<string, unknown>
      )) {
        if (
          visible === false &&
          (!validHideableColumnIds || validHideableColumnIds.includes(id))
        ) {
          columnVisibility[id] = false;
        }
      }
    }

    const search = typeof parsed.search === 'string' ? parsed.search : '';

    return { page, pageSize, sorting, columnVisibility, search };
  } catch {
    return null;
  }
}

export function useTableStorageState({
  storageKey,
  defaultPage = 1,
  defaultPageSize = 10,
  defaultSorting = [],
  validSortIds,
  validHideableColumnIds,
  debounceMs = 300,
}: UseTableStorageStateOptions) {
  const [page, setPageState] = useState(defaultPage);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);
  const [sorting, setSortingState] = useState<SortingState>(defaultSorting);
  const [columnVisibility, setColumnVisibilityState] = useState<VisibilityState>({});
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [hydrated, setHydrated] = useState(false);

  // Hydrate from localStorage before paint (avoids SSR mismatch and visual flash)
  useIsomorphicLayoutEffect(() => {
    const saved = readPersistedState(
      storageKey,
      { page: defaultPage, pageSize: defaultPageSize, sorting: defaultSorting },
      validSortIds,
      validHideableColumnIds
    );
    if (saved) {
      const trimmedSearch = saved.search.trim();
      setPageState(saved.page);
      setPageSizeState(saved.pageSize);
      setSortingState(saved.sorting);
      setColumnVisibilityState(saved.columnVisibility);
      setSearchInput(trimmedSearch);
      setDebouncedSearch(trimmedSearch);
    }
    setHydrated(true);
    // Only hydrate once per storageKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Debounce searchInput -> debouncedSearch (resetting page to 1 on change)
  useEffect(() => {
    if (!hydrated) return;
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;

    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPageState(1);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [hydrated, searchInput, debouncedSearch, debounceMs]);

  // Persist state changes to localStorage only after hydrated state has committed
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          page,
          pageSize,
          sorting,
          columnVisibility,
          search: debouncedSearch,
        })
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [hydrated, storageKey, page, pageSize, sorting, columnVisibility, debouncedSearch]);

  const setPage = useCallback((nextPage: number) => {
    setPageState(Math.max(1, nextPage));
  }, []);

  const setPageSize = useCallback((nextSize: number) => {
    setPageSizeState(nextSize);
    setPageState(1);
  }, []);

  const onSortingChange = useCallback((updater: Updater<SortingState>) => {
    setSortingState((prev) => (typeof updater === 'function' ? updater(prev) : updater));
    setPageState(1);
  }, []);

  const onColumnVisibilityChange = useCallback((updater: Updater<VisibilityState>) => {
    setColumnVisibilityState((prev) => (typeof updater === 'function' ? updater(prev) : updater));
  }, []);

  return {
    page,
    pageSize,
    sorting,
    columnVisibility,
    searchInput,
    debouncedSearch,
    setSearchInput,
    setPage,
    setPageSize,
    onSortingChange,
    onColumnVisibilityChange,
  };
}

