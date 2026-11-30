'use server';

import * as core from '@/lib/core/documents';
import { runAction } from '@/lib/server/action';

export async function listDocuments(...args) {
  return runAction(() => core.listDocuments(...args));
}
export async function getDocument(...args) {
  return runAction(() => core.getDocument(...args));
}
export async function listDocumentVersions(...args) {
  return runAction(() => core.listDocumentVersions(...args));
}
export async function listShareTargets(...args) {
  return runAction(() => core.listShareTargets(...args));
}
export async function listDocumentLinks(...args) {
  return runAction(() => core.listDocumentLinks(...args));
}
export async function createDocumentRecord(...args) {
  return runAction(() => core.createDocumentRecord(...args));
}
export async function addDocumentVersion(...args) {
  return runAction(() => core.addDocumentVersion(...args));
}
export async function updateDocument(...args) {
  return runAction(() => core.updateDocument(...args));
}
export async function softDeleteDocument(...args) {
  return runAction(() => core.softDeleteDocument(...args));
}
export async function restoreDocument(...args) {
  return runAction(() => core.restoreDocument(...args));
}
export async function shareDocument(...args) {
  return runAction(() => core.shareDocument(...args));
}
export async function listDocumentShares(...args) {
  return runAction(() => core.listDocumentShares(...args));
}
export async function revokeDocumentShare(...args) {
  return runAction(() => core.revokeDocumentShare(...args));
}
export async function listExpiringDocuments(...args) {
  return runAction(() => core.listExpiringDocuments(...args));
}
export async function receiptSummary(...args) {
  return runAction(() => core.receiptSummary(...args));
}
