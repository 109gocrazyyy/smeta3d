import { Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';

interface LandingNavbarProps {
  isAuthenticated: boolean;
  demoBusy: boolean;
  onDemoStudio: () => void;
}

export function LandingNavbar({ isAuthenticated, demoBusy, onDemoStudio }: LandingNavbarProps) {
  return (
    <header
      className="fixed inset-x-0 top-0 z-50 border-b border-white/[0.08] bg-black/70 backdrop-blur-xl"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Слева: логотип Смета3D + бейдж v2.0 */}
        <Link
          to="/"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="group flex shrink-0 items-center gap-2.5 text-[#F5F5F7] no-underline"
        >
          <span
            className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-white/[0.12] bg-white/[0.05] transition-colors group-hover:border-white/[0.22]"
            aria-hidden="true"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 1.5L13.75 4.75V11.25L8 14.5L2.25 11.25V4.75L8 1.5Z"
                stroke="#F5F5F7"
                strokeWidth="1.25"
                strokeLinejoin="round"
              />
              <path
                d="M8 8.2L13.5 5M8 8.2L2.5 5M8 8.2V14.2"
                stroke="#3B82F6"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#F5F5F7]">
            Смета3D
          </span>
          <span className="num rounded-full border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#86868B]">
            v2.0
          </span>
        </Link>

        {/* По центру: чистая навигация */}
        <nav
          className="hidden items-center gap-1 md:flex"
          aria-label="Основная навигация"
        >
          <a
            href="#showcase"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            Витрина
          </a>
          <a
            href="#features"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            Возможности
          </a>
          <Link
            to="/calculator"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            Калькулятор
          </Link>
          <Link
            to="/orders"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            CRM
          </Link>
          <Link
            to="/presets"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            Пресеты
          </Link>
          <Link
            to="/analytics"
            className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:bg-white/[0.06] hover:text-[#F5F5F7]"
          >
            Аналитика
          </Link>
        </nav>

        {/* Справа: Войти + контрастная pill-кнопка Демо-студия */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Link
            to={isAuthenticated ? '/calculator' : '/login'}
            className="rounded-full px-2.5 py-1.5 text-[13px] font-medium text-[#86868B] transition-colors hover:text-[#F5F5F7]"
          >
            {isAuthenticated ? 'Кабинет' : 'Войти'}
          </Link>
          <button
            type="button"
            disabled={demoBusy}
            onClick={onDemoStudio}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#F5F5F7] px-3.5 text-[12px] font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:px-4 sm:text-[13px]"
          >
            {demoBusy && <Loader2 size={13} className="animate-spin" />}
            <span>Демо-студия</span>
          </button>
        </div>
      </div>
    </header>
  );
}
