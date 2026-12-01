'use client';

import * as escrow from '@/lib/escrow';
import useSWR from 'swr';

const options = { revalidateOnFocus: false };
// Keys start with 'db' so refreshDb() (run after every mutation by useAdminAction) revalidates these too.
const useEscrowQuery = (key, fetcher) => useSWR(key ? ['db', 'escrow', ...key] : null, () => fetcher(), options);

export const useEscrowConfig = () => useEscrowQuery(['config'], escrow.getEscrowConfig);
export const useEscrowOverview = () => useEscrowQuery(['overview'], escrow.getEscrowOverview);
export const useEscrowProject = (id) => useEscrowQuery(id && ['project', String(id)], () => escrow.getEscrowProject(Number(id)));
export const useContractors = () => useEscrowQuery(['contractors'], escrow.getContractors);
export const useContractorPortal = (enabled = true) => useEscrowQuery(enabled && ['portal'], escrow.getContractorPortal);
