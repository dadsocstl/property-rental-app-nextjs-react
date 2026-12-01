'use client';

import { refreshDb } from '@/hooks/use-data';
import * as transparency from '@/lib/transparency';
import { useCallback, useState } from 'react';
import { toast } from 'react-toastify';
import useSWR from 'swr';

const options = { revalidateOnFocus: false };
const useQuery = (key, fetcher, enabled = true) =>
  useSWR(enabled ? ['db', 'transparency', ...key] : null, () => fetcher(), options);

export const useDataSources = () => useQuery(['sources'], () => transparency.listDataSources());
export const useManagementEntities = (q) =>
  useQuery(['entities', q ?? ''], () => transparency.listManagementEntities({ q }));
export const useManagementEntity = (id) =>
  useQuery(['entity', id], () => transparency.getManagementEntity(id), Boolean(id));
export const usePropertyScorecard = (propertyId) =>
  useQuery(['property-scorecard', propertyId], () => transparency.getScorecardForProperty(propertyId), Boolean(propertyId));
export const useFeeBreakdown = (property) =>
  useQuery(['fees', property?._id ?? property?.id], () => transparency.getFeeBreakdown(property), Boolean(property));
export const useFeeComparison = (properties) =>
  useQuery(
    ['fee-compare', (properties ?? []).map((p) => p._id ?? p.id).join(',')],
    () => transparency.compareSavedListingFees(properties),
    (properties ?? []).length > 0
  );
export const usePendingMatches = () => useQuery(['pending-matches'], () => transparency.listPendingMatches());
export const useManagedFees = (propertyId) =>
  useQuery(['managed-fees', propertyId], () => transparency.listManagedListingFees(propertyId), Boolean(propertyId));
export const useDepositLedger = (filters) =>
  useQuery(['deposits', JSON.stringify(filters ?? {})], () => transparency.listDepositLedger(filters));
export const useLeaseScans = () => useQuery(['lease-scans'], () => transparency.listLeaseScans());
export const useLeaseScan = (id) => useQuery(['lease-scan', id], () => transparency.getLeaseScan(id), Boolean(id));
export const useMatchingCatalog = () =>
  useQuery(['matching-catalog'], () => transparency.listEntitiesAndPropertiesForMatching());

export function useTransparencyAction() {
  const [pending, setPending] = useState(false);
  const run = useCallback(async (action) => {
    setPending(true);
    try {
      const result = await action();
      await refreshDb();
      if (result?.message) toast.success(result.message);
      return result ?? true;
    } catch (error) {
      toast.error(error.message);
      return null;
    } finally {
      setPending(false);
    }
  }, []);
  return { run, pending };
}
