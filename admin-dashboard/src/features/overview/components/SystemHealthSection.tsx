import type { SystemHealthResponse, SystemReadinessResponse } from '@/types/dashboard';
import { Badge, type BadgeTone } from '@/components/ui/Badge';

function uptime(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function SystemHealthSection({ health, readiness, isHealthLoading, isReadinessLoading, isHealthError, isReadinessError, onRefresh }: {
  health?: SystemHealthResponse;
  readiness?: SystemReadinessResponse;
  isHealthLoading: boolean;
  isReadinessLoading: boolean;
  isHealthError: boolean;
  isReadinessError: boolean;
  onRefresh: () => void;
}) {
  const server: [string, BadgeTone] = isHealthLoading ? ['Checking…', 'none']
    : isHealthError || !health ? ['Not reachable', 'bad']
      : health.status === 'ok' ? ['Working', 'good'] : [health.status === 'degraded' ? 'Slow or partly down' : 'Error', 'bad'];
  const database: [string, BadgeTone] = isReadinessLoading ? ['Checking…', 'none']
    : isReadinessError || !readiness ? ['Not reachable', 'bad']
      : readiness.database?.connected ? ['Connected', 'good'] : ['Not connected', 'bad'];

  return (
    <section className="admin-panel flex flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 text-sm" aria-label="System status">
      <h2 className="font-bold">System status</h2>
      <span className="flex items-center gap-2">Server <Badge tone={server[1]}>{server[0]}</Badge>{health && !isHealthError && <span className="text-xs text-[#5F6E66]">up {uptime(health.uptime)}</span>}</span>
      <span className="flex items-center gap-2">Database <Badge tone={database[1]}>{database[0]}</Badge>{readiness?.database?.latencyMs !== undefined && !isReadinessError && <span className="text-xs text-[#5F6E66]">{readiness.database.latencyMs} ms</span>}</span>
      <button type="button" className="admin-control admin-small ml-auto" onClick={onRefresh}>Check again</button>
    </section>
  );
}
