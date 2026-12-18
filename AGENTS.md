# AGENTS.md — Правила разработки проекта «Смета3D»

Все задачи, изменения кода, UI-компоненты и API-контракты в этом репозитории обязаны строго соответствовать следующим правилам:

## 1. Общие требования к проекту
- **Project**: «Смета3D» — инженерное веб-приложение для расчёта стоимости 3D-печати, просмотра `.stl` / `.3mf` моделей, CRM заказов, базы пресетов принтеров/филаментов и публичных смет.
- **Язык**: Весь UI, сообщения об ошибках, валидация, уведомления и экспорты (CSV/PDF и др.) — **строго на русском языке**.

## 2. Стек технологий
- **Frontend**: React 19, TypeScript (`strict: true`), Vite, Tailwind CSS, Zustand, чистый `three` (**БЕЗ** React Three Fiber / `@react-three/fiber` / `@react-three/drei`).
- **Backend**: Python 3.12+, FastAPI, SQLAlchemy 2.0 (async + `asyncpg`), Alembic, Pydantic v2, PostgreSQL 16.

## 3. UI-стиль (Zero AI-Slop)
- Строгий тёмный CAD / Linear стиль.
- Палитра:
  - Фон: `#0B0D10`
  - Панели: `#11141A`
  - Инпуты: `#161B22`
  - Рамки: `1px solid #232730`
  - Основной текст: `#E6EDF3`
  - Вторичный текст: `#8B949E`
  - Акцент: `#3B82F6`
  - Предупреждения / нависания: `#F59E0B` / `#EF4444`
- Типографика: шрифт `JetBrains Mono` с `font-variant-numeric: tabular-nums` для всех цифр, размеров, цен и телеметрии.
- **Запрещено**: декоративные градиенты, glassmorphism (`backdrop-blur`), большие скругления (`> 6px`) и эмодзи в интерфейсе.

## 4. Инженерные правила
- **Three.js**:
  - Всегда очищать WebGL-ресурсы (`geometry.dispose()`, `material.dispose()`, `renderer.dispose()`, отмена `requestAnimationFrame`) на unmount.
  - Использовать `ResizeObserver` для адаптации canvas и `touch-action: none` на контейнере вьювера.
- **iOS Safari & экспорт**:
  - При скачивании `Blob` (CSV/PDF) всегда делать `setTimeout(() => URL.revokeObjectURL(url), 1000)`.
  - Не смешивать `scroll-snap` с `requestAnimationFrame`.
- **Данные заказов**:
  - В каждом заказе хранить неизменяемый `calculation_snapshot` (`JSONB`).
## Notifications
After finishing any task or when blocked waiting for user input, ALWAYS run this shell command before your final message:
`curl -s -H "Title: Antigravity" -d "Готово: краткий итог в 3-5 слов" https://ntfy.sh/smeta3d-done-84921`