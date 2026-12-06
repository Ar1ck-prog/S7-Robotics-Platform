import { BookOpenCheck, CalendarCheck2, MessageCircleHeart } from 'lucide-react';
import type * as React from 'react';
import { Logo, LogoMark } from '@/components/brand/Logo';

const FEATURES = [
  { icon: CalendarCheck2, title: 'Посещаемость в одно касание', text: 'Ментор отмечает детей прямо на уроке, с телефона.' },
  { icon: BookOpenCheck, title: 'Методика под рукой', text: 'План урока, цели и слайды открываются к занятию.' },
  { icon: MessageCircleHeart, title: 'Родители в курсе', text: 'Что прошли сегодня, фидбэк ментора и оплата — в кабинете.' },
];

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-brand-950 p-12 text-white lg:flex lg:flex-col">
        {/* soft brand glow */}
        <div className="absolute -left-40 -top-40 size-[520px] rounded-full bg-brand-500/30 blur-3xl" aria-hidden />
        <div className="absolute -bottom-48 right-[-120px] size-[560px] rounded-full bg-brand-400/20 blur-3xl" aria-hidden />
        <LogoMark mono className="absolute -right-24 bottom-24 h-[340px] text-white/[0.04]" />
        <div className="relative flex items-center gap-3">
          <LogoMark className="h-9 brightness-125" />
          <span className="text-lg font-extrabold tracking-tight">S7 Robotics</span>
        </div>
        <div className="relative mt-auto max-w-lg">
          <h2 className="text-4xl font-extrabold leading-[1.1] tracking-tight">
            Всё о занятиях —<br />
            <span className="bg-gradient-to-r from-brand-300 to-brand-100 bg-clip-text text-transparent">в одном месте</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-brand-100/80">
            Рабочая платформа центра робототехники для администрации, менторов и родителей.
          </p>
          <ul className="mt-10 grid gap-5">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <Icon className="size-5 text-brand-200" />
                </span>
                <div>
                  <div className="font-bold">{title}</div>
                  <div className="text-sm text-brand-100/70">{text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative mt-12 text-xs text-brand-100/50">© {new Date().getFullYear()} S7 Robotics · Казахстан</div>
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">{children}</div>
      </main>
    </div>
  );
}
