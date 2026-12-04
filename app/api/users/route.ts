import { secureApi } from '../../api-security';
import { auditMutation } from '../../activity-log';
import { db } from '../../database';
import { currentUser, error, passwordHash, randomToken } from '../../auth';
export const dynamic = 'force-dynamic';
async function GETEndpoint() {
  try {
    const u = await currentUser();
    if (u?.role !== 'Administratör') return error('Behörighet saknas', 403);
    const { results } = await db
      .prepare(
        'SELECT email,username,name,role,created_at AS createdAt,login_blocked_at AS blockedAt FROM users WHERE disabled_at IS NULL ORDER BY name COLLATE NOCASE',
      )
      .all();
    return Response.json(results);
  } catch {
    return error('Kunde inte läsa användare', 503);
  }
}
async function POSTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (u?.role !== 'Administratör') return error('Behörighet saknas', 403);
    const { username, name, role, password } = (await req.json()) as {
      username: unknown;
      name: unknown;
      role: unknown;
      password: unknown;
    };
    if (
      typeof username !== 'string' ||
      !/^[a-zA-Z0-9._-]{3,40}$/.test(username) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 120 ||
      !['Instruktör', 'Handledare', 'Chef'].includes(String(role)) ||
      typeof password !== 'string' ||
      password.length < 12 ||
      password.length > 200
    )
      return error('Ange namn, användarnamn, roll och lösenord på minst 12 tecken', 400);
    const normalized = username.toLowerCase(),
      salt = randomToken(),
      hash = await passwordHash(password, salt),
      email = normalized + '@local.invalid';
    await db
      .prepare(
        'INSERT INTO users(email,username,name,role,password_hash,password_salt,created_at) VALUES(?,?,?,?,?,?,?)',
      )
      .bind(email, normalized, name.trim(), role, hash, salt, Date.now())
      .run();
    return Response.json({ username: normalized, name: name.trim(), role, email });
  } catch {
    return error('Kunde inte skapa användaren. Kontrollera om användarnamnet redan finns.', 400);
  }
}
async function PUTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (u?.role !== 'Administratör') return error('Behörighet saknas', 403);
    const { username, name, role, password } = (await req.json()) as {
      username: unknown;
      name: unknown;
      role: unknown;
      password: unknown;
    };
    if (
      typeof username !== 'string' ||
      !/^[a-zA-Z0-9._-]{3,40}$/.test(username) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 120 ||
      !['Instruktör', 'Handledare', 'Chef'].includes(String(role)) ||
      !(password === undefined || (typeof password === 'string' && password.length >= 12 && password.length <= 200))
    )
      return error('Ogiltiga användaruppgifter', 400);
    const normalized = username.toLowerCase();
    const previous = await db
      .prepare('SELECT role FROM users WHERE username=? AND disabled_at IS NULL FOR UPDATE')
      .bind(normalized)
      .first<{ role: string }>();
    let result;
    if (password) {
      const salt = randomToken(),
        hash = await passwordHash(password, salt);
      result = await db
        .prepare(
          'UPDATE users SET name=?,role=?,password_hash=?,password_salt=? WHERE username=? AND role<>? AND disabled_at IS NULL',
        )
        .bind(name.trim(), role, hash, salt, normalized, 'Administratör')
        .run();
      await db
        .prepare('DELETE FROM sessions WHERE user_email=(SELECT email FROM users WHERE username=?)')
        .bind(normalized)
        .run();
    } else
      result = await db
        .prepare('UPDATE users SET name=?,role=? WHERE username=? AND role<>? AND disabled_at IS NULL')
        .bind(name.trim(), role, normalized, 'Administratör')
        .run();
    if (!result.meta.changes) return error('Användaren finns inte', 404);
    if (!password && previous?.role !== role)
      await db
        .prepare('DELETE FROM sessions WHERE user_email=(SELECT email FROM users WHERE username=?)')
        .bind(normalized)
        .run();
    return Response.json({ username: normalized, name: name.trim(), role, email: normalized + '@local.invalid' });
  } catch {
    return error('Kunde inte ändra användaren', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (u?.role !== 'Administratör') return error('Behörighet saknas', 403);
    const { username } = (await req.json()) as { username: unknown };
    if (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) return error('Användare saknas', 400);
    const normalized = username.toLowerCase();
    const result = await db
      .prepare(
        'UPDATE users SET disabled_at=?,password_hash=NULL,password_salt=NULL WHERE username=? AND role<>? AND disabled_at IS NULL AND disabled_at IS NULL',
      )
      .bind(Date.now(), normalized, 'Administratör')
      .run();
    if (!result.meta.changes) return error('Användaren finns inte eller kan inte tas bort', 404);
    await db
      .prepare('DELETE FROM sessions WHERE user_email=(SELECT email FROM users WHERE username=?)')
      .bind(normalized)
      .run();
    return Response.json({ ok: true });
  } catch {
    return error('Kunde inte ta bort användaren', 503);
  }
}

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'Användare');

const PUTEndpoint = (req: Request) => auditMutation(req, PUTHandler, 'Användare');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Användare');

export const GET = secureApi('/api/users', GETEndpoint);
export const POST = secureApi('/api/users', POSTEndpoint);
export const PUT = secureApi('/api/users', PUTEndpoint);
export const DELETE = secureApi('/api/users', DELETEEndpoint);
