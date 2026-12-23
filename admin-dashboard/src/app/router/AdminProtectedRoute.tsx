import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAdminAuth } from '@/features/auth/AdminAuthContext';
import { Loader2 } from 'lucide-react';

export const AdminProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, isAdmin } = useAdminAuth();

  if (isLoading) {
    return (
      <div role="status" className="grid min-h-dvh place-items-center bg-[#F3F7EE] text-sm text-[#5F6E66]">
        <span className="flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin text-[#24533F]" aria-hidden="true" />Checking your sign-in…</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/access-denied" replace />;
  }

  return <>{children}</>;
};

