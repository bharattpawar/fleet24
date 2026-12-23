import React from 'react';
import { useAdminAuth } from './AdminAuthContext';

export const AdminAccessDeniedScreen: React.FC = () => {
  const { user, logout } = useAdminAuth();
  const account = user?.fullName || user?.email || user?.phone;

  return (
    <main className="grid min-h-dvh place-items-center bg-[#F3F7EE] p-4 text-[#17211B]">
      <div className="w-full max-w-sm space-y-4 rounded-xl border border-[#E0E9E2] bg-white p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">This account is not an admin</h1>
        <p className="text-sm text-[#5F6E66]">
          {account ? <>You are signed in as <strong className="break-all text-[#17211B]">{account}</strong>. </> : null}
          Ask a Fleet24 admin to give you access, or sign in with another account.
        </p>
        <button type="button" onClick={logout} className="admin-primary w-full">Sign out</button>
      </div>
    </main>
  );
};
