import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/lib/api/dashboard';
import type { DashboardPeriod } from '@/types/dashboard';

import { OverviewHeader } from './components/OverviewHeader';
import { KpiCards } from './components/KpiCards';
import { CriticalAlerts } from './components/CriticalAlerts';
import { RevenueAnalyticsSection } from './components/RevenueAnalyticsSection';
import { OperationalSnapshot } from './components/OperationalSnapshot';
import { RecentActivitySection } from './components/RecentActivitySection';
import { SystemHealthSection } from './components/SystemHealthSection';
import { DelayedOrdersPanel } from './components/DelayedOrdersPanel';
import { StaleTrackingPanel } from './components/StaleTrackingPanel';
import { OpenComplaintsBanner } from './components/OpenComplaintsBanner';
import { Link } from 'react-router-dom';

export const OverviewScreen: React.FC = () => {
  const [period, setPeriod] = useState<DashboardPeriod>('last_7_days');

  // 1. Overview KPIs Query
  const {
    data: overviewData,
    dataUpdatedAt: overviewUpdatedAt,
    isLoading: isOverviewLoading,
    isError: isOverviewError,
    refetch: refetchOverview,
    isFetching: isOverviewFetching,
  } = useQuery({
    queryKey: ['admin', 'dashboard', 'overview', period],
    queryFn: () => dashboardApi.getOverview(period),
    staleTime: 60 * 1000,
    // Live operations view: refresh in the background and when the admin returns to the tab.
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  // 2. Revenue Analytics Query
  const {
    data: revenueData,
    dataUpdatedAt: revenueUpdatedAt,
    isLoading: isRevenueLoading,
    isError: isRevenueError,
    refetch: refetchRevenue,
    isFetching: isRevenueFetching,
  } = useQuery({
    queryKey: ['admin', 'dashboard', 'revenue', period],
    queryFn: () => dashboardApi.getRevenueAnalytics(period),
    staleTime: 60 * 1000,
    // Live operations view: refresh in the background and when the admin returns to the tab.
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  // 3. Operational Recent Activity Query
  const {
    data: activityData,
    isLoading: isActivityLoading,
    isError: isActivityError,
    refetch: refetchActivity,
    isFetching: isActivityFetching,
  } = useQuery({
    queryKey: ['admin', 'dashboard', 'recent-activity'],
    queryFn: () => dashboardApi.getRecentActivity(10, 'all'),
    staleTime: 30 * 1000,
    // Live operations view: refresh in the background and when the admin returns to the tab.
    refetchInterval: 20000,
    refetchOnWindowFocus: true,
  });

  // 4. System Health Liveness Query
  const {
    data: healthData,
    isLoading: isHealthLoading,
    isError: isHealthError,
    refetch: refetchHealth,
  } = useQuery({
    queryKey: ['system', 'health'],
    queryFn: () => dashboardApi.getHealth(),
    staleTime: 15 * 1000,
    // Live operations view: refresh in the background and when the admin returns to the tab.
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  // 5. System Database Readiness Query
  const {
    data: readinessData,
    isLoading: isReadinessLoading,
    isError: isReadinessError,
    refetch: refetchReadiness,
  } = useQuery({
    queryKey: ['system', 'readiness'],
    queryFn: () => dashboardApi.getReadiness(),
    staleTime: 15 * 1000,
    // Live operations view: refresh in the background and when the admin returns to the tab.
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  const handleGlobalRefresh = async () => {
    await Promise.allSettled([
      refetchOverview(),
      refetchRevenue(),
      refetchActivity(),
      refetchHealth(),
      refetchReadiness(),
    ]);
  };

  // Live, independent of the period filter.
  const delayed = useQuery({
    queryKey: ['admin', 'dashboard', 'delayed-orders'],
    queryFn: dashboardApi.getDelayedOrders,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  const staleTracking = useQuery({
    queryKey: ['admin', 'dashboard', 'stale-tracking'],
    queryFn: dashboardApi.getStaleTracking,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  const isGlobalRefreshing =
    isOverviewFetching || isRevenueFetching || isActivityFetching;

  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-8">
      {/* 1. Header with Period Selector & Real Admin Identity */}
      <OverviewHeader
        selectedPeriod={period}
        onPeriodChange={setPeriod}
        lastUpdated={overviewUpdatedAt && revenueUpdatedAt ? new Date(Math.min(overviewUpdatedAt, revenueUpdatedAt)) : undefined}
        isRefreshing={isGlobalRefreshing}
        onRefresh={handleGlobalRefresh}
      />

      <section aria-label="Daily operations" className="rounded-3xl bg-[#193B2C] p-5 text-white sm:p-6">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D9F078]">Operations desk</p>
        <h2 className="mt-2 text-xl font-bold tracking-tight">Keep every delivery moving</h2>
        <p className="mt-1 text-sm text-[#CDDED2]">Review the queues below, then jump straight to the next action.</p>
        <nav aria-label="Operations shortcuts" className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { href: '/dispatch', title: 'Live dispatch', detail: 'Assign and track riders' },
            { href: '/restaurants', title: 'Restaurant approvals', detail: 'Review partner applications' },
            { href: '/riders', title: 'Rider approvals', detail: 'Review documents and access' },
            { href: '/finance/payouts', title: 'Payout requests', detail: 'Review rider payments' },
          ].map(item => <Link key={item.href} to={item.href} className="rounded-2xl border border-white/15 bg-white/5 p-4 transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D9F078]">
            <span className="block text-sm font-bold">{item.title} ↗</span><span className="mt-1 block text-xs leading-5 text-[#CDDED2]">{item.detail}</span>
          </Link>)}
        </nav>
      </section>
      <CriticalAlerts overview={overviewData} />

      <StaleTrackingPanel data={staleTracking.data} isError={staleTracking.isError} onRetry={() => staleTracking.refetch()} />

      {/* 2. Critical Attention Alerts */}
      <DelayedOrdersPanel
        data={delayed.data}
        isLoading={delayed.isLoading}
        isError={delayed.isError}
        onRetry={() => delayed.refetch()}
      />
      <OpenComplaintsBanner />

      {/* 3. Platform KPI Cards */}
      <KpiCards
        data={overviewData}
        isLoading={isOverviewLoading}
        isError={isOverviewError}
        onRetry={refetchOverview}
      />

      {/* 4. Revenue Analytics Section */}
      <RevenueAnalyticsSection
        data={revenueData}
        isLoading={isRevenueLoading}
        isError={isRevenueError}
        onRetry={refetchRevenue}
      />

      {/* 5. Operational Snapshot */}
      <OperationalSnapshot
        data={overviewData}
        isLoading={isOverviewLoading}
        isError={isOverviewError}
        onRetry={refetchOverview}
      />

      {/* 6. Recent Platform Activity Timeline */}
      <RecentActivitySection
        data={activityData}
        isLoading={isActivityLoading}
        isError={isActivityError}
        onRetry={refetchActivity}
      />

      {/* 7. System Diagnostics & Infrastructure Health */}
      <SystemHealthSection
        health={healthData}
        readiness={readinessData}
        isHealthLoading={isHealthLoading}
        isReadinessLoading={isReadinessLoading}
        isHealthError={isHealthError}
        isReadinessError={isReadinessError}
        onRefresh={() => {
          refetchHealth();
          refetchReadiness();
        }}
      />
    </div>
  );
};
