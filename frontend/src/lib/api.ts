import type {
  AnalyticsSummaryResponse,
  AuthResponse,
  FilamentPresetCreate,
  FilamentPresetResponse,
  FilamentPresetUpdate,
  HealthV1Response,
  OrderCreateRequest,
  OrderListParams,
  OrderResponse,
  OrderStatus,
  OrderUpdateRequest,
  PrinterPresetCreate,
  PrinterPresetResponse,
  PrinterPresetUpdate,
  PublicQuoteConfirmRequest,
  PublicQuoteResponse,
  PublicStatsResponse,
  QuoteCalculateRequest,
  QuoteCalculateResponse,
  SeedDefaultPresetsResponse,
  UserLoginRequest,
  UserRegisterRequest,
  UserResponse,
} from '../types/api';

export const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
export const API_BASE = API_ORIGIN ? `${API_ORIGIN}/api/v1` : '/api/v1';
export const API_DOCS_URL = API_ORIGIN ? `${API_ORIGIN}/docs` : '/docs';
export const TOKEN_KEY = 'smeta3d_token';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string): void => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = (): void => localStorage.removeItem(TOKEN_KEY);

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function extractDetail(data: unknown, fallback: string): string {
  if (data && typeof data === 'object' && 'detail' in data) {
    const d = (data as { detail: unknown }).detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d.length > 0) {
      const first = d[0] as { msg?: string };
      if (first?.msg) return first.msg;
    }
  }
  return fallback;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, auth = true } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Сервер недоступен. Проверьте соединение.');
  }

  if (response.status === 204) return undefined as T;

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && token && auth) {
      clearToken();
      unauthorizedHandler?.();
    }
    const fallback =
      response.status === 401 ? 'Сессия истекла. Войдите снова.' : `Ошибка запроса (${response.status}).`;
    throw new ApiError(response.status, extractDetail(data, fallback));
  }
  return data as T;
}

export const api = {
  auth: {
    login: (body: UserLoginRequest) =>
      request<AuthResponse>('/auth/login', { method: 'POST', body, auth: false }),
    register: (body: UserRegisterRequest) =>
      request<AuthResponse>('/auth/register', { method: 'POST', body, auth: false }),
    demo: () => request<AuthResponse>('/auth/demo', { method: 'POST', auth: false }),
    me: () => request<UserResponse>('/auth/me'),
  },
  presets: {
    printers: () => request<PrinterPresetResponse[]>('/presets/printers'),
    createPrinter: (body: PrinterPresetCreate) =>
      request<PrinterPresetResponse>('/presets/printers', { method: 'POST', body }),
    updatePrinter: (id: string, body: PrinterPresetUpdate) =>
      request<PrinterPresetResponse>(`/presets/printers/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    deletePrinter: (id: string) =>
      request<void>(`/presets/printers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    filaments: () => request<FilamentPresetResponse[]>('/presets/filaments'),
    createFilament: (body: FilamentPresetCreate) =>
      request<FilamentPresetResponse>('/presets/filaments', { method: 'POST', body }),
    updateFilament: (id: string, body: FilamentPresetUpdate) =>
      request<FilamentPresetResponse>(`/presets/filaments/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    deleteFilament: (id: string) =>
      request<void>(`/presets/filaments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    seedDefaults: () =>
      request<SeedDefaultPresetsResponse>('/presets/seed-defaults', { method: 'POST' }),
  },
  quotes: {
    calculate: (body: QuoteCalculateRequest, signal?: AbortSignal) =>
      request<QuoteCalculateResponse>('/quotes/calculate', { method: 'POST', body, signal }),
    publicBySlug: (slug: string, signal?: AbortSignal) =>
      request<PublicQuoteResponse>(`/quotes/public/${encodeURIComponent(slug)}`, { auth: false, signal }),
    confirmPublic: (slug: string, body: PublicQuoteConfirmRequest = {}) =>
      request<PublicQuoteResponse>(`/quotes/public/${encodeURIComponent(slug)}/confirm`, {
        method: 'POST',
        body,
        auth: false,
      }),
  },
  orders: {
    list: (params?: OrderListParams, signal?: AbortSignal) => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.search?.trim()) qs.set('search', params.search.trim());
      const query = qs.toString();
      return request<OrderResponse[]>(`/orders${query ? `?${query}` : ''}`, { signal });
    },
    get: (id: string) => request<OrderResponse>(`/orders/${encodeURIComponent(id)}`),
    create: (body: OrderCreateRequest) => request<OrderResponse>('/orders', { method: 'POST', body }),
    uploadModel: (id: string, file: File) => {
      const form = new FormData();
      form.append('file', file);
      return request<OrderResponse>(`/orders/${encodeURIComponent(id)}/model`, {
        method: 'POST',
        body: form,
      });
    },
    update: (id: string, body: OrderUpdateRequest) =>
      request<OrderResponse>(`/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    updateStatus: (id: string, status: OrderStatus) =>
      request<OrderResponse>(`/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }),
    delete: (id: string) =>
      request<void>(`/orders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
  analytics: {
    summary: (signal?: AbortSignal) => request<AnalyticsSummaryResponse>('/analytics/summary', { signal }),
  },
  public: {
    health: (signal?: AbortSignal) => request<HealthV1Response>('/health', { auth: false, signal }),
    stats: (signal?: AbortSignal) => request<PublicStatsResponse>('/public/stats', { auth: false, signal }),
  },
};
