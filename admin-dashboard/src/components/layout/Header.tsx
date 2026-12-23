import { useEffect, useRef } from 'react';
import { useAdminAuth } from '@/features/auth/AdminAuthContext';
import { ChevronDown, LogOut, Menu } from 'lucide-react';

export function Header({ title, description, onOpenNavigation }: { title: string; description?: string; onOpenNavigation: () => void }) {
  const { user, logout } = useAdminAuth();
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  return (
    <header className="admin-topbar">
      <div className="flex items-center gap-2 min-w-0">
        <button className="admin-nav-toggle" type="button" onClick={onOpenNavigation} aria-label="Open navigation" aria-haspopup="dialog">
          <Menu size={21} />
        </button>
        <div className="admin-title">
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
      </div>
      <details ref={menu} className="admin-account" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}>
        <summary aria-label="Account menu">
          <span className="admin-avatar">{user?.fullName?.charAt(0) || 'A'}</span>
          <ChevronDown size={14} />
        </summary>
        <div className="admin-account-panel">
          <strong>{user?.fullName || 'Admin'}</strong>
          {user?.phone && <p>{user.phone}</p>}
          <button type="button" onClick={logout}><LogOut size={16} /> Sign out</button>
        </div>
      </details>
    </header>
  );
}
