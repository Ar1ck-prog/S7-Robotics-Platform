import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { getLang, intlLocale, KK_MONTHS, tr } from '@/lib/i18n';

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled';
export type ContractStatus = 'draft' | 'active' | 'terminated' | 'expired';
export type TariffType = 'monthly' | 'per_lesson' | 'package';
export type DiscountKind = 'percent' | 'amount';
export type RecalcReason = 'excused_absence' | 'center_cancel' | 'unexcused_absence' | 'mid_month' | 'transfer' | 'manual';
export type PaySchemeType = 'per_lesson' | 'per_student' | 'salary' | 'percent';
export type PayrollStatus = 'draft' | 'approved' | 'paid';

export interface InvoiceLine {
  label: string;
  formula?: string;
  amount: number;
}
export interface Breakdown {
  tariffName: string;
  tariffType: TariffType;
  tariffPrice: number;
  lessonsInPeriod: number;
  lessonsBilled: number;
  pricePerLesson: number;
  base: number;
  discount: { name: string; amount: number } | null;
  recalcTotal: number;
  lines: InvoiceLine[];
}

export interface Invoice {
  id: string;
  contractId: string;
  contractNumber: string;
  period: string;
  amount: number;
  paidAmount: number;
  dueDate: string;
  status: InvoiceStatus;
  breakdown: Breakdown;
  createdAt: string;
  studentId: string;
  studentName: string;
  parentId: string;
  parentName: string;
  parentPhone: string;
  branchId?: string | null;
  branchName?: string | null;
}
export interface InvoiceDetails extends Invoice {
  payments: { id: string; amount: number; method: string; paidAt: string; comment: string | null; createdByName: string | null; createdAt: string }[];
  recalcs: { id: string; reason: RecalcReason; amount: number; formula: string; comment: string | null; auto: boolean; createdAt: string }[];
  reminders: {
    id: string;
    remindAt: string;
    kind: 'auto' | 'overdue' | 'manual';
    status: 'pending' | 'sent' | 'cancelled';
    text: string | null;
    sentAt: string | null;
  }[];
}
export interface InvoiceSummary {
  billed: number;
  paid: number;
  debt: number;
  overdue: number;
}

export interface Tariff {
  id: string;
  name: string;
  courseId: string | null;
  courseName: string | null;
  type: TariffType;
  price: number;
  lessonsPerPeriod: number;
  description: string | null;
  isActive: boolean;
  contracts: number;
}
export interface Discount {
  id: string;
  name: string;
  kind: DiscountKind;
  value: number;
  reason: string;
  validTo: string | null;
  isActive: boolean;
  contracts: number;
}
export interface ContractTemplate {
  id: string;
  name: string;
  body: string;
  isDefault: boolean;
}
export interface Contract {
  id: string;
  number: string;
  status: ContractStatus;
  startDate: string;
  endDate: string | null;
  paymentDay: number | null;
  signedAt: string | null;
  terminatedAt: string | null;
  terminationReason: string | null;
  notes: string | null;
  hasScan: boolean;
  createdAt: string;
  parentId: string;
  parentName: string;
  parentPhone: string;
  studentId: string;
  studentName: string;
  tariffId: string;
  tariffName: string;
  tariffPrice: number;
  tariffType: TariffType;
  discountId: string | null;
  discountName: string | null;
  discountKind: DiscountKind | null;
  discountValue: number | null;
  groupId: string | null;
  groupName: string | null;
  templateId: string | null;
  debt: number;
}

