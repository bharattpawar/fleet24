import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AdminAuthProvider } from './features/auth/AdminAuthContext';
import { router } from './app/router';
import { ADMIN_ENV } from './config/env';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30000,
    },
  },
});

function App() {
  const tree = (
    <QueryClientProvider client={queryClient}>
      <AdminAuthProvider>
        <RouterProvider router={router} />
      </AdminAuthProvider>
    </QueryClientProvider>
  );

  if (ADMIN_ENV.isGoogleSignInEnabled) {
    return (
      <GoogleOAuthProvider clientId={ADMIN_ENV.googleClientId}>
        {tree}
      </GoogleOAuthProvider>
    );
  }

  return tree;
}

export default App;
