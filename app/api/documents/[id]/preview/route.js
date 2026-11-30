import { signedDocumentResponse } from '@/lib/server/document-urls';

export const runtime = 'nodejs';

export async function GET(request, ctx) {
  return signedDocumentResponse(request, { ...ctx, download: false });
}
