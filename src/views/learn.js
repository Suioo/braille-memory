/**
 * 「学习」标签页：极简两段切换（「符号表 | 核心规则」），视角切换统一收归顶栏。
 *  - 符号表：整合全部 120 个符号（含完整 23 个标点及空方微注），支持「卡片翻记 / 同组总览」一键切换与「练这一组」。
 *  - 核心规则：直接进入结构化规则专题卡片流（简写与阻断、标点与空方、省写与例外、拼写、分词连写）。
 */
(function (root) {
  'use strict';
  const { h, ICON, replay } = root.BMDom;
  const W = root.BMW;
  const C = root.BMCommon;
  const STR = root.STR;
  const Views = (root.BMViews = root.BMViews || {});

  /** 符号表学习板块（统一主表 + 扩展表，支持卡片与总览双模式）。 */
  function symbolLearn(ctx, params, counter, onGridMode) {
    const S = ctx.settings;
    let rows = C.symbolScopeRows(ctx);
    let i = Math.min(Math.max(0, params.index || 0), Math.max(0, rows.length - 1));
    let card = null;
    let viewMode = ctx.learnView === 'grid' ? 'grid' : 'card';

    const holder = h('div', { class: 'card-holder' });
    const gridHost = h('div', { class: 'sym-grid', hidden: true });
    const prevBtn = W.iconBtn(ICON.prev(), STR.a11yPrev, () => move(-1), { variant: 'outlined', cls: 'lg-btn' });
    const nextBtn = W.iconBtn(ICON.next(), STR.a11yNext, () => move(1), { variant: 'outlined', cls: 'lg-btn' });
    const controls = h('div', { class: 'controls' }, prevBtn,
      W.btn(STR.flip, flip, { variant: 'filled', icon: ICON.flip(), autofocus: true, cls: 'wide' }), nextBtn);

    const goPracticeGroup = () => {
      const k = ctx.symbolScope || 'all';
      const pureBase = k === '声母' || k === '韵母' || k === '声调';
      ctx.extScope = 'all';
      ctx.module = pureBase ? 'base' : 'ext';
      if (pureBase) {
        S.scope = k;
        ctx.save();
        ctx.go('round', { mode: 'practice' });
      } else {
        ctx.go('extround', { mode: 'practice', symbolScope: k });
      }
    };
    const practiceGroupBar = h('div', { class: 'learn-cta' },
      W.btn(STR.practiceThisGroup, goPracticeGroup, { variant: 'tonal', icon: ICON.play() }));

    function makeCard(row, flipped) {
      if (row.baseRow && !row.usageNote) {
        return W.cardEl(row.baseRow, {
          mirror: S.mirror, flipped,
          onFlip: (el) => { ctx.fx.lift(el); if (el.getAttribute('aria-pressed') === 'true') ctx.haptic('dots', { rows: root.BMHapticsCore.dotRows(row.dots, S.mirror) }); },
        });
      }
      if (row.cells.length === 1 && row.baseRow) {
        return W.cardEl(row, {
          mirror: S.mirror, flipped,
          onFlip: (el) => { ctx.fx.lift(el); if (el.getAttribute('aria-pressed') === 'true') ctx.haptic('dots', { rows: root.BMHapticsCore.dotRows(row.dots, S.mirror) }); },
        });
      }
      return W.extCardEl(row, { mirror: S.mirror, flipped, onFlip: ctx.fx.lift });
    }

    function showCard(flipped, animate) {
      const row = rows[i];
      if (!row) return;
      card = makeCard(row, flipped);
      holder.replaceChildren(card.el);
      if (animate) replay(card.el, animate === 'back' ? 'q-enter-back' : 'q-enter');
      counter.textContent = (i + 1) + ' / ' + rows.length;
      prevBtn.disabled = i === 0;
      nextBtn.disabled = i === rows.length - 1;
      ctx.say(row.symbol);
    }

    function renderGrid() {
      counter.textContent = rows.length + ' 项';
      gridHost.replaceChildren(...rows.map((r, idx) => h('button', {
        class: 'sym-tile sl' + (idx === i ? ' current' : ''), type: 'button',
        onclick: () => {
          i = idx;
          setViewMode('card');
          showCard(false, false);
        },
      },
      h('span', { class: 'st-sym', text: r.symbol }),
      W.seqStripEl(r.cells, S.mirror, { xs: true }),
      h('span', { class: 'st-digits num', text: r.cellsText }),
      r.usageNote ? h('span', { class: 'st-note', text: r.usageNote }) : null)));
    }

    function setViewMode(m) {
      viewMode = m;
      ctx.learnView = m;
      const isGrid = m === 'grid';
      holder.hidden = isGrid;
      controls.hidden = isGrid;
      gridHost.hidden = !isGrid;
      if (onGridMode) onGridMode(isGrid);
      if (isGrid) renderGrid(); else showCard(card ? card.flipped : false, false);
    }

    function move(d) {
      if (viewMode === 'grid') return false;
      const j = i + d;
      if (j < 0 || j >= rows.length) return false;
      i = j;
      showCard(false, d < 0 ? 'back' : true);
      return true;
    }
    C.swipeCards(holder, move);
    function flip() {
      if (viewMode === 'grid' || !card) return;
      const f = card.flip();
      const row = rows[i];
      ctx.say(f ? row.symbol + ' ' + STR.a11ySeq(row.cellsText) : row.symbol);
    }

    const scopeRow = C.symbolScopeChips(ctx, () => {
      rows = C.symbolScopeRows(ctx);
      i = 0;
      if (viewMode === 'grid') renderGrid(); else showCard(false, true);
    });

    const nodes = [scopeRow, holder, controls, gridHost, practiceGroupBar];
    if (viewMode === 'grid') { holder.hidden = true; controls.hidden = true; gridHost.hidden = false; renderGrid(); }
    else showCard(!!params.flipped, false);

    return {
      nodes,
      toggleView: () => setViewMode(viewMode === 'grid' ? 'card' : 'grid'),
      isGrid: () => viewMode === 'grid',
      refreshMirror() {
        if (viewMode === 'grid') renderGrid();
        else showCard(card ? card.flipped : false, false);
      },
      onKey(e) {
        if (viewMode === 'grid') return false;
        if (e.key === ' ' || e.key === 'Enter') { flip(); return true; }
        if (e.key === 'ArrowLeft') { move(-1); return true; }
        if (e.key === 'ArrowRight') { move(1); return true; }
        return false;
      },
    };
  }

  Views.learn = function (ctx, params) {
    const counter = h('span', { class: 'tb-meta num' });
    const content = h('div', { class: 'module-content view-pane' });
    let first = true;
    let sub = null;
    let curTab = ctx.ruleData && ctx.module === 'rules' ? 'rules' : 'symbols';

    const viewBtn = W.iconBtn(ICON.grid(), STR.overview, () => { if (sub && sub.toggleView) sub.toggleView(); });
    const syncViewBtn = (isGrid) => {
      viewBtn.hidden = curTab !== 'symbols';
      viewBtn.replaceChildren(isGrid ? ICON.card() : ICON.grid());
      const lbl = isGrid ? STR.cardView : STR.overview;
      viewBtn.setAttribute('aria-label', lbl);
      viewBtn.setAttribute('title', lbl);
      viewBtn.setAttribute('aria-pressed', String(!!isGrid));
    };

    const mount = (dir) => {
      const p = first ? params : {};
      const wasFirst = first;
      first = false;
      curTab = ctx.ruleData && ctx.module === 'rules' ? 'rules' : 'symbols';
      sub = curTab === 'rules'
        ? root.BMRuleViews.learn(ctx, p, counter)
        : symbolLearn(ctx, p, counter, syncViewBtn);
      if (wasFirst) content.replaceChildren(...sub.nodes.filter(Boolean));
      else C.swapPane(ctx, content, sub.nodes, dir);
      syncViewBtn(sub.isGrid ? sub.isGrid() : false);
    };

    const modOpts = [{ value: 'symbols', text: STR.modSymbols }];
    if (ctx.ruleData) modOpts.push({ value: 'rules', text: STR.modCoreRules });
    const modSeg = modOpts.length > 1
      ? (() => {
          const g = W.segmented(STR.a11yModule, modOpts, curTab, (v) => {
            const prevIdx = modOpts.findIndex((o) => o.value === curTab);
            const nextIdx = modOpts.findIndex((o) => o.value === v);
            g.select(v);
            ctx.module = v === 'rules' ? 'rules' : 'base';
            mount(nextIdx > prevIdx ? 'r' : 'l');
          });
          return h('div', { class: 'seg-row module-seg' }, g);
        })()
      : null;

    const mirrorBtn = C.mirrorToggle(ctx, () => { if (sub && sub.refreshMirror) sub.refreshMirror(); });
    mount();

    const el = h('div', { class: 'page learn-page' },
      W.topBar(null, h('h1', { text: STR.tabLearn }), h('div', { class: 'actions' },
        counter,
        viewBtn,
        mirrorBtn,
        ctx.translator ? W.iconBtn(ICON.convert(), STR.convTitle, () => ctx.go('convert')) : null)),
      h('div', { class: 'page-body' }, modSeg, content));
    return { el, onKey: (e) => (sub && sub.onKey ? sub.onKey(e) : false), tab: 'learn' };
  };
})(typeof self !== 'undefined' ? self : this);
