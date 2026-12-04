import { secureApi } from '../../../api-security';
import { currentUser, error } from '../../../auth';
import { databaseStatus } from '../../../database-info';
export const dynamic = 'force-dynamic';
async function GETEndpoint() {
  try {
    const u = await currentUser();
    if (u?.role !== 'Administratör') return error('Behörighet saknas', 403);
    return Response.json(await databaseStatus());
  } catch {
    return error('Kunde inte läsa databasens status', 503);
  }
}
export const GET = secureApi('/api/admin/database', GETEndpoint);
