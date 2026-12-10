'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  QrCode,
  Settings,
  ShieldAlert,
  ShieldCheck,
  FlaskConical,
  Smartphone,
  Table2,
  UserCheck,
  UserRoundCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingState } from '@/components/ui/states';

export type NavIconKey =
  | 'dashboard'
  | 'courses'
  | 'active'
  | 'monitoring'
  | 'pending'
  | 'records'
  | 'reports'
  | 'students'
  | 'lecturers'
  | 'staff'
  | 'registrations'
  | 'venues'
  | 'devices'
  | 'replacements'
  | 'revoke'
  | 'audit'
  | 'settings'
  | 'testLab';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconKey;
  exact?: boolean;
  badgeCount?: number;
  liveDot?: boolean;
  danger?: boolean;
}

const ICONS = {
  dashboard: LayoutDashboard,
  courses: BookOpen,
  active: QrCode,
  monitoring: Monitor,
  pending: FileCheck2,
  records: Table2,
  reports: BarChart3,
  students: Users,
  lecturers: UserCheck,
  staff: UserRoundCog,
  registrations: ClipboardCheck,
  venues: MapPin,
  devices: Smartphone,
  replacements: ArrowLeftRightIcon,
  revoke: ShieldAlert,
  audit: History,
  settings: Settings,
  testLab: FlaskConical,
};

function ArrowLeftRightIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 3 4 7l4 4" />
      <path d="M4 7h16" />
      <path d="m16 21 4-4-4-4" />
      <path d="M20 17H4" />
    </svg>
  );
}

export function getLecturerNav(pendingCount = 0, activeSessionId?: string): NavItem[] {
  return [
    { href: '/lecturer', label: 'Overview', icon: 'dashboard', exact: true },
    { href: '/lecturer/courses', label: 'Assigned Courses', icon: 'courses' },
    {
      href: activeSessionId ? `/lecturer/sessions/${activeSessionId}` : '/lecturer/sessions/new',
      label: 'Active Session',
      icon: 'active',
      liveDot: Boolean(activeSessionId),
    },
    {
      href: activeSessionId
        ? `/lecturer/sessions/${activeSessionId}/monitoring`
        : '/lecturer/records',
      label: 'Live Monitoring',
      icon: 'monitoring',
    },
    {
      href: '/lecturer/pending',
      label: 'Pending Cases',
      icon: 'pending',
      badgeCount: pendingCount,
    },
    { href: '/lecturer/records', label: 'Records', icon: 'records' },
    { href: '/lecturer/reports', label: 'Reports & Exports', icon: 'reports' },
  ];
}

export function getAdminNav(pendingReplacements = 0): NavItem[] {
  const items: NavItem[] = [
    { href: '/admin', label: 'Overview', icon: 'dashboard', exact: true },
    { href: '/admin/students', label: 'Students', icon: 'students' },
    { href: '/admin/lecturers', label: 'Lecturers', icon: 'lecturers' },
    { href: '/admin/staff', label: 'Staff Accounts', icon: 'staff' },
    { href: '/admin/courses', label: 'Courses', icon: 'courses' },
    { href: '/admin/registrations', label: 'Registrations', icon: 'registrations' },
    { href: '/admin/venues', label: 'Venues & Geofences', icon: 'venues' },
    { href: '/admin/devices', label: 'Device Registry', icon: 'devices' },
    {
      href: '/admin/replacements',
      label: 'Replacements',
      icon: 'replacements',
      badgeCount: pendingReplacements,
    },
    {
      href: '/admin/devices/revoke',
      label: 'Emergency Revoke',
      icon: 'revoke',
      danger: true,
    },
    { href: '/admin/audit-logs', label: 'Audit Logs', icon: 'audit' },
    { href: '/admin/reports', label: 'Reports', icon: 'reports' },
    { href: '/admin/settings', label: 'Settings', icon: 'settings' },
  ];
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_TEST_LAB === 'true') {
    items.push({ href: '/admin/test-lab', label: 'QR Test Lab', icon: 'testLab' });
  }
  return items;
}

function getDefaultPortalForRole(role: string): string {
  if (role === 'LECTURER') return '/lecturer';
  if (role === 'ICT_ADMIN' || role === 'ADMIN') return '/admin';
  return '/login';
}

