import { tr } from '@/lib/i18n';

export type InventoryCategory = 'kit' | 'tablet' | 'computer' | 'spare' | 'furniture' | 'other';
export type InventoryCondition = 'ok' | 'repair' | 'broken' | 'written_off';
export type InventoryMoveKind = 'in' | 'out' | 'transfer' | 'repair' | 'fixed' | 'write_off' | 'report' | 'count';

export interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  code: string | null;
  branchId: string | null;
  branchName: string | null;
  groupId: string | null;
  groupName: string | null;
  quantity: number;
  minQuantity: number | null;
  condition: InventoryCondition;
  /** tiyn, admins only */
  price?: number | null;
  notes: string | null;
  updatedAt: string;
  low: boolean;
  openReports: number;
}

export interface InventoryMove {
  id: string;
  kind: InventoryMoveKind;
  quantity: number | null;
  comment: string | null;
  resolved: boolean;
  createdAt: string;
  userName: string | null;
  fromBranch: string | null;
  toBranch: string | null;
}

export interface InventoryReport {
  id: string;
  comment: string;
  createdAt: string;
  resolved: boolean;
  userName: string | null;
  itemId: string;
  itemName: string;
  itemCode: string | null;
  branchName: string | null;
}

export interface InventorySummary {
  lines: number;
  units: number;
  kitsOk: number;
  needRepair: number;
  low: number;
  value: number;
  openReports: number;
  coverage: { branchId: string; branch: string; kitsOk: number; biggestGroup: number; kitsNeeded: number }[];
}

export const CATEGORY_LABEL: Record<InventoryCategory, string> = {
  kit: tr('Наборы'),
  tablet: tr('Планшеты'),
  computer: tr('Компьютеры'),
  spare: tr('Запчасти и расходники'),
  furniture: tr('Мебель'),
  other: tr('Другое'),
};

export const CONDITION_LABEL: Record<InventoryCondition, string> = {
  ok: tr('Исправно'),
  repair: tr('Нужен ремонт'),
  broken: tr('Сломано'),
  written_off: tr('Списано'),
};

export const CONDITION_TONE: Record<InventoryCondition, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ok: 'success',
  repair: 'warning',
  broken: 'danger',
  written_off: 'neutral',
};

export const MOVE_LABEL: Record<InventoryMoveKind, string> = {
  in: tr('Поступление'),
  out: tr('Расход'),
  transfer: tr('Перемещение'),
  repair: tr('Отправлено в ремонт'),
  fixed: tr('Отремонтировано'),
  write_off: tr('Списание'),
  report: tr('Сообщение о поломке'),
  count: tr('Пересчёт'),
};

export const itemLabel = (i: { name: string; code: string | null }) => (i.code ? `${i.name} · ${i.code}` : i.name);
