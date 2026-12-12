import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Inbox, Languages, LogOut, Moon, PlayCircle, Search, Sparkles, Sun, User as UserIcon, UserPlus, type LucideIcon } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import * as React from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { useAi } from '@/lib/ai';
import { isAdminRole, useAuth, useUser } from '@/lib/auth';
import type { Student } from '@/lib/domain';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { switchLanguage } from './LanguageSwitcher';
import { allItems } from './nav';
import { getLang, LANGS, tr } from '@/lib/i18n';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
  avatar?: string;
  keywords?: string;
  run: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const PALETTE_SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

/** Opens the palette from anywhere: Ctrl/⌘+K, or «/» outside text fields. */
export function usePaletteHotkey(open: () => void) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      // autofill fires keydown without a key
      if (!e.key) return;
      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
}

/** Match every word of the query anywhere in the label or keywords (so «зарп мент» finds «Зарплаты»). */
const matches = (q: string, ...texts: (string | undefined)[]) => {
  const hay = texts.join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
};

/**
 * One box to go anywhere: sections, students (admins), quick actions, theme, sign-out.
 * Keyboard first — arrows, Enter, Esc — and a big tap target on phones.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const user = useUser();
  const { logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [q, setQ] = React.useState('');
  const [dq, setDq] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const admin = isAdminRole(user.role);
  const ai = useAi();

  React.useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);
  React.useEffect(() => {
    if (!open) setQ('');
  }, [open]);

  const students = useQuery({
    queryKey: ['palette-students', dq],
    queryFn: () => api<{ items: Student[] }>('/students', { query: { q: dq, pageSize: 6 } }),
    enabled: open && admin && dq.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const go = React.useCallback(
    (to: string) => {
      onOpenChange(false);
      navigate(to);
    },
    [navigate, onOpenChange],
  );

  const items = React.useMemo(() => {
    const out: Item[] = [];
    if (admin && dq.length >= 2)
      for (const s of students.data?.items ?? [])
        out.push({
          id: `st-${s.id}`,
          group: tr('Ученики'),
          label: s.fullName,
          hint: s.enrollments?.find((e) => !e.endDate)?.group.name ?? (s.status === 'active' ? undefined : tr('не учится')),
          avatar: s.fullName,
          run: () => go(`/admin/students/${s.id}`),
        });

    const actions: Item[] = [];
    if (admin) {
      actions.push(
        {
          id: 'a-lead',
          group: tr('Действия'),
          label: tr('Новая заявка'),
          icon: Inbox,
          keywords: tr('лид запись родитель'),
          run: () => go('/admin/leads?new=1'),
        },
        {
          id: 'a-student',
          group: tr('Действия'),
          label: tr('Добавить ученика'),
          icon: UserPlus,
          keywords: tr('ребёнок семья создать'),
          run: () => go('/admin/students?new=1'),
        },
      );
    }
    if (user.role === 'MENTOR')
      actions.push({
        id: 'a-lesson',
        group: tr('Действия'),
        label: tr('Открыть текущий урок'),
        icon: PlayCircle,
        keywords: tr('посещаемость отчёт фидбэк'),
        run: () => go('/mentor/lesson'),
      });
    actions.push(
      {
        id: 'a-theme',
        group: tr('Действия'),
        label: theme === 'dark' ? tr('Светлая тема') : tr('Тёмная тема'),
        icon: theme === 'dark' ? Sun : Moon,
        keywords: tr('тема оформление ночь'),
        run: () => (toggle(), onOpenChange(false)),
      },
      { id: 'a-profile', group: tr('Действия'), label: tr('Мой профиль'), icon: UserIcon, keywords: tr('пароль телеграм аккаунт'), run: () => go('/profile') },
      ...LANGS.filter((l) => l.code !== getLang()).map((l) => ({
        id: `a-lang-${l.code}`,
        group: tr('Действия'),
        label: `${tr('Язык')}: ${l.label}`,
        icon: Languages,
        keywords: 'язык тіл language lang русский қазақша english', // i18n-ignore: searched in every language
        run: () => void switchLanguage(l.code, true),
      })),
      { id: 'a-logout', group: tr('Действия'), label: tr('Выйти'), icon: LogOut, keywords: tr('выход'), run: () => void logout().then(() => go('/login')) },
    );

    const pages: Item[] = allItems(user.role).map((i) => ({ id: `p-${i.to}`, group: tr('Разделы'), label: i.label, icon: i.icon, run: () => go(i.to) }));

    // sections and actions filter on every keystroke (Enter right after typing must hit them); only the student search is debounced
    const term = q.trim();
    const filter = (list: Item[]) => (term ? list.filter((i) => matches(term, i.label, i.keywords)) : list);
    // a question rather than a place: hand it to the assistant
    const ask: Item[] =
      admin && ai.enabled && term.length >= 3
        ? [{ id: 'ai-ask', group: tr('ИИ-помощник'), label: tr('Спросить ИИ: «{0}»', term), icon: Sparkles, run: () => go(`/admin/assistant?q=${encodeURIComponent(term)}`) }]
        : [];
    const found = [...out, ...filter(pages), ...filter(actions)];
    // nothing matched: the question goes first; otherwise after the matches
    return found.length ? [...found, ...ask] : ask;
  }, [admin, ai.enabled, q, dq, students.data, user.role, theme, toggle, logout, go, onOpenChange]);

  React.useEffect(() => setActive(0), [q, dq, items.length]);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (items.length ? (a + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (items.length ? (a - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[active]?.run();
    }
  };

  let lastGroup = '';
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
        <D.Content
          className="fixed inset-x-3 top-[8dvh] z-50 mx-auto flex max-h-[76dvh] max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-elevated shadow-pop outline-none data-[state=open]:animate-scale-in"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <D.Title className="sr-only">{tr('Поиск и команды')}</D.Title>
          <D.Description className="sr-only">{tr('Начните печатать: раздел, ученик или действие. Стрелки — выбор, Enter — открыть.')}</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="size-5 shrink-0 text-fg-subtle" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={admin ? tr('Ученик, раздел или действие…') : tr('Раздел или действие…')}
              className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle"
              role="combobox"
              aria-expanded
              aria-controls="palette-list"
              aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
              aria-label={tr('Поиск и команды')}
              autoComplete="off"
            />
            <kbd className="hidden rounded-md border border-line px-1.5 py-0.5 text-[11px] font-semibold text-fg-subtle sm:block">Esc</kbd>
          </div>
          <div ref={listRef} id="palette-list" role="listbox" className="min-h-0 flex-1 overflow-y-auto p-2">
            {items.length === 0 && (
              <p className="px-3 py-10 text-center text-sm text-fg-subtle">{students.isFetching ? tr('Ищу…') : tr('Ничего не нашлось по «{0}»', q)}</p>
            )}
            {items.map((it, i) => {
              const header = it.group !== lastGroup ? it.group : null;
              lastGroup = it.group;
              const Icon = it.icon;
              return (
                <React.Fragment key={it.id}>
                  {header && <div className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wide text-fg-subtle first:pt-1">{header}</div>}
                  <div
                    id={`palette-${it.id}`}
                    role="option"
                    aria-selected={i === active}
                    data-index={i}
                    onMouseMove={() => setActive(i)}
                    onClick={() => it.run()}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors',
                      i === active ? 'bg-primary-soft text-primary-soft-fg' : 'text-fg',
                    )}
                  >
                    {it.avatar ? (
                      <Avatar name={it.avatar} size={28} />
                    ) : Icon ? (
                      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-fg-muted">
                        <Icon className="size-4" />
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate font-medium">{it.label}</span>
                    {it.hint && <span className="hidden shrink-0 truncate text-xs text-fg-subtle sm:block">{it.hint}</span>}
                    {i === active && <CornerDownLeft className="size-4 shrink-0 opacity-70" aria-hidden />}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-fg-subtle sm:flex">
            <span>{tr('↑↓ выбрать')}</span>
            <span>{tr('Enter открыть')}</span>
            <span className="ml-auto">
              {PALETTE_SHORTCUT} {tr('— открыть отовсюду')}
            </span>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
