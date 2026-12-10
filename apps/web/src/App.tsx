import * as React from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { FullscreenLoader, HomeRedirect, RequireAuth } from '@/components/layout/guards';
import { InvitePage } from '@/pages/auth/InvitePage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';

const P = (factory: () => Promise<{ default: React.ComponentType }>) => {
  const C = React.lazy(factory);
  return (
    <React.Suspense fallback={<PageFallback />}>
      <C />
    </React.Suspense>
  );
};

function PageFallback() {
  return (
    <div className="grid gap-4" aria-busy>
      <div className="skeleton h-8 w-60 rounded-lg" />
      <div className="skeleton h-40 rounded-2xl" />
      <div className="skeleton h-64 rounded-2xl" />
    </div>
  );
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/reset/:token', element: <InvitePage /> },
  { path: '/', element: <HomeRedirect /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/profile', element: P(() => import('@/pages/common/ProfilePage')) },
          { path: '/notifications', element: P(() => import('@/pages/common/NotificationsPage')) },
          {
            element: <RequireAuth roles={['ADMIN']} />,
            children: [
              { path: '/admin', element: P(() => import('@/pages/admin/DashboardPage')) },
              { path: '/admin/students', element: P(() => import('@/pages/admin/StudentsPage')) },
              { path: '/admin/families/:parentId', element: P(() => import('@/pages/admin/FamilyPage')) },
              { path: '/admin/students/:studentId', element: P(() => import('@/pages/admin/StudentPage')) },
              { path: '/admin/leads', element: P(() => import('@/pages/admin/LeadsPage')) },
              { path: '/admin/groups', element: P(() => import('@/pages/admin/GroupsPage')) },
              { path: '/admin/groups/:groupId', element: P(() => import('@/pages/admin/GroupPage')) },
              { path: '/admin/schedule', element: P(() => import('@/pages/admin/SchedulePage')) },
              { path: '/admin/lessons/:lessonId', element: P(() => import('@/pages/mentor/LessonPage')) },
              { path: '/admin/mentors', element: P(() => import('@/pages/admin/MentorsPage')) },
              { path: '/admin/tasks', element: P(() => import('@/pages/common/TasksPage')) },
              { path: '/admin/methodology', element: P(() => import('@/pages/admin/MethodologyPage')) },
              { path: '/admin/methodology/:programId', element: P(() => import('@/pages/admin/ProgramPage')) },
              { path: '/admin/methodology/lessons/:lessonId', element: P(() => import('@/pages/admin/MethodologyLessonPage')) },
              { path: '/admin/inventory', element: P(() => import('@/pages/admin/InventoryPage')) },
              { path: '/admin/assistant', element: P(() => import('@/pages/admin/AssistantPage')) },
              { path: '/admin/assistant/integrations', element: <Navigate to="/admin/ai-admin/integrations" replace /> },
              {
                path: '/admin/ai-admin',
                element: P(() => import('@/pages/admin/ai-admin/AiAdminLayout')),
                children: [
                  { index: true, element: P(() => import('@/pages/admin/ai-admin/OverviewPage')) },
                  { path: 'conversations', element: P(() => import('@/pages/admin/ai-admin/ConversationsPage')) },
                  { path: 'conversations/:id', element: P(() => import('@/pages/admin/ai-admin/ConversationsPage')) },
                  { path: 'leads', element: P(() => import('@/pages/admin/ai-admin/LeadsTab')) },
                  { path: 'knowledge', element: P(() => import('@/pages/admin/ai-admin/KnowledgePage')) },
                  { path: 'behavior', element: P(() => import('@/pages/admin/ai-admin/BehaviorPage')) },
                  { path: 'integrations', element: P(() => import('@/pages/admin/AiAdminIntegrationsPage')) },
                  { path: 'data-access', element: P(() => import('@/pages/admin/ai-admin/DataAccessPage')) },
                  { path: 'access-log', element: P(() => import('@/pages/admin/ai-admin/AccessLogPage')) },
                  { path: 'test', element: P(() => import('@/pages/admin/ai-admin/TestChatPage')) },
                  { path: 'analytics', element: P(() => import('@/pages/admin/ai-admin/AnalyticsPage')) },
                ],
              },
              { path: '/admin/chats', element: P(() => import('@/pages/common/ChatsPage')) },
              { path: '/admin/finance', element: P(() => import('@/pages/admin/FinancePage')) },
              { path: '/admin/contracts', element: P(() => import('@/pages/admin/ContractsPage')) },
              { path: '/admin/payroll', element: P(() => import('@/pages/admin/PayrollPage')) },
              { path: '/admin/expenses', element: P(() => import('@/pages/admin/ExpensesPage')) },
              { path: '/admin/reports', element: P(() => import('@/pages/admin/ReportsPage')) },
              { path: '/admin/users', element: P(() => import('@/pages/admin/UsersPage')) },
              { path: '/admin/settings', element: P(() => import('@/pages/admin/SettingsPage')) },
              { path: '/admin/audit', element: P(() => import('@/pages/admin/AuditPage')) },
              // component showcase for developers; not in the menu and not in production builds
              ...(import.meta.env.DEV ? [{ path: '/admin/ui-kit', element: P(() => import('@/pages/admin/UiKitPage')) }] : []),
            ],
          },
          {
            element: <RequireAuth roles={['MENTOR']} />,
            children: [
              { path: '/mentor', element: P(() => import('@/pages/mentor/TodayPage')) },
              { path: '/mentor/lesson', element: P(() => import('@/pages/mentor/LessonPage')) },
              { path: '/mentor/lesson/:lessonId', element: P(() => import('@/pages/mentor/LessonPage')) },
              { path: '/mentor/schedule', element: P(() => import('@/pages/mentor/MentorSchedulePage')) },
              { path: '/mentor/groups', element: P(() => import('@/pages/mentor/MyGroupsPage')) },
              { path: '/mentor/students/:studentId', element: P(() => import('@/pages/mentor/MentorStudentPage')) },
              { path: '/mentor/tasks', element: P(() => import('@/pages/common/TasksPage')) },
              { path: '/mentor/chats', element: P(() => import('@/pages/common/ChatsPage')) },
              { path: '/mentor/ask-ai', element: P(() => import('@/pages/common/AskAiPage')) },
              { path: '/mentor/pay', element: P(() => import('@/pages/mentor/MyPayPage')) },
            ],
          },
          {
            element: <RequireAuth roles={['PARENT']} />,
            children: [
              { path: '/parent', element: P(() => import('@/pages/parent/ChildPage')) },
              { path: '/parent/progress', element: P(() => import('@/pages/parent/ProgressPage')) },
              { path: '/parent/schedule', element: P(() => import('@/pages/parent/ParentSchedulePage')) },
              { path: '/parent/payments', element: P(() => import('@/pages/parent/PaymentsPage')) },
              { path: '/parent/ask-ai', element: P(() => import('@/pages/common/AskAiPage')) },
              { path: '/parent/chats', element: P(() => import('@/pages/common/ChatsPage')) },
            ],
          },
          { path: '*', element: P(() => import('@/pages/NotFound')) },
        ],
      },
    ],
  },
]);

export default function App() {
  return (
    <React.Suspense fallback={<FullscreenLoader />}>
      <RouterProvider router={router} />
    </React.Suspense>
  );
}
