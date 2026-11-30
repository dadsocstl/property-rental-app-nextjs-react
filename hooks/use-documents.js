'use client';

import { refreshDb } from '@/hooks/use-data';
import * as documents from '@/lib/documents';
import { useCallback, useState } from 'react';
import { toast } from 'react-toastify';
import useSWR from 'swr';

const options = { revalidateOnFocus: false };

function useDocQuery(key, fetcher, enabled = true) {
  return useSWR(enabled ? ['db', 'documents', ...key] : null, () => fetcher(), options);
}

export const useDocuments = (filters, enabled = true) =>
  useDocQuery(['list', JSON.stringify(filters ?? {})], () => documents.listDocuments(filters), enabled);
export const useDocumentVersions = (id) =>
  useDocQuery(['versions', id], () => documents.listDocumentVersions(id));
export const useDocumentShares = (id) =>
  useDocQuery(['shares', id], () => documents.listDocumentShares(id));
export const useShareTargets = () => useDocQuery(['targets'], () => documents.listShareTargets());
export const useDocumentLinks = () => useDocQuery(['links'], () => documents.listDocumentLinks());
export const useExpiringDocuments = (days = 60) =>
  useDocQuery(['expiring', days], () => documents.listExpiringDocuments({ days }));
export const useReceiptSummary = (filters) =>
  useDocQuery(['receipts', JSON.stringify(filters ?? {})], () => documents.receiptSummary(filters));

export function useDocumentAction() {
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
