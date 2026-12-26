import { StateStorage } from 'zustand/middleware';

export const SESSION_API_KEY_STORAGE_KEY = 'mini-eval-studio-session-apikey-v1';

export function readSessionApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(SESSION_API_KEY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeSessionApiKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      window.sessionStorage.removeItem(SESSION_API_KEY_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_API_KEY_STORAGE_KEY, trimmed);
    }
  } catch {
    // 忽略严格隐私模式下 sessionStorage 写入异常
  }
}

export function clearSessionApiKey(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_API_KEY_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (err instanceof Error) {
    return /quota|exceeded|storage.*full/i.test(err.message);
  }
  return false;
}

export interface ThrottledStorageController {
  storage: StateStorage;
  flush: () => void;
}

/**
 * 构建带 500ms 节流（首尾兼顾 + 页面卸载自动刷盘）、重复快照跳过以及 QuotaExceededError 捕获的 localStorage 适配器
 */
export function createThrottledLocalStorage(options: {
  throttleMs?: number;
  onWriteError?: (message: string) => void;
  onWriteSuccess?: () => void;
}): ThrottledStorageController {
  const throttleMs = options.throttleMs ?? 500;
  let lastWriteTime = 0;
  let lastSerializedValue: string | null = null;
  let pendingTimer: number | null = null;
  let pendingEntry: { name: string; value: string } | null = null;
  let hadWriteError = false;

  const commitWrite = (name: string, value: string) => {
    lastWriteTime = Date.now();
    lastSerializedValue = value;

    if (typeof window === 'undefined') return;

    try {
      window.localStorage.setItem(name, value);
      if (hadWriteError) {
        hadWriteError = false;
        options.onWriteSuccess?.();
      }
    } catch (err) {
      hadWriteError = true;
      if (isQuotaExceededError(err)) {
        options.onWriteError?.(
          '本地存储空间（localStorage 约 5MB 配额）已满，新增评测结果仅暂存在当前内存中，刷新页面将丢失未落盘进度。建议立即导出 CSV 报告，或精简数据集规模。'
        );
      } else {
        options.onWriteError?.(
          '浏览器本地存储写入受限（可能处于严格隐私拦截模式），当前评测数据仅保存在内存中。'
        );
      }
    }
  };

  const flush = () => {
    if (pendingTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (pendingEntry) {
      const { name, value } = pendingEntry;
      pendingEntry = null;
      commitWrite(name, value);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    });
  }

  const storage: StateStorage = {
    getItem: (name: string): string | null => {
      if (typeof window === 'undefined') return null;
      try {
        const val = window.localStorage.getItem(name);
        lastSerializedValue = val;
        return val;
      } catch {
        return null;
      }
    },
    setItem: (name: string, value: string): void => {
      if (typeof window === 'undefined') return;

      // 若待写入快照与最新已处理快照完全一致（例如仅修改了非持久化 UI 状态），直接跳过写入防止无意义序列化与循环触发
      const effectiveLatest = pendingEntry ? pendingEntry.value : lastSerializedValue;
      if (value === effectiveLatest) {
        return;
      }

      const now = Date.now();
      const elapsed = now - lastWriteTime;

      if (elapsed >= throttleMs && pendingTimer === null) {
        commitWrite(name, value);
      } else {
        pendingEntry = { name, value };
        if (pendingTimer === null) {
          const delay = Math.max(0, throttleMs - elapsed);
          pendingTimer = window.setTimeout(() => {
            pendingTimer = null;
            if (pendingEntry) {
              const { name: n, value: v } = pendingEntry;
              pendingEntry = null;
              commitWrite(n, v);
            }
          }, delay);
        }
      }
    },
    removeItem: (name: string): void => {
      if (pendingTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      pendingEntry = null;
      lastSerializedValue = null;
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.removeItem(name);
      } catch {
        // ignore
      }
    },
  };

  return { storage, flush };
}
