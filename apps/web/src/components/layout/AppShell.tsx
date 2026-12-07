import { useQuery } from '@tanstack/react-query';
import { Bell, Building2, ChevronsLeft, ChevronsRight, LogOut, Menu as MenuIcon, Moon, MoreHorizontal, Search, Sun, User as UserIcon } from 'lucide-react';
import * as React from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Dialog, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, SheetContent } from '@/components/ui/overlay';
import { Avatar } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { useAuth, useUser } from '@/lib/auth';
import { setBranchId, useBranchId } from '@/lib/branch';
import { InstallMenuItem, IosInstallDialog } from './InstallApp';
import { useBranches } from '@/lib/queries';
import { useRealtime } from '@/lib/realtime';
import { useTheme } from '@/lib/theme';
import { ROLE_LABEL } from '@/lib/types';
import { cn } from '@/lib/utils';
import { LanguageMenuItems } from './LanguageSwitcher';
import { CommandPalette, PALETTE_SHORTCUT, usePaletteHotkey } from './CommandPalette';
import { allItems, MOBILE_TABS, NAV, type NavItem } from './nav';
import { tr } from '@/lib/i18n';

interface Counters {
  chats: number;
  tasks: number;
  notifications: number;
}

export function useCounters() {
  return useQuery({
    queryKey: ['counters'],
    queryFn: () => api<Counters>('/me/counters'),
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
}

function CountBadge({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span
      className={cn('tabular grid h-5 min-w-5 place-items-center rounded-full bg-brand-500 px-1.5 text-[11px] font-bold text-white', className)}
      aria-label={tr('{0} новых', n)}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

function SideLink({ item, collapsed, count, onClick }: { item: NavItem; collapsed: boolean; count?: number; onClick?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onClick}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'group relative flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors duration-150',
          isActive ? 'bg-primary-soft text-primary-soft-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
          collapsed && 'justify-center px-0',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute -left-3 top-2 h-6 w-1 rounded-r-full bg-brand-500" aria-hidden />}
          <Icon className={cn('size-[18px] shrink-0', isActive ? 'text-brand-600 dark:text-brand-300' : 'text-fg-subtle group-hover:text-fg-muted')} />
          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
          {!collapsed && <CountBadge n={count} />}
          {collapsed && count ? <span className="absolute right-2 top-2 size-2 rounded-full bg-brand-500" /> : null}
        </>
      )}
    </NavLink>
  );
}

function NavList({ collapsed, counters, onNavigate }: { collapsed: boolean; counters?: Counters; onNavigate?: () => void }) {
  const user = useUser();
  return (
    <nav className="grid gap-5" aria-label={tr('Основное меню')}>
      {NAV[user.role].map((section, i) => (
        <div key={i} className="grid gap-0.5">
          {section.title && !collapsed && <div className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-fg-subtle">{section.title}</div>}
          {section.items.map((item) => (
            <SideLink key={item.to} item={item} collapsed={collapsed} count={item.badge ? counters?.[item.badge] : undefined} onClick={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );
}

function ProfileMenu() {
  const user = useUser();
  const { logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [iosHelp, setIosHelp] = React.useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button className="flex items-center gap-2.5 rounded-xl p-1 pr-2 transition-colors hover:bg-surface-2" aria-label={tr('Профиль')}>
            <Avatar name={user.fullName} size={34} />
            <div className="hidden text-left leading-tight lg:block">
              <div className="max-w-40 truncate text-sm font-bold">{user.fullName}</div>
              <div className="max-w-40 truncate text-xs text-fg-subtle">{user.position || ROLE_LABEL[user.role]}</div>
            </div>
          </button>
        </MenuTrigger>
        <MenuContent className="w-60">
          <MenuLabel>
            <div className="truncate text-sm font-bold text-fg">{user.fullName}</div>
            <div className="font-medium">{user.position || ROLE_LABEL[user.role]}</div>
          </MenuLabel>
          <MenuSeparator />
          <MenuItem onSelect={() => navigate('/profile')}>
            <UserIcon /> {tr('Профиль')}
          </MenuItem>
          <MenuItem onSelect={(e) => (e.preventDefault(), toggle())}>
            {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? tr('Светлая тема') : tr('Тёмная тема')}
          </MenuItem>
          <InstallMenuItem onIosHelp={() => setIosHelp(true)} />
          <MenuSeparator />
          <LanguageMenuItems />
          <MenuSeparator />
          <MenuItem danger onSelect={() => logout().then(() => navigate('/login'))}>
            <LogOut /> {tr('Выйти')}
          </MenuItem>
        </MenuContent>
      </Menu>
      <IosInstallDialog open={iosHelp} onOpenChange={setIosHelp} />
    </>
  );
}

/** Admins with more than one branch pick the one they work in; pages filter by it. */
function BranchSwitcher() {
  const branches = useBranches();
  const id = useBranchId();
  const active = (branches.data ?? []).filter((b) => b.isActive);
  if (active.length < 2) return null;
  return (
    <label className="relative flex h-10 min-w-0 shrink items-center gap-2 rounded-xl border border-line bg-surface pl-2.5 pr-1 text-sm shadow-xs transition-colors hover:border-line-strong focus-within:ring-2 focus-within:ring-ring">
      <Building2 className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      <span className="sr-only">{tr('Филиал')}</span>
      <select
        value={id}
        onChange={(e) => setBranchId(e.target.value)}
        className="h-full min-w-0 max-w-28 cursor-pointer truncate bg-transparent pr-1 font-semibold text-fg outline-none sm:max-w-52"
        data-testid="branch-switcher"
      >
        <option value="">{tr('Все филиалы')}</option>
        {active.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const user = useUser();
  const { data: counters } = useCounters();
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  usePaletteHotkey(React.useCallback(() => setPaletteOpen(true), []));
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-md no-print">
      <div className="flex h-14 items-center gap-2 px-3 sm:h-16 sm:px-6">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label={tr('Открыть меню')}>
          <MenuIcon className="size-5" />
        </Button>
        <Link to="/" className="lg:hidden" aria-label={tr('На главную')}>
          <LogoMark className="h-6" />
        </Link>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="group relative ml-1 hidden h-10 max-w-md flex-1 items-center gap-2 rounded-xl border border-line bg-surface pl-3 pr-2 text-left text-sm text-fg-subtle shadow-xs transition-colors hover:border-line-strong md:flex"
        >
          <Search className="size-4 shrink-0" aria-hidden />
          <span className="flex-1 truncate">{user.role === 'ADMIN' ? tr('Поиск ученика, раздела, действия…') : tr('Поиск раздела или действия…')}</span>
          <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold">{PALETTE_SHORTCUT}</kbd>
        </button>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
          {user.role === 'ADMIN' && <BranchSwitcher />}
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setPaletteOpen(true)} aria-label={tr('Поиск и команды')}>
            <Search className="size-5" />
          </Button>
          <Button variant="ghost" size="icon" asChild aria-label={tr('Уведомления')}>
            <Link to="/notifications" className="relative">
              <Bell className="size-5" />
              {counters?.notifications ? (
                <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-bg">
                  {counters.notifications > 9 ? '9+' : counters.notifications}
                </span>
              ) : null}
            </Link>
          </Button>
          <ProfileMenu />
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </header>
  );
}

function BottomTabs() {
  const user = useUser();
  const { data: counters } = useCounters();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = React.useState(false);
  const items = allItems(user.role);
  const tabs = MOBILE_TABS[user.role].map((to) => items.find((i) => i.to === to)!).filter(Boolean);
  const hasMore = items.length > tabs.length;
  const moreActive = hasMore && !tabs.some((t) => (t.end ? location.pathname === t.to : location.pathname.startsWith(t.to)));

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-safe backdrop-blur-md lg:hidden no-print"
        aria-label={tr('Нижнее меню')}
      >
        <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${tabs.length + (hasMore ? 1 : 0)}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            const Icon = t.icon;
            const count = t.badge ? counters?.[t.badge] : 0;
            return (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors',
                    isActive ? 'text-brand-600 dark:text-brand-300' : 'text-fg-subtle',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={cn('grid h-7 w-12 place-items-center rounded-full transition-colors', isActive && 'bg-primary-soft')}>
                      <Icon className="size-5" />
                    </span>
                    <span className="max-w-full truncate px-1">{t.short ?? t.label}</span>
                    {count ? <span className="absolute right-[calc(50%-20px)] top-2 size-2 rounded-full bg-brand-500 ring-2 ring-surface" /> : null}
                  </>
                )}
              </NavLink>
            );
          })}
          {hasMore && (
            <button
              onClick={() => setMoreOpen(true)}
              className={cn(
                'flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold',
                moreActive ? 'text-brand-600 dark:text-brand-300' : 'text-fg-subtle',
              )}
            >
              <span className={cn('grid h-7 w-12 place-items-center rounded-full', moreActive && 'bg-primary-soft')}>
                <MoreHorizontal className="size-5" />
              </span>
              {tr('Ещё')}
            </button>
          )}
        </div>
      </nav>
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent title={tr('Все разделы')} side="right">
          <div className="p-3">
            <NavList collapsed={false} counters={counters} onNavigate={() => setMoreOpen(false)} />
          </div>
        </SheetContent>
      </Dialog>
    </>
  );
}

export function AppShell() {
  const [collapsed, setCollapsed] = React.useState(() => localStorage.getItem('s7-sidebar') === 'collapsed');
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const { data: counters } = useCounters();
  const location = useLocation();
  useRealtime();
  const navigate = useNavigate();
  // "Open" on a notification toast
  React.useEffect(() => {
    const go = (e: Event) => navigate((e as CustomEvent<string>).detail);
    window.addEventListener('s7:navigate', go);
    return () => window.removeEventListener('s7:navigate', go);
  }, [navigate]);

  React.useEffect(() => {
    localStorage.setItem('s7-sidebar', collapsed ? 'collapsed' : 'expanded');
  }, [collapsed]);
  React.useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop"
      >
        {tr('К содержимому')}
      </a>
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-line bg-surface transition-[width] duration-200 ease-out lg:flex no-print',
          collapsed ? 'w-[76px]' : 'w-[264px]',
        )}
      >
        <div className={cn('flex h-16 items-center', collapsed ? 'justify-center' : 'px-5')}>
          <Link to="/" aria-label={tr('На главную')}>
            <Logo compact={collapsed} />
          </Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-2 [scrollbar-width:thin]">
          <NavList collapsed={collapsed} counters={counters} />
        </div>
        <div className="border-t border-line p-3">
          <Button
            variant="ghost"
            className={cn('w-full', collapsed ? 'justify-center px-0' : 'justify-start')}
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? tr('Развернуть меню') : tr('Свернуть меню')}
          >
            {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
            {!collapsed && tr('Свернуть')}
          </Button>
        </div>
      </aside>

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent title={<Logo />} side="left">
          <div className="p-3">
            <NavList collapsed={false} counters={counters} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Dialog>

      <div className={cn('transition-[padding] duration-200 ease-out', collapsed ? 'lg:pl-[76px]' : 'lg:pl-[264px]')}>
        <TopBar onOpenMenu={() => setMobileOpen(true)} />
        <main id="main" className="mx-auto w-full max-w-[1400px] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:pb-12">
          <Outlet />
        </main>
      </div>
      <BottomTabs />
    </div>
  );
}
