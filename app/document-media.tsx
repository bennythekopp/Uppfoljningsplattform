'use client';
import { useState } from 'react';
import type { Editor } from '@tiptap/react';
const pictures = [
  ['train', 'Tåg', 'Järnväg'],
  ['rail', 'Räls', 'Järnväg'],
  ['signal', 'Signal', 'Järnväg'],
  ['book', 'Bok', 'Utbildning'],
  ['calendar', 'Kalender', 'Planering'],
  ['info', 'Information', 'Information'],
  ['warning', 'Varning', 'Information'],
  ['bubble', 'Pratbubbla', 'Information'],
  ['arrow', 'Pil åt höger', 'Former och pilar'],
  ['check', 'Bock', 'Former och pilar'],
  ['logo', 'TC Boden', 'Järnväg'],
];
const emojis = [
  ['🚆 🚂 🚉 🚦 🛤️', 'Järnväg'],
  ['📚 📖 🎓 ✏️ 📝 🧑‍🏫', 'Utbildning'],
  ['📅 🗓️ ⏰ ✅ 📌 🔔', 'Planering'],
  ['ℹ️ ⚠️ ❗ 💬 📢 💡', 'Information'],
  ['⬅️ ➡️ ⬆️ ⬇️ ↗️ 🔵 🔴 🟩', 'Former och pilar'],
  ['🎄 🎅 🤶 🎁 ⛄ ❄️ 🎆 🎇 🥂 🎉 🐣 🐥 🐰 🥚 🌷 🎃 👻 🦇 🕸️ 🌸 🌿 ☀️ 🇸🇪 🎂 🎈 ❤️', 'Högtider och firande'],
];
export default function DocumentMedia({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState<'pictures' | 'emojis'>('pictures'),
    [query, setQuery] = useState(''),
    [category, setCategory] = useState('Alla'),
    [error, setError] = useState('');
  const categories = [
    'Alla',
    'Järnväg',
    'Utbildning',
    'Planering',
    'Information',
    'Former och pilar',
    'Högtider och firande',
  ];
  async function insertPicture(id: string, name: string) {
    try {
      const res = await fetch(id === 'logo' ? '/logo.png' : '/document-art/' + id + '.png');
      if (!res.ok) throw Error('Bilden kunde inte hämtas.');
      const blob = await res.blob(),
        bitmap = await createImageBitmap(blob),
        width = id === 'logo' ? 180 : 120,
        height = Math.round((width * bitmap.height) / bitmap.width);
      bitmap.close();
      const reader = new FileReader();
      reader.onload = () => {
        editor
          .chain()
          .focus()
          .insertContent({ type: 'image', attrs: { src: reader.result, alt: name, width, height, align: 'left' } })
          .run();
        setOpen(false);
      };
      reader.readAsDataURL(blob);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const match = (text: string) => text.toLocaleLowerCase('sv').includes(query.toLocaleLowerCase('sv'));
  return (
    <span className="document-media">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onMouseDown={e => e.preventDefault()}
        onClick={() => setOpen(v => !v)}
      >
        Infoga ▾
      </button>
      {open && (
        <section className="document-media-picker" role="dialog" aria-label="Bilder och emojis">
          <header>
            <strong>Bilder och emojis</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="Stäng bilder och emojis">
              ×
            </button>
          </header>
          <nav>
            <button type="button" aria-pressed={mode === 'pictures'} onClick={() => setMode('pictures')}>
              Bilder
            </button>
            <button type="button" aria-pressed={mode === 'emojis'} onClick={() => setMode('emojis')}>
              Emojis
            </button>
          </nav>
          <input
            autoFocus
            aria-label="Sök bilder och emojis"
            placeholder="Sök bilder och emojis"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <select aria-label="Kategori" value={category} onChange={e => setCategory(e.target.value)}>
            {categories.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {mode === 'pictures' ? (
            <div className="document-media-grid">
              {pictures
                .filter(([, name, cat]) => (category === 'Alla' || cat === category) && match(name + ' ' + cat))
                .map(([id, name]) => (
                  <button type="button" key={id} disabled={disabled} onClick={() => void insertPicture(id, name)}>
                    <img src={id === 'logo' ? '/logo.png' : '/document-art/' + id + '.png'} alt="" />
                    <small>{name}</small>
                  </button>
                ))}
            </div>
          ) : (
            <div>
              {emojis
                .filter(
                  ([chars, cat]) =>
                    (category === 'Alla' || cat === category) &&
                    match(
                      cat +
                        ' ' +
                        chars +
                        ' ' +
                        (cat === 'Högtider och firande' ? 'jul nyår påsk halloween midsommar födelsedag firande' : ''),
                    ),
                )
                .map(([chars, cat]) => (
                  <section key={cat}>
                    <h4>{cat}</h4>
                    <div className="document-emoji-grid">
                      {chars.split(' ').map(emoji => (
                        <button
                          type="button"
                          key={emoji}
                          disabled={disabled}
                          aria-label={'Infoga ' + emoji}
                          onClick={() => {
                            editor.chain().focus().insertContent({ type: 'text', text: emoji }).run();
                            setOpen(false);
                          }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <small>Egna bilder kan infogas med bildknappen bredvid Infoga.</small>
        </section>
      )}
    </span>
  );
}
