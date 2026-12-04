'use client';
import PlanningGuideReader from './planning-guide-reader';
import { useState } from 'react';
import { CircleHelp, Expand, ArrowLeft } from 'lucide-react';
import Modal from './ui-modal';
const guides = [
  { title: 'Elevöversikt', text: 'Hitta elever och öppna en bedömning.', src: '/help/elevoversikt.png' },
  { title: 'Bedömningsvyn', text: 'Områden, sökning och bedömningsnivåer.', src: '/help/bedomning.png' },
  { title: 'Moment och kommentarer', text: 'Läs beskrivningar och lägg till kommentarer.', src: '/help/moment.png' },
];
export default function HelpPopup({ planning = false }: { planning?: boolean }) {
  const [reader, setReader] = useState(false);
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<number | null>(null);
  return (
    <>
      {reader && planning && <PlanningGuideReader onClose={() => setReader(false)} />}
      <button
        className="site-help-trigger"
        type="button"
        aria-label="Hjälp"
        title="Hjälp"
        aria-haspopup="dialog"
        onClick={() => {
          setSelected(null);
          setOpen(true);
        }}
      >
        <CircleHelp size={22} />
      </button>
      {open && (
        <Modal
          className={'help-popup ' + (selected !== null ? 'help-expanded' : '')}
          title={selected === null ? 'Hjälp' : guides[selected].title}
          onClose={() => setOpen(false)}
        >
          {selected === null ? (
            <div className="help-guides">
              {guides.map(g => (
                <section key={g.src}>
                  <h3>{g.title}</h3>
                  <p>{g.text}</p>
                  <button
                    className="help-image"
                    aria-label={'Förstora ' + g.title}
                    onClick={() => setSelected(guides.indexOf(g))}
                  >
                    <img src={g.src} alt={'Guide: ' + g.title} />
                  </button>
                  <button className="secondary" onClick={() => setSelected(guides.indexOf(g))}>
                    <Expand size={17} />
                    Visa större
                  </button>
                </section>
              ))}
              {planning && (
                <section className="help-planning-guide">
                  <h3>Planeringsinstruktion</h3>
                  <button onClick={() => setReader(true)} aria-label="Öppna planeringsinstruktionen">
                    <img src="/api/planning-guide?preview=1" alt="Första sidan av planeringsinstruktionen" />
                  </button>
                  <button className="secondary" onClick={() => setReader(true)}>
                    Öppna instruktionen
                  </button>
                </section>
              )}
            </div>
          ) : (
            <>
              <button className="help-return secondary" onClick={() => setSelected(null)}>
                <ArrowLeft size={17} />
                Alla guider
              </button>
              <div className="help-image-scroll">
                <img src={guides[selected].src} alt={'Guide: ' + guides[selected].title} />
              </div>
            </>
          )}
          <footer>
            <button className="secondary" onClick={() => setOpen(false)}>
              Stäng
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}
