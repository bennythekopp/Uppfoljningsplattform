import { examResultFields, normalizeExamResults } from './exam-results-values';
import { kpLevels } from './kp-types';
import { examMomentGroups, examOutcomeLabel, type ExamSaved } from './exam-types';
export default function ExamPrint({
  name,
  protocol,
  archived = false,
}: {
  name: string;
  protocol: ExamSaved;
  archived?: boolean;
}) {
  return (
    <article className="printreport kpprint examprint">
      <header className="printhead">
        <div>
          <small>TC BODEN · {archived ? 'ELEVHISTORIK' : 'EXAMENSBEDÖMNING'}</small>
          <h1>{name}</h1>
          <p>Examen · Operativ och Simulator</p>
        </div>
        <div className="printsummary">
          <span className={'followupoutcome ' + protocol.outcome}>{examOutcomeLabel(protocol)}</span>
          {archived && <span>Arkiverat vid flytt till Personal</span>}
        </div>
      </header>
      {examResultFields.some(({ key }) => normalizeExamResults(protocol.examResults)[key] !== null) && (
        <section className="printmoment">
          <h2>Provresultat</h2>
          {examResultFields.map(({ key, label }) => (
            <p key={key}>
              <strong>{label}:</strong>{' '}
              {normalizeExamResults(protocol.examResults)[key] === null
                ? 'Ej angivet'
                : normalizeExamResults(protocol.examResults)[key]!.toLocaleString('sv-SE') + ' %'}
            </p>
          ))}
        </section>
      )}
      {protocol.comment && (
        <section className="printmoment">
          <h2>Kommentar</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{protocol.comment}</p>
        </section>
      )}
      <h2>Genomförandeloggar</h2>
      <div className="examtablewrap">
        <table className="examlogtable">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Del</th>
              <th>Sträcka / scenario</th>
              <th>Ansvarig</th>
            </tr>
          </thead>
          <tbody>
            {protocol.logs.map(l => (
              <tr key={l.id}>
                <td>{l.date}</td>
                <td>{l.part === 'op' ? 'Operativ' : 'Simulator'}</td>
                <td>{l.part === 'op' ? l.route : l.scenarioTitle}</td>
                <td>
                  {l.assessor}
                  {l.coAssessor && ' / ' + l.coAssessor}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {protocol.template
        .filter(
          g =>
            g.part === 'op' ||
            protocol.logs.some(l => l.scenarioId === g.id) ||
            g.moments.some(m => protocol.answers[m.id]),
        )
        .map(g => (
          <section className="printcategory" key={g.id}>
            <h2>{g.part === 'op' ? 'Praktisk kontroll' : 'Simulator · ' + g.title}</h2>
            {examMomentGroups(g).map(category => (
              <section key={category.id}>
                {category.title && <h3>{category.title}</h3>}
                {category.moments.map(m => {
                  const a = protocol.answers[m.id];
                  return (
                    <section className="printmoment" key={m.id}>
                      <div className="printmomenthead">
                        <h3>{m.title}</h3>
                        <strong
                          className={
                            'printlevel ' + { green: 'grön', yellow: 'gul', red: 'röd', '': '' }[a?.level || '']
                          }
                        >
                          {kpLevels.find(l => l.value === a?.level)?.label || 'Ej bedömd'}
                        </strong>
                      </div>
                      {m.children.length > 0 && (
                        <ul className="kpprintchecklist">
                          {m.children.map(c => (
                            <li key={c.id}>
                              {a?.checked.includes(c.id) ? '☑' : '☐'} {c.title}
                            </li>
                          ))}
                        </ul>
                      )}
                      {a?.comment && (
                        <p className="personnelprintcomment">
                          <strong>Kommentar:</strong> {a.comment}
                        </p>
                      )}
                    </section>
                  );
                })}
              </section>
            ))}
          </section>
        ))}
      <footer className="personnelprintfooter">TC Boden · Examen</footer>
    </article>
  );
}
