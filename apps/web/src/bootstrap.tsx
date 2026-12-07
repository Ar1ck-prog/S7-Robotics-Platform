import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { toast, Toaster } from 'sonner';
import App from './App';
import { ApiError } from './lib/api';
import { AuthProvider } from './lib/auth';
import './styles/index.css';
import { tr } from '@/lib/i18n';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
  queryCache: new QueryCache(),
  mutationCache: new MutationCache({
    onError: (err, _vars, _ctx, mutation) => {
      if (mutation.options.onError) return; // handled locally
      toast.error(err instanceof Error ? err.message : tr('Ошибка'));
    },
  }),
});

/** Rendered by main.tsx once the language dictionary is loaded. */
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
        <Toaster position="top-center" richColors closeButton toastOptions={{ className: 'font-sans', style: { borderRadius: 14 } }} />
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
