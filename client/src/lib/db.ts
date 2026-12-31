import Dexie, { type Table } from 'dexie';
import type { DashboardResponseDTO } from './shared';

interface CachedPayload {
  key: string;
  data: unknown;
  updatedAt: string;
}

class OrbitLocalDB extends Dexie {
  cache!: Table<CachedPayload, string>;
  constructor() {
    super('orbit-local-db');
    this.version(1).stores({ cache: 'key, updatedAt' });
  }
}

export const localDb = typeof window !== 'undefined' ? new OrbitLocalDB() : null;

export async function saveDashboardCache(data: DashboardResponseDTO): Promise<void> {
  if (!localDb) return;
  await localDb.cache.put({ key: 'dashboard', data, updatedAt: new Date().toISOString() });
}

export async function getDashboardCache(): Promise<DashboardResponseDTO | null> {
  if (!localDb) return null;
  const row = await localDb.cache.get('dashboard');
  return (row?.data as DashboardResponseDTO) ?? null;
}

export async function clearPrivateLocalData(): Promise<void> {
  if (!localDb) return;
  await localDb.cache.clear();
}
