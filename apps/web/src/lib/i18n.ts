import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

/**
 * i18n foundation. Russian is the only language for now; Kazakh will be added as `kk`.
 * Navigation and shared UI strings go through t(); page copy is being migrated gradually.
 */
const ru = {
  nav: {
    dashboard: 'Дашборд',
    students: 'Ученики и семьи',
    leads: 'Заявки',
    groups: 'Группы',
    schedule: 'Расписание',
    mentors: 'Менторы',
    tasks: 'Задачи',
    methodology: 'Методика',
    contracts: 'Договоры',
    finance: 'Финансы',
    payroll: 'Зарплаты',
    expenses: 'Расходы',
    reports: 'Отчёты',
    chats: 'Чаты',
    users: 'Пользователи',
    settings: 'Настройки',
    audit: 'Журнал аудита',
    uikit: 'UI-kit',
    today: 'Сегодня',
    lesson: 'Урок',
    myGroups: 'Мои группы',
    myPay: 'Мои начисления',
    child: 'Мой ребёнок',
    progress: 'Прогресс',
    payment: 'Оплата',
    more: 'Ещё',
    notifications: 'Уведомления',
    profile: 'Профиль',
  },
  common: {
    save: 'Сохранить',
    cancel: 'Отмена',
    logout: 'Выйти',
    search: 'Поиск',
    theme: 'Тёмная тема',
  },
};

i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru } },
  lng: 'ru',
  fallbackLng: 'ru',
  interpolation: { escapeValue: false },
});

export default i18n;
