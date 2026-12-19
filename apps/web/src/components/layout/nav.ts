import {
  Building2,
  Camera,
  BarChart3,
  BookOpenCheck,
  Bot,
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
  MessageCircleMore,
  PlayCircle,
  ReceiptText,
  ScanSearch,
  ScrollText,
  Settings,
  Sparkles,
  Sun,
  Tablet,
  TrendingUp,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/types';
import { tr } from '@/lib/i18n';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** shorter label for the phone tab bar */
  short?: string;
  /** key used for unread badges */
  badge?: 'tasks' | 'notifications';
  end?: boolean;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export const NAV: Record<Role, NavSection[]> = {
  ADMIN: [
    {
      items: [
        { to: '/admin', label: tr('Дашборд'), icon: Gauge, end: true },
        { to: '/admin/assistant', label: tr('ИИ-помощник'), short: tr('Помощник'), icon: Bot },
        { to: '/admin/ai-admin', label: tr('ИИ-администратор'), short: tr('ИИ-админ'), icon: MessageCircleMore },
      ],
    },
    {
      title: tr('Центр'),
      items: [
        { to: '/admin/students', label: tr('Ученики и семьи'), short: tr('Ученики'), icon: UsersRound },
        { to: '/admin/leads', label: tr('Заявки'), icon: Inbox },
        { to: '/admin/groups', label: tr('Группы'), icon: LayoutGrid },
        { to: '/admin/schedule', label: tr('Расписание'), icon: CalendarDays },
        { to: '/admin/mentors', label: tr('Менторы'), icon: GraduationCap },
        { to: '/admin/tasks', label: tr('Задачи и события'), icon: ListChecks, badge: 'tasks' },
        { to: '/admin/methodology', label: tr('Методика'), icon: BookOpenCheck },
        { to: '/admin/class', label: tr('Класс · планшеты'), short: tr('Класс'), icon: Tablet },
      ],
    },
    {
      title: tr('Деньги'),
      items: [
        { to: '/admin/finance', label: tr('Начисления и оплаты'), short: tr('Оплаты'), icon: CreditCard },
        { to: '/admin/contracts', label: tr('Договоры'), icon: FileSignature },
        { to: '/admin/payroll', label: tr('Зарплаты'), icon: Wallet },
        { to: '/admin/expenses', label: tr('Расходы'), icon: ReceiptText },
        { to: '/admin/money', label: tr('Куда уходят деньги'), short: tr('Контроль'), icon: ScanSearch },
        { to: '/admin/reports', label: tr('Отчёты'), icon: BarChart3 },
      ],
    },
    {
      title: tr('Система'),
      items: [
        { to: '/admin/branches', label: tr('Филиалы'), icon: Building2 },
        { to: '/admin/cameras', label: tr('Камеры'), icon: Camera },
        { to: '/admin/users', label: tr('Пользователи'), icon: UserCog },
        { to: '/admin/settings', label: tr('Настройки'), icon: Settings },
        { to: '/admin/audit', label: tr('Журнал аудита'), icon: ScrollText },
      ],
    },
  ],
  SUPER_ADMIN: [],
  BRANCH_ADMIN: [],
  MENTOR: [
    {
      items: [
        { to: '/mentor', label: tr('Сегодня'), icon: Sun, end: true },
        { to: '/mentor/lesson', label: tr('Урок'), icon: PlayCircle },
        { to: '/mentor/class', label: tr('Класс · планшеты'), short: tr('Класс'), icon: Tablet },
        { to: '/mentor/schedule', label: tr('Расписание'), icon: CalendarDays },
        { to: '/mentor/groups', label: tr('Мои группы'), short: tr('Группы'), icon: Users },
        { to: '/mentor/tasks', label: tr('Задачи'), icon: ClipboardList, badge: 'tasks' },
        { to: '/mentor/ask-ai', label: tr('Спросить ИИ'), short: tr('ИИ'), icon: Sparkles },
        { to: '/mentor/pay', label: tr('Мои начисления'), icon: Wallet },
      ],
    },
  ],
  PARENT: [
    {
      items: [
        { to: '/parent', label: tr('Мой ребёнок'), short: tr('Ребёнок'), icon: Sparkles, end: true },
        { to: '/parent/progress', label: tr('Прогресс'), icon: TrendingUp },
        { to: '/parent/schedule', label: tr('Расписание'), icon: CalendarDays },
        { to: '/parent/payments', label: tr('Оплата'), icon: FileText },
        { to: '/parent/ask-ai', label: tr('Спросить ИИ'), short: tr('ИИ'), icon: Bot },
      ],
    },
  ],
};

/** Bottom tab bar on phones: at most 5 items. */
export const MOBILE_TABS: Record<Role, string[]> = {
  ADMIN: ['/admin', '/admin/assistant', '/admin/students', '/admin/finance'],
  SUPER_ADMIN: ['/admin', '/admin/students', '/admin/groups', '/admin/finance'],
  BRANCH_ADMIN: ['/admin', '/admin/students', '/admin/groups', '/admin/finance'],
  MENTOR: ['/mentor', '/mentor/lesson', '/mentor/groups', '/mentor/tasks', '/mentor/ask-ai'],
  PARENT: ['/parent', '/parent/progress', '/parent/schedule', '/parent/payments', '/parent/ask-ai'],
};

NAV.SUPER_ADMIN = NAV.ADMIN;
NAV.BRANCH_ADMIN = NAV.ADMIN.filter((section) => section.title !== tr('Система'));
MOBILE_TABS.SUPER_ADMIN = MOBILE_TABS.ADMIN;
MOBILE_TABS.BRANCH_ADMIN = MOBILE_TABS.ADMIN;

export const allItems = (role: Role) => NAV[role].flatMap((s) => s.items);