export function DashboardShell({
  portalLabel,
  allowedRoles,
  navItems,
  pageTitle,
  pageSubtitle,
  headerActions,
  children,
}: {
  portalLabel: 'Lecturer Portal' | 'ICT Directorate';
  allowedRoles: string[];
  navItems: NavItem[];
  pageTitle: string;
  pageSubtitle?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const portalHomeHref = portalLabel === 'ICT Directorate' ? '/admin' : '/lecturer';

  useEffect(() => {
    if (!loading && !user && !signingOut) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, user, signingOut, pathname, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F5F9] p-6">
        <div className="w-full max-w-sm">
          <LoadingState
            label={loading ? 'Verifying CUG Attend session...' : 'Redirecting to staff login...'}
          />
        </div>
      </div>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    const permittedHref = getDefaultPortalForRole(user.role);
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F5F9] p-6">
        <div className="w-full max-w-md rounded-[16px] border border-[#CBD5E1] bg-white p-8 shadow-md space-y-5 text-center border-t-[4px] border-t-[#B6191A]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#FEE2E2] text-[#B6191A]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-headline text-[22px] font-bold text-[#0F172A]">
              Access Restricted
            </h1>
            <p className="text-[14px] text-[#475569]">
              Signed in as <span className="font-mono text-[#0F274A]">{user.email}</span> (
              {user.role}), which does not have permission to access {portalLabel}.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            {permittedHref !== '/login' && (
              <Button onClick={() => router.replace(permittedHref)} className="w-full">
                Go to Permitted Portal
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                logout();
                router.replace('/login');
              }}
              className="w-full"
            >
              Sign In with Another Account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const initials = user.email.slice(0, 2).toUpperCase();

  const renderNav = () => (
    <nav aria-label={`${portalLabel} Navigation`} className="flex flex-col gap-1">
      {navItems.map((item) => {
        const Icon = ICONS[item.icon];
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href + item.label}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group relative flex items-center justify-between gap-2 rounded-[9px] px-3 py-2.5 text-[13px] font-semibold transition-all duration-150',
              active && item.danger
                ? 'bg-[#B6191A] text-white shadow-xs'
                : active
                  ? 'bg-white text-[#0F274A] shadow-xs'
                  : item.danger
                    ? 'text-[#FECACA] hover:bg-[#B6191A]/25 hover:text-white'
                    : 'text-[#CBD5E1] hover:bg-white/10 hover:text-white',
            )}
          >
            {active && !item.danger && (
              <span
                className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-[#B6191A]"
                aria-hidden="true"
              />
            )}
            <span className="flex items-center gap-3 min-w-0">
              <Icon
                className={cn(
                  'h-[18px] w-[18px] shrink-0 transition-colors',
                  active && !item.danger
                    ? 'text-[#B6191A]'
                    : active && item.danger
                      ? 'text-white'
                      : item.danger
                        ? 'text-[#FCA5A5]'
                        : 'text-[#93C5FD] group-hover:text-white',
                )}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </span>
            {item.liveDot && (
              <span
                className="h-2.5 w-2.5 rounded-full bg-[#22C55E] ring-2 ring-[#22C55E]/30 shrink-0"
                aria-label="Live"
              />
            )}
            {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
              <span className="inline-flex min-w-[20px] h-5 items-center justify-center rounded-full bg-[#B6191A] px-1.5 text-[11px] font-bold text-white tabular-nums shadow-2xs">
                {item.badgeCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const renderSidebarFooter = () => (
    <div className="pt-4 border-t border-white/15 flex items-center justify-between gap-2 px-1">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B6191A] text-white text-[12px] font-bold ring-2 ring-white/20">
          {initials}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-white">
            {user.email.split('@')[0]}
          </p>
          <p className="truncate text-[11px] text-[#93C5FD] font-medium">{user.role}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          setSigningOut(true);
          logout();
          router.replace('/login');
        }}
        title="Sign out"
        aria-label="Sign out"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[#CBD5E1] hover:bg-[#B6191A] hover:text-white transition-colors cursor-pointer"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-transparent text-[#0F172A] lg:h-screen lg:overflow-hidden lg:flex">
      {/* Stationary Fixed Desktop Sidebar */}
      <aside
        data-testid="desktop-sidebar"
        className="hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:w-64 flex-col justify-between bg-[#0F274A]/95 backdrop-blur-2xl text-white border-r border-white/10 p-4 overflow-y-auto no-print shadow-[8px_0_40px_-22px_rgba(15,39,74,0.75)]"
      >
        <div className="flex flex-col gap-5">
          <Link href={portalHomeHref} className="flex items-center gap-2.5 px-2 pt-1 pb-2 border-b border-white/10">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#B6191A] text-white shadow-xs">
              {portalLabel === 'ICT Directorate' ? (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              ) : (
                <GraduationCap className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-headline text-[16px] font-bold leading-tight text-white">
                CUG Attend
              </p>
              <p className="text-[11px] font-medium text-[#93C5FD] truncate">{portalLabel}</p>
            </div>
          </Link>
          {renderNav()}
        </div>

        {renderSidebarFooter()}
      </aside>

      {/* Mobile Collapsible Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between bg-[#0F274A]/95 backdrop-blur-2xl text-white p-4 shadow-2xl overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1 pb-3 border-b border-white/15">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#B6191A] text-white">
                    {portalLabel === 'ICT Directorate' ? (
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <GraduationCap className="h-4 w-4" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <p className="font-headline text-[15px] font-bold text-white leading-tight">
                      CUG Attend
                    </p>
                    <p className="text-[11px] text-[#93C5FD]">{portalLabel}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1.5 rounded-[8px] text-[#CBD5E1] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNav()}
            </div>

            <div className="pt-4">
              {renderSidebarFooter()}
            </div>
          </aside>
        </div>
      )}

      {/* Main Scrollable Content Area (Desktop sidebar offset by lg:pl-64) */}
      <div
        data-testid="main-scroll-area"
        className="flex-1 flex flex-col min-w-0 lg:pl-64 lg:h-screen lg:overflow-y-auto"
      >
        <header className="sticky top-0 z-20 bg-white/75 backdrop-blur-xl border-b border-white/75 shadow-[0_6px_28px_-24px_rgba(15,39,74,0.6)] px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex lg:hidden h-10 w-10 items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#0F274A] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-headline text-[21px] sm:text-[24px] font-bold tracking-[-0.2px] text-[#0F274A] truncate">
                  {pageTitle}
                </h1>
                <Badge
                  variant={portalLabel === 'ICT Directorate' ? 'navy' : 'info'}
                  className="hidden sm:inline-flex"
                >
                  {portalLabel}
                </Badge>
              </div>
              {pageSubtitle && (
                <p className="text-[13px] text-[#475569] truncate mt-0.5">{pageSubtitle}</p>
              )}
            </div>
          </div>
          {headerActions && (
            <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
