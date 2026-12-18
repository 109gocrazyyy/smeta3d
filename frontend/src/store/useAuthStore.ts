import { create } from 'zustand';
import { api, ApiError, clearToken, getToken, setToken, setUnauthorizedHandler } from '../lib/api';
import type { AuthResponse, UserRegisterRequest, UserResponse } from '../types/api';

interface AuthState {
  user: UserResponse | null;
  token: string | null;
  loading: boolean;
  /** true, когда начальная проверка токена завершена */
  ready: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: UserRegisterRequest) => Promise<void>;
  demoLogin: () => Promise<void>;
  logout: () => void;
  fetchMe: () => Promise<void>;
  clearError: () => void;
}

const message = (e: unknown): string =>
  e instanceof ApiError ? e.message : 'Не удалось выполнить запрос.';

export const useAuthStore = create<AuthState>((set, get) => {
  const accept = (res: AuthResponse) => {
    setToken(res.access_token);
    set({ token: res.access_token, user: res.user, loading: false, ready: true, error: null });
  };

  const run = async (fn: () => Promise<AuthResponse>) => {
    set({ loading: true, error: null });
    try {
      accept(await fn());
    } catch (e) {
      set({ loading: false, error: message(e) });
      throw e;
    }
  };

  return {
    user: null,
    token: getToken(),
    loading: false,
    ready: !getToken(),
    error: null,
    login: (email, password) => run(() => api.auth.login({ email, password })),
    register: (payload) => run(() => api.auth.register(payload)),
    demoLogin: () => run(() => api.auth.demo()),
    logout: () => {
      clearToken();
      set({ user: null, token: null, ready: true, error: null });
    },
    fetchMe: async () => {
      if (!get().token) {
        set({ ready: true });
        return;
      }
      try {
        const user = await api.auth.me();
        set({ user, ready: true });
      } catch {
        // 401 уже обработан обработчиком; при сетевой ошибке оставляем токен
        set({ ready: true });
      }
    },
    clearError: () => set({ error: null }),
  };
});

setUnauthorizedHandler(() => {
  useAuthStore.setState({ user: null, token: null, ready: true, error: 'Сессия истекла. Войдите снова.' });
});
