import { BarChart3, CreditCard, ReceiptText, Wallet } from 'lucide-react';
import * as React from 'react';
import { useSearchParams } from 'react-router';
import { Card } from '@/components/ui/surface';
import FinancePage from './FinancePage';
import PayrollPage from './PayrollPage';
import ExpensesPage from './ExpensesPage';
import ReportsPage from './ReportsPage';
import { tr } from '@/lib/i18n';

type Section = 'finance' | 'payroll' | 'expenses' | 'reports';
const tabs: { id: Section; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'finance', label: tr('Начисления и оплаты'), icon: CreditCard },
  { id: 'payroll', label: tr('Зарплаты'), icon: Wallet },
  { id: 'expenses', label: tr('Расходы'), icon: ReceiptText },
  { id: 'reports', label: tr('Отчёты'), icon: BarChart3 },
];

/** Unified finance workspace. Legacy URLs remain available for bookmarks and integrations. */
export default function MoneyPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('section') as Section | null;
  const section: Section = tabs.some((tab) => tab.id === raw) ? raw! : 'finance';
  const select = (id: Section) => {
    const next = new URLSearchParams(params);
    next.set('section', id);
    setParams(next, { replace: true });
  };
  return (
    <div>
      <Card className="mb-5 flex flex-wrap gap-2 p-2" role="tablist" aria-label={tr('Разделы денег')}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => select(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${active ? 'bg-primary text-white shadow-sm' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}
            >
              <Icon className="size-4" />
              {tab.label}
            </button>
          );
        })}
      </Card>
      {section === 'finance' && <FinancePage />}
      {section === 'payroll' && <PayrollPage />}
      {section === 'expenses' && <ExpensesPage />}
      {section === 'reports' && <ReportsPage />}
    </div>
  );
}
