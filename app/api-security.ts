import { wakeScheduledJobs } from '../lib/scheduler-gate';
import 'server-only';
import { withRequestAuth, currentUser, currentAccount, error, sha256, type Role } from './auth';
import { db } from './database';
import { peopleVisibility } from './people-visibility';
import { requireModule } from './module-access';
import { PanelError } from './panel-server';
import { loginIP } from './login-security';

type Actor = {
  email: string;
  name: string;
  role: Role;
  previewRole?: Role | null;
  accountRole?: Role;
  accountEmail?: string;
  accountName?: string;
  sessionScope?: string;
};
type Handler = (req: Request) => Promise<Response>;
const all: Role[] = ['Administratör', 'Instruktör', 'Handledare', 'Chef'];
const instructors: Role[] = ['Administratör', 'Instruktör'];
const studentReaders: Role[] = ['Administratör', 'Instruktör', 'Chef'];
const graders: Role[] = ['Administratör', 'Instruktör', 'Handledare'];
// Explicit server policy for every exported API operation; missing rules deny access.
const policies: Record<string, Record<string, readonly Role[] | 'public'>> = {
  '/api/login': { POST: 'public' },
  '/api/setup': { GET: 'public', POST: 'public' },
  '/api/session': { GET: 'public', POST: 'public' },
  '/api/logout': { POST: 'public' },
  '/api/me': { GET: all },
  '/api/student-supervisors': { GET: all, POST: instructors },
  '/api/students': { GET: all, POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/moments': { GET: all, POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/assessments': { GET: all, PUT: graders, DELETE: instructors },
  '/api/comments': { GET: all, POST: graders, DELETE: instructors },
  '/api/overview': { GET: instructors },
  '/api/password': { PUT: all },
  '/api/order': { POST: instructors },
  '/api/moment-visibility': { POST: instructors },
  '/api/module-access': { GET: studentReaders, POST: ['Administratör'] },
  '/api/planning/test-mail': { POST: ['Administratör'] },
  '/api/planning': { GET: studentReaders, POST: studentReaders, PUT: instructors, DELETE: instructors },
  '/api/moment-transfer': { POST: instructors },
  '/api/grundschema': { GET: instructors, POST: instructors },
  '/api/panel': { GET: instructors, POST: instructors },
  '/api/notifications': { GET: all, POST: all },
  '/api/notification-preferences': { GET: all, POST: all },
  '/api/admin/people-visibility': { GET: ['Administratör'], POST: ['Administratör'] },
  '/api/admin/planning-notifications': { GET: ['Administratör'], POST: ['Administratör'] },
  '/api/admin/notifications': { GET: ['Administratör'], POST: ['Administratör'] },
  '/api/admin/database': { GET: ['Administratör'] },
  '/api/notes': { GET: instructors, PUT: instructors },
  '/api/admin/role-preview': { POST: ['Administratör'] },
  '/api/users/block': { POST: ['Administratör'] },
  '/api/planning-guide': { GET: ['Administratör', 'Instruktör', 'Chef'] },
  '/api/planning/export': { GET: studentReaders },
  '/api/users': { GET: ['Administratör'], POST: ['Administratör'], PUT: ['Administratör'], DELETE: ['Administratör'] },
  '/api/people/move': { POST: instructors },
  '/api/kp/assessments': { GET: studentReaders, PUT: instructors, POST: instructors, DELETE: instructors },
  '/api/kp/templates': { GET: studentReaders, POST: instructors, DELETE: instructors },
  '/api/exam/assessments': {
    GET: studentReaders,
    PUT: instructors,
    POST: instructors,
    PATCH: instructors,
    DELETE: instructors,
  },
  '/api/exam/templates': { GET: studentReaders, POST: instructors, DELETE: instructors },
  '/api/personnel': { GET: instructors, POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/personnel/followups': { GET: instructors, POST: instructors, DELETE: instructors },
  '/api/personnel/drafts': { GET: instructors, PUT: instructors, DELETE: instructors },
  '/api/personnel/moments': { GET: instructors, POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/personnel/operational-categories': {
    POST: instructors,
    PUT: instructors,
    PATCH: instructors,
    DELETE: instructors,
  },
  '/api/personnel/simulator-moments': { POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/personnel/scenarios': { GET: instructors, POST: instructors, PUT: instructors, DELETE: instructors },
  '/api/personnel/annual': { GET: instructors, PUT: instructors },
  '/api/personnel/responsibles': { GET: instructors },
  '/api/personnel/student-history': { GET: instructors, DELETE: instructors },
  '/api/admin/activity': { GET: ['Administratör'], POST: ['Administratör'] },
  '/api/admin/activity/restore': { POST: ['Administratör'] },
  '/api/admin/backups/googledrive': { POST: ['Administratör'] },
  '/api/admin/backups/googledrive/callback': { GET: ['Administratör'] },
  '/api/admin/backups': { GET: ['Administratör'], POST: ['Administratör'] },
  '/api/admin/iu-reset': { POST: ['Administratör'] },
};
function privateResponse(response: Response) {
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  const vary = response.headers.get('Vary');
  response.headers.set('Vary', vary ? vary + ', Cookie' : 'Cookie');
  return response;
}
// Explicit public origins survive Netlify's internal request URL rewriting.
// Forwarded/Host headers are client-controlled and are not an origin allowlist.
function siteOrigin(value: string) {
  try {
    const url = new URL(value);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
function foreignMutation(req: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return false;
  if (req.headers.get('sec-fetch-site') === 'cross-site') return true;
  const value = req.headers.get('origin');
  if (!value) return false; // SameSite=Strict cookies and originless JSON clients remain supported.
  const origin = siteOrigin(value);
  if (!origin) return true;
  const allowed = new Set([new URL(req.url).origin]);
  const configured = [
    'https://handledare.netlify.app', // This application's published address.
    process.env.APP_ORIGIN,
    process.env.URL,
    process.env.DEPLOY_URL,
    process.env.DEPLOY_PRIME_URL,
  ];
  for (const value of configured) {
    if (!value) continue;
    for (const entry of value.split(',')) {
      const candidate = siteOrigin(entry.trim());
      if (candidate) allowed.add(candidate);
    }
  }
  return !allowed.has(origin);
}
async function securityEvent(req: Request, route: string, actor: Actor | null, action: string, reason: string) {
  let attempted = '';
  if (route === '/api/login' && ['Misslyckad inloggning', 'Inloggning spärrad', 'Åtkomst nekad'].includes(action)) {
    const input = await req
      .clone()
      .json()
      .catch(() => null);
    if (typeof input?.username === 'string') attempted = input.username.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80);
  }
  const now = Date.now();
  // Only the attempted username is read for failed logins; never passwords, tokens or raw IP.
  // Identical events from one account/connection are grouped per minute to
  // bound unauthenticated log flooding. ON CONFLICT is atomic across functions.
  const id =
    'security-' +
    (await sha256(
      JSON.stringify([
        Math.floor(now / 60000),
        actor?.accountEmail || actor?.email || '',
        actor?.previewRole || '',
        loginIP(req),
        req.method,
        route,
        action,
        reason,
        attempted,
      ]),
    ));
  await db
    .prepare(
      'INSERT INTO activity_log(id,occurred_at,actor_email,actor_name,actor_role,action,area,target) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
    )
    .bind(
      id,
      now,
      actor?.accountEmail || actor?.email || '',
      actor?.accountName || actor?.name || 'Ej inloggad',
      actor?.accountRole || actor?.role || '',
      action,
      'Säkerhet',
      (actor?.previewRole ? 'Förhandsvisning som ' + actor.previewRole + ' · ' : '') +
        reason +
        (attempted ? ' · Försökt användarnamn: ' + attempted : '') +
        ' · ' +
        req.method +
        ' ' +
        route,
    )
    .run();
}
export function secureApi(route: string, handler: Handler, authenticate?: () => Promise<Actor | null>): Handler {
  return async (req: Request) =>
    withRequestAuth(async () => {
      try {
        const policy = policies[route]?.[req.method];
        const actor =
          policy === 'public'
            ? null
            : authenticate
              ? await authenticate()
              : route === '/api/admin/role-preview'
                ? await currentAccount()
                : await currentUser();
        if (
          actor?.sessionScope === 'planning' &&
          ![
            '/api/me',
            '/api/planning',
            '/api/planning/export',
            '/api/notifications',
            '/api/notification-preferences',
          ].includes(route)
        )
          return privateResponse(error('Planeringsinloggningen gäller bara planeringsappen.', 403));
        if (actor?.sessionScope === 'planning' && route === '/api/planning' && !['GET', 'POST'].includes(req.method))
          return privateResponse(error('Planeringsappen kan bara lämna ändringsförslag.', 403));
        if (foreignMutation(req)) {
          await securityEvent(req, route, actor, 'Åtkomst nekad', 'Begäran från annan webbplats');
          return privateResponse(error('Begäran måste göras från den här webbplatsen.', 403));
        }
        if (!policy || (policy !== 'public' && (!actor || !policy.includes(actor.role)))) {
          // Checking the login state is routine, not an attempted protected action.
          if (route !== '/api/me')
            await securityEvent(
              req,
              route,
              actor,
              'Åtkomst nekad',
              actor ? 'Rollen saknar behörighet' : 'Inloggning saknas eller har gått ut',
            );
          return privateResponse(error('Behörighet saknas', 403));
        }
        if (
          actor?.previewRole &&
          !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
          !['/api/admin/role-preview', '/api/session', '/api/logout'].includes(route)
        ) {
          return privateResponse(error('Förhandsvisningen är skrivskyddad. Avsluta den för att göra ändringar.', 403));
        }
        const gated = {
          '/api/notes': 'notes',
          '/api/grundschema': 'grundschema',
          '/api/planning': 'planning',
        } as const;
        if (actor && route in gated) {
          try {
            await requireModule(actor, gated[route as keyof typeof gated]);
          } catch (e) {
            if (e instanceof PanelError) {
              await securityEvent(req, route, actor, 'Åtkomst nekad', 'Modulen är dold för användaren');
              return privateResponse(error(e.message, e.status));
            }
            throw e;
          }
        }
        const studentsRoutes = [
          '/api/students',
          '/api/student-supervisors',
          '/api/assessments',
          '/api/comments',
          '/api/overview',
          '/api/kp/assessments',
          '/api/exam/assessments',
        ];
        if (actor && (studentsRoutes.includes(route) || route.startsWith('/api/personnel'))) {
          const visible = await peopleVisibility(actor);
          if (studentsRoutes.includes(route) ? !visible.students : !visible.personnel)
            return privateResponse(error('Den här delen är dold för ditt konto.', 403));
        }
        if (actor && route === '/api/people/move') {
          const visible = await peopleVisibility(actor);
          if (!visible.students || !visible.personnel)
            return privateResponse(error('Båda delarna måste vara synliga för att flytta en person.', 403));
        }
        const affectsSchedule =
          (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
            [
              '/api/planning',
              '/api/grundschema',
              '/api/admin/backups',
              '/api/admin/backups/googledrive',
              '/api/users',
              '/api/module-access',
            ].includes(route)) ||
          route === '/api/admin/backups/googledrive/callback';
        // Failure to update wake metadata must be visible and must never silently skip jobs.
        if (affectsSchedule) await wakeScheduledJobs();
        const auditRequest = route === '/api/login' ? req.clone() : req;
        let response: Response;
        try {
          response = await handler(req);
        } finally {
          if (affectsSchedule) await wakeScheduledJobs();
        }

        if (route === '/api/login' && (response.status === 401 || response.status === 429)) {
          await securityEvent(
            auditRequest,
            route,
            null,
            response.status === 429 ? 'Inloggning spärrad' : 'Misslyckad inloggning',
            response.status === 429 ? 'För många inloggningsförsök' : 'Felaktiga inloggningsuppgifter',
          );
        } else if (response.status === 403) {
          await securityEvent(
            auditRequest,
            route,
            actor,
            'Åtkomst nekad',
            'Begäran avvisades av behörighetskontrollen',
          );
        } else if (route === '/api/setup' && req.method === 'POST' && response.ok) {
          await securityEvent(req, route, null, 'Administratör skapad', 'Första administratörskontot skapades');
        }
        return privateResponse(response);
      } catch {
        // Never grant access or expose database errors when checks/logging fail.
        return privateResponse(error('Säkerhetskontrollen kunde inte slutföras. Försök igen.', 503));
      }
    });
}