export interface PayrollRow {
  id: string;
  mentorId: string;
  mentorName: string;
  period: string;
  lessons: number;
  students: number;
  revenue: number;
  base: number;
  bonus: number;
  deduction: number;
  total: number;
  breakdown: { scheme?: PaySchemeType; rate?: number; formula?: string };
  status: PayrollStatus;
  comment: string | null;
  approvedAt: string | null;
  paidAt: string | null;
}
export interface PayScheme {
  mentorId: string;
  mentorName: string;
  status: string;
  id: string | null;
  type: PaySchemeType | null;
  rate: number | null;
  comment: string | null;
}
export interface Expense {
  id: string;
  category: string;
  amount: number;
  date: string;
  comment: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface PublicSettings {
  'center.name': string;
  'center.requisites': { legalName: string; bin: string; bank: string; iban: string; kaspiPhone: string; address: string; phone: string };
  'payments.methods': string[];
  'payments.instructions': string;
}

/* ---------- labels ---------- */

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  unpaid: { label: tr('К оплате'), tone: 'info' },
  partial: { label: tr('Частично'), tone: 'warning' },
  paid: { label: tr('Оплачено'), tone: 'success' },
  overdue: { label: tr('Просрочено'), tone: 'danger' },
  cancelled: { label: tr('Отменено'), tone: 'neutral' },
};
export const CONTRACT_STATUS: Record<ContractStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'brand' }> = {
  draft: { label: tr('Черновик'), tone: 'neutral' },
  active: { label: tr('Действует'), tone: 'success' },
  terminated: { label: tr('Расторгнут'), tone: 'danger' },
  expired: { label: tr('Истёк'), tone: 'warning' },
};
export const TARIFF_TYPE: Record<TariffType, string> = { monthly: tr('Абонемент в месяц'), per_lesson: tr('За занятие'), package: tr('Пакет занятий') };
export const RECALC_REASON: Record<RecalcReason, string> = {
  excused_absence: tr('Пропуск по уважительной причине'),
  center_cancel: tr('Отмена занятия центром'),
  unexcused_absence: tr('Пропуск без причины'),
  mid_month: tr('Вход в середине месяца'),
  transfer: tr('Перевод между группами или тарифами'),
  manual: tr('Корректировка'),
};
export const PAY_SCHEME: Record<PaySchemeType, { label: string; unit: string }> = {
  per_lesson: { label: tr('За занятие'), unit: tr('₸ за занятие') },
  per_student: { label: tr('За ребёнка на занятии'), unit: tr('₸ за посещение') },
  salary: { label: tr('Оклад'), unit: tr('₸ в месяц') },
  percent: { label: tr('Процент от оплат групп'), unit: tr('% от начислений') },
};
export const PAYROLL_STATUS: Record<PayrollStatus, { label: string; tone: 'neutral' | 'brand' | 'success' }> = {
  draft: { label: tr('Черновик'), tone: 'neutral' },
  approved: { label: tr('Утверждено'), tone: 'brand' },
  paid: { label: tr('Выплачено'), tone: 'success' },
};

/* ---------- periods ---------- */

export const currentPeriod = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};
export function shiftPeriod(period: string, delta: number) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
export function monthLabel(period: string, withYear = true) {
  if (getLang() === 'kk') {
    const [y, m] = period.split('-').map(Number);
    const name = KK_MONTHS[m - 1];
    return name.charAt(0).toUpperCase() + name.slice(1) + (withYear ? ` ${y}` : '');
  }
  const s = new Intl.DateTimeFormat(intlLocale(), { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(`${period}T00:00:00Z`))
    .replace(tr(' г.'), '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function periodEnd(period: string) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/* ---------- queries ---------- */

export const useTariffs = () => useQuery({ queryKey: ['tariffs'], queryFn: () => api<Tariff[]>('/tariffs'), staleTime: 60_000 });
export const useDiscounts = () => useQuery({ queryKey: ['discounts'], queryFn: () => api<Discount[]>('/discounts'), staleTime: 60_000 });
export const useTemplates = () =>
  useQuery({ queryKey: ['contract-templates'], queryFn: () => api<ContractTemplate[]>('/contract-templates'), staleTime: 60_000 });
export const usePublicSettings = () =>
  useQuery({ queryKey: ['settings', 'public'], queryFn: () => api<PublicSettings>('/settings/public'), staleTime: 300_000 });
export const useInvoice = (id: string | null) => useQuery({ queryKey: ['invoice', id], queryFn: () => api<InvoiceDetails>(`/invoices/${id}`), enabled: !!id });
