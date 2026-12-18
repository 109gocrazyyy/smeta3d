import type { LucideIcon } from 'lucide-react';

interface Props {
  title: string;
  description: string;
  icon: LucideIcon;
  meta?: string;
}

export function SectionStub({ title, description, icon: Icon, meta }: Props) {
  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center gap-2 px-4 py-3"
        style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}
      >
        <Icon size={16} style={{ color: 'var(--accent-primary)' }} />
        <h1 className="text-sm font-semibold uppercase tracking-wider">{title}</h1>
        {meta && (
          <span className="num ml-auto text-xs" style={{ color: 'var(--text-secondary)' }}>
            {meta}
          </span>
        )}
      </div>
      <div className="grid-bg flex flex-1 items-center justify-center p-4">
        <div className="panel max-w-sm px-4 py-3 text-center">
          <div className="num mb-1 text-xs" style={{ color: 'var(--status-warning)' }}>
            РАЗДЕЛ В РАЗРАБОТКЕ
          </div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </p>
        </div>
      </div>
    </div>
  );
}
