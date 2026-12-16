/**
 * 「练习」标签页：极简两段（「符号 | 规则与词句」），视角切换收归顶栏。
 *  - 符号：统一 120 符号分类（全部 / 声母 / 韵母 / 标点 23 个 / 声调 / 数字 / 字母），智能分派单方/多方练习。
 *  - 规则与词句：专题筛选（全部规则 / 简写 / 省写 / 标点规则 / 拼写 / 分词连写）+ 我的文本。
 */
(function (root) {
  'use strict';
  const { h, ICON } = root.BMDom;
  const W = root.BMW;
  const C = root.BMCommon;
  const STR = root.STR;
  const P = root.BMProgress;
  const Views = (root.BMViews = root.BMViews || {});

  const BASE_ONLY_SCOPES = new Set(['声母', '韵母', '声调']);

  /** 统一符号练习板块：单方基础分组走 round；多方或混合分组走 extround（共用同一套分类芯片）。 */
  function symbolPractice(ctx) {
    const S = ctx.settings;
    let scopeKey = ctx.symbolScope || 'all';
    if (ctx.module === 'ext' && ctx.extScope && ctx.extScope !== 'all') {
      scopeKey = (ctx.extScope === '字母符号' || ctx.extScope === '英语字母') ? STR.catLetters : ctx.extScope;
      ctx.symbolScope = scopeKey;
      ctx.extScope = 'all';
    }
    let rows = C.symbolScopeRows(ctx, scopeKey);
    const isBaseOnly = () => BASE_ONLY_SCOPES.has(ctx.symbolScope);

    const weakOf = (list) => list.reduce((n, r) => n + (r.baseRow ? (P.isWeak(ctx.progress, r.baseRow) ? 1 : 0) : (P.extState(ctx.progress, r).score > 0 ? 1 : 0)), 0);
    let weak = weakOf(rows);

    const entry = (icon, label, onclick) => {
      const countEl = h('span', { class: 'entry-count num' });
      const b = h('button', { class: 'entry-card sl', type: 'button', onclick, 'data-nav': 'entries' },
        h('span', { class: 'entry-ico' }, icon), h('span', { class: 'entry-label', text: label }), countEl);
      b.setCount = (n, enabled) => { countEl.textContent = String(n); b.setAttribute('aria-label', label + ' ' + n); b.disabled = !enabled; };
      return b;
    };
    const launch = (mode) => {
      if (isBaseOnly()) {
        S.scope = ctx.symbolScope;
        ctx.save();
        ctx.go('round', { mode });
      } else {
        ctx.go('extround', { mode, symbolScope: ctx.symbolScope || 'all' });
      }
    };

    const heroCount = h('span', { class: 'hero-count num' });
    const reviewEntry = entry(ICON.review(), STR.review, () => launch('review'));
    const weakEntry = entry(W.legendGlyph('missed'), STR.mistakes, () => { if (weak > 0) launch('wrong'); });
    const qtypeWrap = h('div', { class: 'opt-row' });

    function drawQtype() {
      const chooseLabel = isBaseOnly() ? STR.qtypeChoose : STR.qtypeChooseExt;
      const g = W.segmented(STR.qtype, [
        { value: 'dots', text: STR.qtypeDots }, { value: 'choose', text: chooseLabel }, { value: 'mix', text: STR.qtypeMix },
      ], S.qtype, (v) => { g.select(v); S.qtype = v; ctx.save(); });
      qtypeWrap.replaceChildren(h('span', { class: 'opt-label', text: STR.qtype }), g);
    }

    function refresh() {
      rows = C.symbolScopeRows(ctx);
      weak = weakOf(rows);
      heroCount.textContent = String(rows.length);
      reviewEntry.setCount(rows.length, rows.length > 0);
      weakEntry.setCount(weak, weak > 0);
      drawQtype();
    }

    const lenSeg = (() => {
      const g = W.segmented(STR.roundLength, ctx.cfg.round.lengths.map((n) => ({ value: n, text: String(n) })), S.roundLength, (v) => { g.select(v); S.roundLength = v; ctx.save(); });
      return h('div', { class: 'opt-row' }, h('span', { class: 'opt-label', text: STR.roundLength }), g);
    })();

    const nodes = [
      C.symbolScopeChips(ctx, refresh),
      h('section', { class: 'hero-card' },
        h('div', { class: 'hero-text' }, h('span', { class: 'hero-label', text: STR.practice }), heroCount),
        W.btn(STR.start, () => launch('practice'), { variant: 'filled', icon: ICON.play(), cls: 'fab', autofocus: true })),
      h('div', { class: 'entry-row' }, reviewEntry, weakEntry),
      qtypeWrap,
      lenSeg,
    ];
    refresh();
    return { nodes };
  }

  /** 「规则与词句」练习（含规则专题练习与自定义文本库）。 */
  function wordsAndRulesPractice(ctx, remount) {
    const TV = root.BMTextViews;
    const hasTexts = !!(ctx.textData && ctx.texts.texts.length > 0);
    if (!hasTexts || (ctx.wordSource === 'text' && !(ctx.textScope === 'all' || ctx.texts.texts.some((t) => t.id === ctx.textScope)))) {
      if (!hasTexts) ctx.wordSource = 'std';
      ctx.textScope = 'all';
    }
    const src = ctx.wordSource === 'text' ? 'text' : 'std';
    const tv = ctx.textData ? TV.practice(ctx, { embedded: true, onChange: remount }) : null;

    if (!ctx.ruleData) {
      return tv ? { nodes: [...tv.nodes, ...tv.library] } : { nodes: [] };
    }
    if (!hasTexts) {
      const rSub = root.BMRuleViews.practice(ctx);
      return { nodes: [...rSub.nodes, ...(tv ? tv.library : [])] };
    }

    const items = [['std', STR.wordsStd, root.BMRuleViews.pool(ctx).length], ['all', STR.wordsMyTexts, ctx.textData.items.length]];
    for (const t of ctx.texts.texts) {
      const st = ctx.textData.texts.find((x) => x.id === t.id);
      items.push([t.id, Array.from(t.title).length > 8 ? Array.from(t.title).slice(0, 8).join('') + '…' : t.title, st ? st.ready : 0]);
    }
    const cur = src === 'std' ? 'std' : ctx.textScope;
    const chips = items.map(([key, label, n]) => {
      const c = W.filterChip(label, cur === key, () => {
        if ((src === 'std' ? 'std' : ctx.textScope) === key) return;
        if (key === 'std') ctx.wordSource = 'std';
        else { ctx.wordSource = 'text'; ctx.textScope = key; }
        for (const x of chips) x.setSelected(x.dataset.src === key);
        remount();
      }, { nav: 'wordsrc', count: n });
      c.dataset.src = key;
      return c;
    });
    const main = src === 'std' ? root.BMRuleViews.practice(ctx).nodes : tv.nodes;
    return { nodes: [W.chipRow(chips, STR.wordsSource), ...main, ...tv.library] };
  }

  Views.practice = function (ctx) {
    const content = h('div', { class: 'module-content view-pane' });
    let first = true;
    let curTab = (ctx.ruleData || ctx.textData) && (ctx.module === 'rules' || ctx.module === 'texts') ? 'rules' : 'symbols';

    const mount = (dir) => {
      const wasFirst = first;
      first = false;
      curTab = (ctx.ruleData || ctx.textData) && (ctx.module === 'rules' || ctx.module === 'texts') ? 'rules' : 'symbols';
      const sub = curTab === 'rules' ? wordsAndRulesPractice(ctx, () => mount()) : symbolPractice(ctx);
      if (wasFirst) content.replaceChildren(...sub.nodes.filter(Boolean));
      else C.swapPane(ctx, content, sub.nodes, dir);
    };

    const modOpts = [{ value: 'symbols', text: STR.modSymPractice }];
    if (ctx.ruleData || ctx.textData) modOpts.push({ value: 'rules', text: ctx.ruleData ? STR.modRulePractice : STR.modTexts });
    const modSeg = modOpts.length > 1
      ? (() => {
          const g = W.segmented(STR.a11yModule, modOpts, curTab, (v) => {
            const prevIdx = modOpts.findIndex((o) => o.value === curTab);
            const nextIdx = modOpts.findIndex((o) => o.value === v);
            g.select(v);
            ctx.module = v === 'rules' ? (ctx.ruleData ? 'rules' : 'texts') : 'base';
            mount(nextIdx > prevIdx ? 'r' : 'l');
          });
          return h('div', { class: 'seg-row module-seg' }, g);
        })()
      : null;

    mount();
    const el = h('div', { class: 'page practice-page' },
      W.topBar(null, h('h1', { text: STR.tabPractice }), C.mirrorToggle(ctx, () => {})),
      h('div', { class: 'page-body' }, modSeg, content));
    return { el, tab: 'practice' };
  };
})(typeof self !== 'undefined' ? self : this);
