'use client';
import { useEffect, useState } from 'react';
import { Database } from 'lucide-react';
type Status = {
  provider: 'netlify' | 'custom' | 'none';
  context: string;
  tracking: boolean;
  expected: number;
  latestExpected: string;
  latestApplied: string;
  pending: string[];
  unknown: string[];
};
const providerText = {
  netlify: 'Netlify Database',
  custom: 'Egen PostgreSQL (DATABASE_URL)',
  none: 'Ingen databas konfigurerad',
};
const contextText: Record<string, string> = {
  production: 'Riktiga sajten',
  'deploy-preview': 'Testversion (Deploy Preview)',
  'branch-deploy': 'Grenversion',
  local: 'Lokal utveckling',
};
/** Shows the database version the code expects and whether every migration has been applied. */
export default function AdminDatabaseStatus() {
  const [status, setStatus] = useState<Status | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    fetch('/api/admin/database')
      .then(async r => {
        const v = await r.json();
        if (!r.ok) throw Error(v.error || 'Kunde inte läsa databasens status');
        setStatus(v);
      })
      .catch(e => setError((e as Error).message));
  }, []);
  const version = (name: string) => name.slice(0, 4) || '–';
  const ok = status && status.tracking && !status.pending.length;
  return (
    <section className="personnelcard admindatabase">
      <h2>
        <Database size={19} /> Databas
      </h2>
      {error ? (
        <p className="formerror">{error}</p>
      ) : !status ? (
        <p>Läser databasens status…</p>
      ) : (
        <>
          <p className={'admindatabasestate ' + (ok ? 'ok' : 'warn')}>
            {ok
              ? `Version ${version(status.latestApplied)} · alla ${status.expected} migreringar är körda`
              : !status.tracking
                ? `Databasversionen är okänd: migrering ${version(status.latestExpected)} har inte körts ännu.`
                : `${status.pending.length} ${status.pending.length === 1 ? 'migrering väntar' : 'migreringar väntar'} (databasen är på version ${version(status.latestApplied)}, koden behöver ${version(status.latestExpected)})`}
          </p>
          {!ok && status.pending.length > 0 && (
            <ul className="admindatabasepending">
              {status.pending.slice(-10).map(name => (
                <li key={name}>
                  <code>{name}</code>
                </li>
              ))}
            </ul>
          )}
          {!ok && (
            <p className="admindatabasehelp">
              {status.provider === 'netlify'
                ? 'Netlify kör migreringarna automatiskt vid nästa driftsättning av den riktiga sajten. Kontrollera byggloggen om de inte körs.'
                : 'Kör de väntande filerna i netlify/database/migrations i nummerordning mot databasen.'}
            </p>
          )}
          <dl className="admindatabasefacts">
            <dt>Databas</dt>
            <dd>{providerText[status.provider]}</dd>
            <dt>Version av sajten</dt>
            <dd>{contextText[status.context] || status.context}</dd>
            {status.provider === 'netlify' && status.context !== 'production' && (
              <>
                <dt>Testdata</dt>
                <dd>Egen kopia av databasen, skild från den riktiga sajten</dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  );
}

/** Test versions (Deploy Preview) say whether they write to their own copy of the database. */
export function TestVersionBanner({
  deployment,
}: {
  deployment?: { context: string; database: 'netlify' | 'custom' | 'none' };
}) {
  if (!deployment || !['deploy-preview', 'branch-deploy'].includes(deployment.context)) return null;
  return (
    <div className={'testversionbanner ' + (deployment.database === 'netlify' ? 'separate' : 'shared')} role="status">
      {deployment.database === 'netlify'
        ? 'Testversion · använder en egen kopia av databasen. Det du ändrar här påverkar inte den riktiga sajten.'
        : 'Testversion · använder samma databas som den riktiga sajten. Det du ändrar här syns även där.'}
    </div>
  );
}
