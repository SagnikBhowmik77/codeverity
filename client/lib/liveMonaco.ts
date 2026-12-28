'use client';

import type * as Monaco from 'monaco-editor';
import * as Y from 'yjs';
import type { LiveRoom, LiveState } from './live';

// Keeps one Monaco editor and one file of a live room the same, both ways, and shows where the
// others are. It uses the Monaco that the page loaded, so there is only one copy of it.
export function bindEditor(monaco: typeof Monaco, editor: Monaco.editor.IStandaloneCodeEditor, room: LiveRoom, file: string, who: (userId: string) => { name: string; colour: string }) {
  const { doc, awareness } = room;
  const text = room.text(file);
  const model = editor.getModel()!;
  // While a change is copied to one side, the echo from that side is ignored.
  let copying = false;
  const copy = (work: () => void) => {
    if (copying) return;
    copying = true;
    try { work(); } finally { copying = false; }
  };
  model.setEOL(monaco.editor.EndOfLineSequence.LF);
  copy(() => { if (model.getValue() !== text.toString()) model.setValue(text.toString()); });

  const relative = (p: Monaco.IPosition) => Y.createRelativePositionFromTypeIndex(text, model.getOffsetAt(p));
  const absolute = (p: Y.RelativePosition) => {
    const found = Y.createAbsolutePositionFromRelativePosition(p, doc);
    return found?.type === text ? found.index : null;
  };

  // Our own cursor stays at the same words when somebody types above it.
  let kept: { from: Y.RelativePosition; to: Y.RelativePosition } | null = null;
  const before = () => {
    const s = editor.getSelection();
    kept = copying || !s ? null : { from: relative(s.getSelectionStart()), to: relative(s.getPosition()) };
  };
  doc.on('beforeAllTransactions', before);

  const fromRoom = (event: Y.YTextEvent) => copy(() => {
    let at = 0;
    for (const part of event.delta) {
      if (part.retain) at += part.retain;
      const start = model.getPositionAt(at);
      if (typeof part.insert === 'string') {
        model.applyEdits([{ range: monaco.Range.fromPositions(start), text: part.insert }]);
        at += part.insert.length;
      } else if (part.delete) model.applyEdits([{ range: monaco.Range.fromPositions(start, model.getPositionAt(at + part.delete)), text: '' }]);
    }
    const [from, to] = kept ? [absolute(kept.from), absolute(kept.to)] : [null, null];
    if (from !== null && to !== null) {
      const [a, b] = [model.getPositionAt(from), model.getPositionAt(to)];
      editor.setSelection(new monaco.Selection(a.lineNumber, a.column, b.lineNumber, b.column));
    }
    draw();
  });
  text.observe(fromRoom);

  const typed = model.onDidChangeContent((e) => copy(() => doc.transact(() => {
    // From the end backwards, so earlier places stay right.
    for (const c of e.changes.toSorted((a, b) => b.rangeOffset - a.rangeOffset)) {
      if (c.rangeLength) text.delete(c.rangeOffset, c.rangeLength);
      if (c.text) text.insert(c.rangeOffset, c.text);
    }
  })));

  const tell = () => {
    const s = editor.getSelection();
    awareness.setLocalStateField('cursor', s && { anchor: Y.relativePositionToJSON(relative(s.getSelectionStart())), head: Y.relativePositionToJSON(relative(s.getPosition())) });
  };
  awareness.setLocalStateField('file', file);
  const moved = editor.onDidChangeCursorSelection(tell);

  const style = document.head.appendChild(document.createElement('style'));
  const marks = editor.createDecorationsCollection();
  function draw() {
    const rules: string[] = [];
    const items: Monaco.editor.IModelDeltaDecoration[] = [];
    awareness.getStates().forEach((raw, client) => {
      const state = raw as LiveState;
      if (client === doc.clientID || state.file !== file || !state.cursor) return;
      let anchor: number | null;
      let head: number | null;
      try { [anchor, head] = [state.cursor.anchor, state.cursor.head].map((p) => absolute(Y.createRelativePositionFromJSON(p))); } catch { return; }
      if (anchor === null || head === null) return;
      const { name, colour } = who(state.userId);
      const [a, h] = [model.getPositionAt(Math.min(anchor, head)), model.getPositionAt(Math.max(anchor, head))];
      const at = model.getPositionAt(head);
      // The name comes from another person, so only plain characters go into the style sheet.
      const label = [...name].map((c) => (/[\p{L}\p{M}\p{N} ]/u.test(c) ? c : ' ')).join('').slice(0, 40);
      rules.push(
        `.live-sel-${client}{background:${colour}40}`,
        `.live-at-${client}{border-left:2px solid ${colour};margin-left:-1px;position:relative}`,
        `.live-at-${client}::after{content:"${label}";position:absolute;left:-2px;top:${at.lineNumber === 1 ? '1.3em' : '-1.4em'};background:${colour};color:#fff;font:600 11px/1.4 system-ui,sans-serif;padding:0 4px;border-radius:3px;white-space:nowrap;pointer-events:none;z-index:10}`,
      );
      const stickiness = monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges;
      if (anchor !== head) items.push({ range: monaco.Range.fromPositions(a, h), options: { className: `live-sel-${client}`, stickiness } });
      items.push({ range: monaco.Range.fromPositions(at), options: { beforeContentClassName: `live-at-${client}`, stickiness } });
    });
    style.textContent = rules.join('\n');
    marks.set(items);
  }
  awareness.on('change', draw);
  draw();

  return () => {
    doc.off('beforeAllTransactions', before);
    text.unobserve(fromRoom);
    typed.dispose();
    moved.dispose();
    awareness.off('change', draw);
    style.remove();
  };
}
