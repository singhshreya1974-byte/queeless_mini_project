import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

// Access token is kept strictly in JS memory (never localStorage/sessionStorage)
let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let onSessionLost: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function registerSessionLostHandler(cb: () => void) {
  onSessionLost = cb;
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: {
    'X-Requested-With': 'XMLHttpRequest',
  },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

async function performSilentRefresh(): Promise<string | null> {
  try {
    const res = await axios.post(`${API_BASE}/api/auth/refresh`, {}, { withCredentials: true });
    const token = res.data?.accessToken as string | undefined;
    if (token) {
      inMemoryAccessToken = token;
      return token;
    }
    return null;
  } catch {
    inMemoryAccessToken = null;
    if (onSessionLost) onSessionLost();
    return null;
  }
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetryableConfig | undefined;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !original.url?.includes('/api/auth/refresh') &&
      !original.url?.includes('/api/auth/patient/') &&
      !original.url?.includes('/api/auth/doctor/') &&
      !original.url?.includes('/api/auth/admin/')
    ) {
      original._retry = true;
      if (!refreshPromise) {
        refreshPromise = performSilentRefresh().finally(() => {
          refreshPromise = null;
        });
      }
      const nextToken = await refreshPromise;
      if (nextToken) {
        original.headers.Authorization = `Bearer ${nextToken}`;
        return api(original);
      }
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; error?: string } | undefined;
    if (err.response?.status === 429) {
      const retryAfter = err.response.headers['retry-after'];
      return `${data?.message || 'Too many requests'}${retryAfter ? ` (Retry after ${retryAfter}s)` : ''}`;
    }
    return data?.message || data?.error || err.message || fallback;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}
