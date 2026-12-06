import {
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileSignature,
  FileText,
  Gauge,
  GraduationCap,
  Inbox,
  LayoutGrid,
  ListChecks,
  MessagesSquare,
  Palette,
  PlayCircle,
  ReceiptText,
  ScrollText,
  Settings,
  Sparkles,
  Sun,
  TrendingUp,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** key used for unread badges */
  badge?: 'chats' | 'tasks' | 'notifications';
  end?: boolean;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export const NAV: Record<Role, NavSection[]> = {
  ADMIN: [
    { items: [{ to: '/admin', label: 'Дашборд', icon: Gauge, end: true }] },
    {
      title: 'Центр',
      items: [
        { to: '/admin/students', label: 'Ученики и семьи', icon: UsersRound },
        { to: '/admin/leads', label: 'Заявки', icon: Inbox },
        { to: '/admin/groups', label: 'Группы', icon: LayoutGrid },
        { to: '/admin/schedule', label: 'Расписание', icon: CalendarDays },
        { to: '/admin/mentors', label: 'Менторы', icon: GraduationCap },
        { to: '/admin/tasks', label: 'Задачи менторам', icon: ListChecks, badge: 'tasks' },
        { to: '/admin/methodology', label: 'Методика', icon: BookOpenCheck },
        { to: '/admin/chats', label: 'Чаты', icon: MessagesSquare, badge: 'chats' },
      ],
    },
    {
      title: 'Деньги',
      items: [
        { to: '/admin/finance', label: 'Начисления и оплаты', icon: CreditCard },
        { to: '/admin/contracts', label: 'Договоры', icon: FileSignature },
        { to: '/admin/payroll', label: 'Зарплаты', icon: Wallet },
        { to: '/admin/expenses', label: 'Расходы', icon: ReceiptText },
        { to: '/admin/reports', label: 'Отчёты', icon: BarChart3 },
      ],
    },
    {
      title: 'Система',
      items: [
        { to: '/admin/users', label: 'Пользователи', icon: UserCog },
        { to: '/admin/settings', label: 'Настройки', icon: Settings },
        { to: '/admin/audit', label: 'Журнал аудита', icon: ScrollText },
        { to: '/admin/ui-kit', label: 'UI-kit', icon: Palette },
      ],
    },
  ],
  MENTOR: [
    {
      items: [
        { to: '/mentor', label: 'Сегодня', icon: Sun, end: true },
        { to: '/mentor/lesson', label: 'Урок', icon: PlayCircle },
        { to: '/mentor/schedule', label: 'Расписание', icon: CalendarDays },
        { to: '/mentor/groups', label: 'Мои группы', icon: Users },
        { to: '/mentor/tasks', label: 'Задачи', icon: ClipboardList, badge: 'tasks' },
        { to: '/mentor/chats', label: 'Чаты', icon: MessagesSquare, badge: 'chats' },
        { to: '/mentor/pay', label: 'Мои начисления', icon: Wallet },
      ],
    },
  ],
  PARENT: [
    {
      items: [
        { to: '/parent', label: 'Мой ребёнок', icon: Sparkles, end: true },
        { to: '/parent/progress', label: 'Прогресс', icon: TrendingUp },
        { to: '/parent/schedule', label: 'Расписание', icon: CalendarDays },
        { to: '/parent/payments', label: 'Оплата', icon: FileText },
        { to: '/parent/chats', label: 'Чаты', icon: MessagesSquare, badge: 'chats' },
      ],
    },
  ],
};

/** Bottom tab bar on phones: at most 5 items. */
export const MOBILE_TABS: Record<Role, string[]> = {
  ADMIN: ['/admin', '/admin/students', '/admin/groups', '/admin/finance'],
  MENTOR: ['/mentor', '/mentor/lesson', '/mentor/groups', '/mentor/tasks', '/mentor/chats'],
  PARENT: ['/parent', '/parent/progress', '/parent/schedule', '/parent/payments', '/parent/chats'],
};

export const allItems = (role: Role) => NAV[role].flatMap((s) => s.items);
