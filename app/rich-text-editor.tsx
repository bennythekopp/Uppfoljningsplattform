'use client';
import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  ListChecks,
  Link as LinkIcon,
  Image as ImageIcon,
  Table as TableIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from 'lucide-react';
import DocumentStyleMenu from './document-style-menu';
import DocumentMedia from './document-media';
import { documentExtensions } from './document-extensions';
import { commonDocumentFonts, otherDocumentFonts } from './document-fonts';
function findText(editor: Editor, needle: string) {
  const hits: { from: number; to: number }[] = [];
  if (!needle) return hits;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const text = node.textBetween(0, node.content.size, '', '\uFFFC');
    let index = text.indexOf(needle);
    while (index >= 0) {
      hits.push({ from: pos + 1 + index, to: pos + 1 + index + needle.length });
      index = text.indexOf(needle, index + Math.max(1, needle.length));
    }
    return false;
  });
  return hits;
}
/** Rich text editor used by Anteckningar. */
export function RichDocument({
  session,
  disabled,
  search,
  onEditor,
  onSelection,
}: {
  session: { doc: Y.Doc };
  disabled: boolean;
  search: boolean;
  onEditor: (e: Editor | null) => void;
  onSelection: (q: string) => void;
}) {
  const [needle, setNeedle] = useState(''),
    [replacement, setReplacement] = useState(''),
    [searchMessage, setSearchMessage] = useState('');
  const editor = useEditor(
    {
      extensions: [...documentExtensions(), Collaboration.configure({ document: session.doc, field: 'notes' })],
      immediatelyRender: false,
      shouldRerenderOnTransaction: true,
      editable: !disabled,
      editorProps: {
        attributes: { class: 'document-prose', lang: 'sv', spellcheck: 'true', 'aria-label': 'Anteckningstext' },
      },
      onSelectionUpdate: ({ editor }) => {
        const { from, to } = editor.state.selection;
        onSelection(editor.state.doc.textBetween(from, to, ' ').slice(0, 5000));
      },
    },
    [session],
  );
  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor]);
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  if (!editor) return <p>Läser dokumenttext…</p>;
  const button = (label: string, icon: React.ReactNode, action: () => unknown, active = false) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={e => e.preventDefault()}
      onClick={() => action()}
    >
      {icon}
    </button>
  );
  async function image(file: File) {
    if (file.size > 4000000) {
      alert('Välj en bild under 4 MB.');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('Välj PNG, JPEG eller WebP.');
      return;
    }
    try {
      const bitmap = await createImageBitmap(file),
        canvas = document.createElement('canvas'),
        scale = Math.min(1, 1200 / bitmap.width);
      canvas.width = bitmap.width * scale;
      canvas.height = bitmap.height * scale;
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const src = canvas.toDataURL('image/png');
      if (src.length > 900000) {
        alert('Bilden är för stor efter bearbetning. Välj en mindre bild.');
        return;
      }
      editor!
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: {
            src,
            alt: file.name,
            width: Math.min(canvas.width, 460),
            height: Math.round((Math.min(canvas.width, 460) * canvas.height) / canvas.width),
            align: 'left',
          },
        })
        .run();
    } catch {
      alert('Bilden kunde inte läsas.');
    }
  }
  return (
    <>
      <div className="document-formatbar">
        {button('Ångra', <Undo2 size={17} />, () => editor.chain().focus().undo().run())}
        {button('Gör om', <Redo2 size={17} />, () => editor.chain().focus().redo().run())}
        <DocumentStyleMenu editor={editor} disabled={disabled} />
        <select
          aria-label="Teckensnitt"
          title="Typsnitt visas om det finns på enheten. Saknade typsnitt ersätts av webbläsaren. Det valda namnet följer med till Word."
          disabled={disabled}
          value={editor.getAttributes('textStyle').fontFamily || 'Arial'}
          onChange={e => editor.chain().focus().setFontFamily(e.target.value).run()}
        >
          <optgroup label="Vanliga dokumenttypsnitt">
            {commonDocumentFonts.map(f => (
              <option value={f} key={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </optgroup>
          <optgroup label="Fler Office- och Windows-typsnitt">
            {otherDocumentFonts.map(f => (
              <option value={f} key={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </optgroup>
        </select>
        <select
          aria-label="Textstorlek"
          disabled={disabled}
          value={editor.getAttributes('textStyle').fontSize || '12pt'}
          onChange={e => editor.chain().focus().setFontSize(e.target.value).run()}
        >
          {[8, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48].map(n => (
            <option value={n + 'pt'} key={n}>
              {n}
            </option>
          ))}
        </select>
        {button('Fet', <Bold size={17} />, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
        {button(
          'Kursiv',
          <Italic size={17} />,
          () => editor.chain().focus().toggleItalic().run(),
          editor.isActive('italic'),
        )}
        {button(
          'Understruken',
          <Underline size={17} />,
          () => editor.chain().focus().toggleUnderline().run(),
          editor.isActive('underline'),
        )}
        <label title="Textfärg" className="document-color">
          <span>A</span>
          <input
            type="color"
            aria-label="Textfärg"
            disabled={disabled}
            value={
              /^#[a-f\d]{6}$/i.test(editor.getAttributes('textStyle').color || '')
                ? editor.getAttributes('textStyle').color
                : '#292929'
            }
            onChange={e => editor.chain().focus().setColor(e.target.value).run()}
          />
        </label>
        <label className="document-color" title="Bakgrundsfärg">
          <span>▰</span>
          <input
            type="color"
            aria-label="Bakgrundsfärg"
            disabled={disabled}
            value={
              /^#[a-f\d]{6}$/i.test(editor.getAttributes('textStyle').backgroundColor || '')
                ? editor.getAttributes('textStyle').backgroundColor
                : '#ffff00'
            }
            onChange={e => editor.chain().focus().setBackgroundColor(e.target.value).run()}
          />
        </label>
        {button(
          'Genomstruken',
          <span>
            <s>S</s>
          </span>,
          () => editor.chain().focus().toggleStrike().run(),
          editor.isActive('strike'),
        )}
        {button(
          'Upphöjd',
          <span>x²</span>,
          () => editor.chain().focus().toggleSuperscript().run(),
          editor.isActive('superscript'),
        )}
        {button(
          'Nedsänkt',
          <span>x₂</span>,
          () => editor.chain().focus().toggleSubscript().run(),
          editor.isActive('subscript'),
        )}
        {button('Rensa formatering', <span>Tx</span>, () => editor.chain().focus().unsetAllMarks().clearNodes().run())}
        <select
          aria-label="Radavstånd"
          disabled={disabled}
          value={editor.getAttributes('paragraph').lineHeight || '1.5'}
          onChange={e =>
            editor
              .chain()
              .focus()
              .updateAttributes(editor.isActive('heading') ? 'heading' : 'paragraph', { lineHeight: e.target.value })
              .run()
          }
        >
          {['1', '1.15', '1.5', '2', '2.5', '3'].map(n => (
            <option key={n} value={n}>
              Radavstånd {n}
            </option>
          ))}
        </select>
        {(['spaceBefore', 'spaceAfter'] as const).map(key => (
          <label key={key}>
            {key === 'spaceBefore' ? 'Före' : 'Efter'}
            <input
              aria-label={key === 'spaceBefore' ? 'Styckeavstånd före i punkter' : 'Styckeavstånd efter i punkter'}
              type="number"
              min={0}
              max={120}
              disabled={disabled}
              value={
                editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph')[key] ??
                (key === 'spaceAfter' ? 8 : 0)
              }
              onChange={e => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n) && n >= 0 && n <= 120)
                  editor
                    .chain()
                    .focus()
                    .updateAttributes(editor.isActive('heading') ? 'heading' : 'paragraph', { [key]: n })
                    .run();
              }}
            />
          </label>
        ))}
        {button('Marginaljustera', <span>☰</span>, () => editor.chain().focus().setTextAlign('justify').run())}
        {button('Öka indrag', <span>→</span>, () =>
          editor
            .chain()
            .focus()
            .updateAttributes(editor.isActive('heading') ? 'heading' : 'paragraph', {
              indent: Math.min(
                8,
                Number(editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').indent || 0) + 1,
              ),
            })
            .run(),
        )}
        {button('Minska indrag', <span>←</span>, () =>
          editor
            .chain()
            .focus()
            .updateAttributes(editor.isActive('heading') ? 'heading' : 'paragraph', {
              indent: Math.max(
                0,
                Number(editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').indent || 0) - 1,
              ),
            })
            .run(),
        )}
        {button('Sidbrytning', <span>↵</span>, () => editor.chain().focus().insertContent({ type: 'pageBreak' }).run())}
        {button('Specialtecken', <span>Ω</span>, () => {
          const text = prompt('Infoga specialtecken', '§');
          if (text) editor.chain().focus().insertContent({ type: 'text', text }).run();
        })}
        {button('Vänsterställ', <AlignLeft size={17} />, () => editor.chain().focus().setTextAlign('left').run())}
        {button('Centrera', <AlignCenter size={17} />, () => editor.chain().focus().setTextAlign('center').run())}
        {button('Högerställ', <AlignRight size={17} />, () => editor.chain().focus().setTextAlign('right').run())}
        {button(
          'Punktlista',
          <List size={17} />,
          () => editor.chain().focus().toggleBulletList().run(),
          editor.isActive('bulletList'),
        )}
        {button(
          'Numrerad lista',
          <ListOrdered size={17} />,
          () => editor.chain().focus().toggleOrderedList().run(),
          editor.isActive('orderedList'),
        )}
        {button(
          'Checklista',
          <ListChecks size={17} />,
          () => editor.chain().focus().toggleTaskList().run(),
          editor.isActive('taskList'),
        )}
        {button('Infoga länk', <LinkIcon size={17} />, () => {
          const href = prompt('Länk (https:// eller mailto:)', editor.getAttributes('link').href || 'https://');
          if (href === null) return;
          if (!href) editor.chain().focus().unsetLink().run();
          else if (/^(https?:\/\/|mailto:)/i.test(href)) editor.chain().focus().setLink({ href }).run();
          else alert('Ange en https-, http- eller mailto-länk.');
        })}
        <DocumentMedia editor={editor} disabled={disabled} />
        <label className="document-file-button" title="Infoga bild">
          <ImageIcon size={17} />
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Infoga bild"
            disabled={disabled}
            onChange={e => {
              if (e.target.files?.[0]) void image(e.target.files[0]);
              e.target.value = '';
            }}
          />
        </label>
        {editor.isActive('image') && (
          <>
            <label>
              Bildbredd
              <input
                type="number"
                aria-label="Bildbredd i pixlar"
                min={24}
                max={1600}
                value={editor.getAttributes('image').width || 240}
                disabled={disabled}
                onChange={e => {
                  const attrs = editor.getAttributes('image'),
                    width = Number(e.target.value);
                  if (width >= 24 && width <= 1600)
                    editor
                      .chain()
                      .focus()
                      .updateAttributes('image', {
                        width,
                        height: Math.round((width * (attrs.height || attrs.width || 240)) / (attrs.width || 240)),
                      })
                      .run();
                }}
              />
            </label>
            <select
              aria-label="Bildplacering"
              disabled={disabled}
              value={editor.getAttributes('image').align || 'left'}
              onChange={e => editor.chain().focus().updateAttributes('image', { align: e.target.value }).run()}
            >
              <option value="left">Bild till vänster</option>
              <option value="center">Bild i mitten</option>
              <option value="right">Bild till höger</option>
            </select>
          </>
        )}
        {button('Infoga tabell', <TableIcon size={17} />, () =>
          editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        )}
        {editor.isActive('table') && (
          <>
            <button disabled={disabled} onClick={() => editor.chain().focus().mergeCells().run()}>
              Sammanfoga celler
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().splitCell().run()}>
              Dela cell
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                const color = prompt('Cellfärg (#RRGGBB)', '#eeeeee');
                if (color && /^#[a-f\d]{6}$/i.test(color))
                  editor.chain().focus().setCellAttribute('backgroundColor', color).run();
              }}
            >
              Cellfärg
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().addRowAfter().run()}>
              + Rad
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().addColumnAfter().run()}>
              + Kolumn
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().deleteRow().run()}>
              Ta bort rad
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().deleteColumn().run()}>
              Ta bort kolumn
            </button>
            <button disabled={disabled} onClick={() => editor.chain().focus().deleteTable().run()}>
              Ta bort tabell
            </button>
          </>
        )}
      </div>
      {search && (
        <div className="document-search">
          <input
            aria-label="Sök text"
            placeholder="Sök text"
            value={needle}
            onChange={e => setNeedle(e.target.value)}
          />
          <input
            aria-label="Ersätt med"
            placeholder="Ersätt med"
            value={replacement}
            onChange={e => setReplacement(e.target.value)}
          />
          <button
            onClick={() => {
              const hits = findText(editor, needle),
                current = editor.state.selection.to,
                next = hits.find(h => h.from >= current) || hits[0];
              if (next) editor.chain().focus().setTextSelection(next).run();
              setSearchMessage(hits.length + ' träffar');
            }}
          >
            Sök nästa
          </button>
          <button
            disabled={disabled || !needle}
            onClick={() => {
              const hits = findText(editor, needle);
              if (!hits.length) {
                setSearchMessage('Inga träffar');
                return;
              }
              const chain = editor.chain().focus();
              hits
                .reverse()
                .forEach(h =>
                  replacement ? chain.insertContentAt(h, { type: 'text', text: replacement }) : chain.deleteRange(h),
                );
              chain.run();
              setSearchMessage(hits.length + ' ersättningar');
            }}
          >
            Ersätt alla
          </button>
          <small>{searchMessage}</small>
        </div>
      )}
      <div
        onClick={e => {
          if (disabled || !editor || !(e.target instanceof HTMLElement) || e.target.closest('.ProseMirror')) return;
          const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
          editor.commands.focus(at?.pos ?? 'end');
        }}
        className="document-paper note-paper"
      >
        <EditorContent editor={editor} />
      </div>
      <small className="document-wordcount">
        {editor.getText().trim().split(/\s+/).filter(Boolean).length} ord · Stavningskontrollen använder webbläsarens
        svenska språkstöd.
      </small>
    </>
  );
}
