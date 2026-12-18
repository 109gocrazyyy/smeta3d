import { BarChart3, Box, ClipboardList, FileText } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { SectionStub } from '../components/layout/SectionStub';

export function OrdersPage() {
  return <SectionStub title="Заказы" icon={ClipboardList} description="CRM заказов: список, статусы и поиск. Наполнение — на Шаге 5." />;
}

export function PresetsPage() {
  return <SectionStub title="Пресеты" icon={Box} description="База принтеров и филаментов. Наполнение — на Шаге 5." />;
}

export function AnalyticsPage() {
  return <SectionStub title="Аналитика" icon={BarChart3} description="Выручка, прибыль и загрузка оборудования. Наполнение — на Шаге 5." />;
}

export function PublicQuotePage() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <div className="h-dvh" style={{ backgroundColor: 'var(--bg-base)' }}>
      <SectionStub title="Публичная смета" icon={FileText} meta={slug} description="Страница сметы для клиента. Наполнение — на Шаге 5." />
    </div>
  );
}
