import { ArrowUpRight } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** What a bare path from the assistant opens, so «/admin/students/…» reads as «карточка ученика». */
const PATH_LABELS: [RegExp, string][] = [
  [/^\/admin\/students\//, tr('карточка ученика')],
  [/^\/admin\/families\//, tr('семья')],
  [/^\/admin\/groups\//, tr('группа')],
  [/^\/admin\/lessons\//, tr('урок')],
  [/^\/admin\/methodology\/lessons\//, tr('урок методики')],
  [/^\/admin\/methodology/, tr('методика')],
  [/^\/admin\/inventory/, tr('инвентарь')],
  [/^\/admin\/leads/, tr('заявки')],
  [/^\/admin\/finance/, tr('финансы')],
  [/^\/admin\/reports/, tr('отчёты')],
  [/^\/admin\/schedule/, tr('расписание')],
];
const pathLabel = (p: string) => PATH_LABELS.find(([re]) => re.test(p))?.[1] ?? tr('открыть');

/** Only links inside the app: the model never gets to send anyone to another site. */
const internal = (href: string) => /^\/(admin|mentor|parent)(\/[\w\-/?=&.%]*)?$/.test(href);

function AppLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-baseline gap-0.5 font-semibold text-primary underline-offset-2 hover:underline">
      {children}
      <ArrowUpRight className="size-3 self-center" aria-hidden />
    </Link>
  );
}

const TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w/])(\/(?:admin|mentor|parent)(?:\/[\w\-/?=&.%]*)?)|_([^_]+)_/g;

function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    if (m[1])
      out.push(
        <strong key={k} className="font-bold text-fg">
          {m[1]}
        </strong>,
      );
    else if (m[2])
      out.push(
        internal(m[3]) ? (
          <AppLink key={k} to={m[3]}>
            {m[2]}
          </AppLink>
        ) : (
          <span key={k}>{m[2]}</span>
        ),
      );
    else if (m[4]) {
      // a trailing dot or comma belongs to the sentence, not to the path
      const path = m[4].replace(/[.,;]+$/, '');
      out.push(
        <AppLink key={k} to={path}>
          {pathLabel(path)}
        </AppLink>,
      );
      if (path.length < m[4].length) out.push(m[4].slice(path.length));
    } else if (m[5])
      out.push(
        <em key={k} className="text-fg-subtle">
          {m[5]}
        </em>,
      );
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Renders the assistant's light markdown: paragraphs, «- » and «1. » lists, **bold**, _italic_,
 * [text](/admin/...) and bare app paths. No HTML is ever injected.
 */
export function AiMarkdown({ text, className }: { text: string; className?: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={`p${blocks.length}`}>{inline(para.join(' '), `p${blocks.length}`)}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const k = `l${blocks.length}`;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, `${k}-${i}`)}</li>);
    blocks.push(
      list.ordered ? (
        <ol key={k} className="list-decimal space-y-1 pl-5 marker:text-fg-subtle">
          {items}
        </ol>
      ) : (
        <ul key={k} className="list-disc space-y-1 pl-5 marker:text-fg-subtle">
          {items}
        </ul>
      ),
    );
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-•*]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (bullet || num) {
      flushPara();
      const ordered = !!num;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1]);
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push(
        <p key={`h${blocks.length}`} className="font-bold text-fg">
          {inline(heading[1], `h${blocks.length}`)}
        </p>,
      );
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className={cn('space-y-2.5 break-words text-[15px] leading-relaxed text-fg-muted', className)}>{blocks}</div>;
}
