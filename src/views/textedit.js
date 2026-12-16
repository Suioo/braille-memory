/**
 * 添加 / 编辑一篇自定义文本（全屏）：标题 + 正文。
 * 编辑时原文没变的句子原样保留（连同改过的标注、练习记录），新加或改过的句子重新自动标注（BMTexts.editText）。
 * 盲文一律由翻盲文引擎算出，这里只管文字。
 */
(function (root) {
  'use strict';
  const { h, ICON } = root.BMDom;
  const W = root.BMW;
  const C = root.BMCommon;
  const STR = root.STR;
  const Views = (root.BMViews = root.BMViews || {});

  Views.textedit = function (ctx, params) {
    const T = root.BMTexts;
    const editing = params.textId ? ctx.texts.texts.find((t) => t.id === params.textId) : null;
    const back = () => (editing ? ctx.go('textdetail', { textId: editing.id }, { dir: 'back' }) : ctx.go('practice', {}, { dir: 'back' }));
    if (params.textId && !editing) { ctx.later(back, 0); return { el: h('div', { class: 'page' }) }; }
    let busy = false;
    let fromFile = false;
    const stop = (e) => e.stopPropagation();
    const title = h('input', { class: 'field te-title', type: 'text', maxlength: String(T.LIMITS.title), placeholder: STR.textTitleField, 'aria-label': STR.textTitleField, spellcheck: 'false', autocomplete: 'off' });
    const area = h('textarea', { class: 'field te-area', placeholder: STR.textPasteField, 'aria-label': STR.textPasteField, spellcheck: 'false' });
    title.value = editing ? editing.title : '';
    area.value = editing ? T.rawOf(editing) : '';
    const count = h('span', { class: 'te-count num' });
    const upd = () => { count.textContent = STR.textCount(Array.from(area.value).length, T.LIMITS.textChars); };
    for (const x of [title, area]) x.addEventListener('keydown', stop);
    area.addEventListener('input', () => { fromFile = false; upd(); });
    upd();

    const pickBtn = editing ? null : W.btn(STR.textPickFile, async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await root.bm.pickText();
        if (r.canceled) return;
        if (!r.ok) { ctx.toast(STR.textAddReason[r.reason] || STR.textAddReason.read); return; }
        const d = T.decodeUtf8(r.bytes);
        if (!d.ok) { ctx.toast(STR.textAddReason[d.reason] || STR.textAddReason.read); return; }
        area.value = d.text; fromFile = true; upd();
      } finally { busy = false; }
    }, { variant: 'tonal' });
    const saveBtn = W.btn(editing ? STR.textSaveEdit : STR.textAdd, save, { variant: 'filled', cls: 'fab' });
    const label = saveBtn.querySelector('span');

    async function save() {
      if (busy) return;
      busy = true;
      saveBtn.disabled = true;
      label.textContent = editing ? STR.textSaving : STR.textAdding;
      try {
        // 只改了标题：不用重新标注
        if (editing && area.value === T.rawOf(editing)) {
          const next = T.renameText(ctx.texts, editing.id, title.value, new Date().toISOString());
          ctx.setTexts(next);
          const ok = await ctx.saveTexts();
          ctx.save();
          ctx.toast(ok ? STR.textRenamed : STR.textSaveFail);
          ctx.go('textdetail', { textId: editing.id }, { dir: 'back' });
          return;
        }
        const lib = await root.BMPinyinLib.load();
        if (!lib) { ctx.toast(STR.textAddReason['no-lib']); return; }
        await new Promise((r) => setTimeout(r, 30)); // 让「标注中…」先画出来
        if (editing) {
          const r = T.editText(ctx.texts, editing.id, { title: title.value, raw: area.value, map: ctx.translator.map, provider: lib });
          if (!r.ok) { ctx.toast(STR.textAddReason[r.reason] || STR.textAddReason.provider); return; }
          ctx.setTexts(r.store);
          const ok = await ctx.saveTexts();
          ctx.save();
          ctx.toast(ok ? STR.textEdited(r.kept, r.added) : STR.textSaveFail);
          ctx.go('textdetail', { textId: editing.id }, { dir: 'back' });
          return;
        }
        const r = T.createText(ctx.texts, { title: title.value, raw: area.value, source: fromFile ? 'file' : 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
        if (!r.ok) { ctx.toast(STR.textAddReason[r.reason] || STR.textAddReason.provider); return; }
        ctx.setTexts(T.addText(ctx.texts, r.text));
        const saved = await ctx.saveTexts();
        ctx.save();
        ctx.textScope = r.text.id;
        ctx.wordSource = 'text';
        ctx.toast(saved ? STR.textAdded(r.text.sentences.length) : STR.textSaveFail);
        ctx.go('textdetail', { textId: r.text.id });
      } finally {
        busy = false;
        if (saveBtn.isConnected) { saveBtn.disabled = false; label.textContent = editing ? STR.textSaveEdit : STR.textAdd; }
      }
    }

    const el = h('div', { class: 'page text-edit-page' },
      W.topBar(C.backBtn(back), h('h1', { text: editing ? STR.textEditTitle : STR.textAddPanel }), null),
      h('div', { class: 'page-body' },
        title,
        area,
        h('div', { class: 'te-meta' }, count, h('span', { class: 'text-hint', text: editing ? STR.textEditNote : STR.textAuto + '。' + STR.textsLocal })),
        h('div', { class: 'footer te-actions' }, pickBtn, saveBtn)));
    if (!editing && !root.matchMedia('(pointer: coarse)').matches) setTimeout(() => { if (area.isConnected) area.focus({ preventScroll: true }); }, 0);
    return { el, onKey: (e) => { if (e.key === 'Escape') { back(); return true; } return false; } };
  };
})(typeof self !== 'undefined' ? self : this);
