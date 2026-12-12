import { Sparkles } from 'lucide-react';
import { DataChat } from '@/components/ai-access/DataChat';
import { Note } from '@/components/ai-admin/parts';
import { sendDataChat } from '@/lib/ai-access';
import { useUser } from '@/lib/auth';
import { tr } from '@/lib/i18n';

/** «Спросить ИИ» for mentors and parents. The server decides what the AI may see from the role; nothing is stored here. */
export default function AskAiPage() {
  const mentor = useUser().role === 'MENTOR';
  const suggestions = mentor
    ? [
        tr('Какие у меня занятия завтра?'),
        tr('Кто из моих учеников часто пропускает?'),
        tr('Что мы проходим на ближайшем уроке?'),
        tr('Сколько человек в каждой из моих групп?'),
      ]
    : [
        tr('Когда следующее занятие?'),
        tr('Как моему ребёнку даются занятия?'),
        tr('Сколько занятий он пропустил?'),
        tr('Какая у нас задолженность по оплате?'),
      ];
  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-violet-500 text-white shadow-brand">
          <Sparkles className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-fg sm:text-2xl">{tr('Спросить ИИ')}</h1>
          <p className="text-sm text-fg-subtle">{mentor ? tr('Помощник по вашим группам и урокам') : tr('Помощник по занятиям вашего ребёнка')}</p>
        </div>
      </div>
      <Note tone="info">
        {mentor ? tr('ИИ видит только данные ваших групп и не может ничего изменить.') : tr('ИИ видит только данные ваших детей и не может ничего изменить.')}{' '}
        {tr('Разговор не сохраняется: после закрытия страницы он исчезнет.')}
      </Note>
      <DataChat
        label={tr('Разговор с ИИ')}
        send={sendDataChat}
        suggestions={suggestions}
        emptyText={tr('Спросите обычными словами или выберите вопрос ниже.')}
      />
    </div>
  );
}
