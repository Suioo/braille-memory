/**
 * 核心规则的「学习」「练习」内容：由 learn.js / practice.js 挂载，结构化展示点位、例外、正反对照与标点空方规则。
 * 同时也提供 renderRuleCard / renderPunctGuideCard 供综合闯关单课复用。window.BMRuleViews
 */
(function (root) {
  'use strict';
  const { h, ICON } = root.BMDom;
  const W = root.BMW;
  const C = root.BMCommon;
  const STR = root.STR;
  const P = root.BMProgress;
  const RV = (root.BMRuleViews = {});

  /** 渲染一个简短的「汉字/标签 + 拼音 + 盲方串 + 点位数字」小卡，跟随阅读/扎写镜像。 */
  function formTile(label, pinyin, cells, mirror, note, cls) {
    const digits = cells.map((d) => (d.length ? d.join('') : '空')).join(' ');
    return h('div', { class: 'form-tile' + (cls ? ' ' + cls : '') },
      h('div', { class: 'ft-top' }, h('b', { class: 'ft-word', text: label }), pinyin ? h('span', { class: 'ft-py', text: pinyin }) : null),
      W.wordStripEl(cells, mirror, {}),
      h('div', { class: 'ft-digits num', text: digits }),
      note ? h('div', { class: 'ft-note', text: note }) : null);
  }

  /** 渲染结构化规则要点（全部由 rule-items.js 动态算出，无手写点位）。 */
  function renderDetail(detail, mirror, tr) {
    if (!detail) return null;
    if (detail.kind === 'contraction') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'form-grid' }, detail.items.map((it) => formTile(it.word, it.pinyin, it.cells, mirror, it.desc))),
        detail.contrast ? h('div', { class: 'rc-contrast' },
          h('span', { class: 'rc-tag', text: STR.ruleContrastNote }),
          formTile(detail.contrast.word, detail.contrast.pinyin, detail.contrast.cells, mirror, '不简写', 'contrast')) : null);
    }
    if (detail.kind === 'blockContraction') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'rc-callout ok' }, h('b', { text: STR.ruleUnblockedNote })),
        h('div', { class: 'contrast-list' },
          h('div', { class: 'contrast-head' },
            h('span', { text: '字' }), h('span', { text: STR.ruleShortCol }), h('span', { text: STR.ruleAfterZeroCol })),
          detail.rows.map((r) => h('div', { class: 'contrast-row' + (r.blocked ? '' : ' keep') },
            h('div', { class: 'cr-char' }, h('b', { text: r.char }), h('span', { class: 'ft-py', text: r.pinyin })),
            h('div', { class: 'cr-cell' }, W.wordStripEl(r.shortCells, mirror, {})),
            h('div', { class: 'cr-cell' },
              W.wordStripEl(r.afterZeroCharCells, mirror, {}),
              h('span', { class: 'cr-ex', text: r.afterZeroChars + (r.blocked ? '（不简写）' : '（仍简写）') }))))));
    }
    if (detail.kind === 'specialForm') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'form-grid' }, detail.items.map((it) => formTile(it.word, it.pinyin, it.cells, mirror, it.desc, it.contrast ? 'contrast' : ''))));
    }
    if (detail.kind === 'apical') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'form-grid' }, detail.items.map((it) => formTile(it.syllable, it.chars, it.cells, mirror))));
    }
    if (detail.kind === 'zeroInitial') {
      return h('div', { class: 'rc-detail' },
        detail.groups.map((g) => h('div', { class: 'zi-group' },
          h('div', { class: 'rc-subhead', text: g.label }),
          h('div', { class: 'zi-grid' }, g.pairs.map((p) => h('div', { class: 'zi-item' },
            h('span', { class: 'zi-map', text: p.from + ' → ' + p.to }),
            W.wordStripEl(p.cells, mirror, {})))))));
    }
    if (detail.kind === 'omitTone') {
      const toneCell = detail.toneDots ? W.miniCellEl(detail.toneDots, mirror, { xs: true }) : null;
      const inits = detail.initials.map((x) => (x === '∅' ? STR.toneZeroInitial : x)).join('  ');
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'rc-tone-bar' },
          toneCell,
          h('span', { class: 'rc-tone-name', text: detail.toneName + ' · ' + STR.ruleToneListLabel }),
          h('b', { class: 'rc-initials', text: inits })),
        detail.keepSyllables.length ? h('div', { class: 'rc-callout warn' },
          h('span', { text: STR.toneKeepExcept(detail.keepSyllables.join('、')) })) : null);
    }
    if (detail.kind === 'syllableTone') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'rc-callout' }, h('span', { text: STR.toneOmitList(detail.omit.join('  ')) })),
        detail.keep.length ? h('div', { class: 'rc-callout warn' }, h('span', { text: STR.toneKeepList(detail.keep.join('  ')) })) : null);
    }
    if (detail.kind === 'disableRules') {
      return h('div', { class: 'rc-detail' },
        h('div', { class: 'rc-callout warn' }, h('span', { text: '不适用省调规则：' + detail.disable.join('、') })));
    }
    return null;
  }

  /** 渲染一条例词行（汉字 + 拼音 + 盲方串 + 说明）。 */
  function exampleRow(ex, mirror) {
    return h('div', { class: 'rc-ex-row' },
      h('div', { class: 'rc-ex-head' },
        h('b', { class: 'rc-ex-chars', text: ex.chars }),
        h('span', { class: 'rc-ex-py', text: ex.pinyin }),
        ex.note ? h('span', { class: 'rc-ex-note', text: ex.note }) : null),
      W.wordStripEl(ex.cells, mirror, {}));
  }

  /** 渲染结构化规则卡片（内容扎实、绝无空展开按钮）。 */
  RV.renderRuleCard = function (card, mirror, tr) {
    const r = card.rule;
    const exs = card.examples || [];
    const shown = exs.slice(0, 4);
    const rest = exs.slice(4);
    const more = rest.length
      ? W.collapse({ title: STR.moreExamples(rest.length), cls: 'rc-more', open: false },
          h('div', { class: 'rc-ex-list' }, rest.map((e) => exampleRow(e, mirror))))
      : null;
    return h('article', { class: 'rule-card', 'data-rule': r.id },
      h('div', { class: 'rc-head' },
        h('div', { class: 'rc-title-wrap' },
          h('h3', { class: 'rc-title', text: r.title || ('规则 ' + r.id) }),
          h('span', { class: 'rule-no num', text: r.id })),
        h('div', { class: 'rc-tags' }, W.catTag(r.cat), h('span', { class: 'cat-tag pg', text: STR.rulePage(r.page) }))),
      h('p', { class: 'rc-text', text: r.text }),
      r.note ? h('p', { class: 'rc-note', text: r.note }) : null,
      renderDetail(card.detail, mirror, tr),
      shown.length ? h('div', { class: 'rc-ex-list' }, shown.map((e) => exampleRow(e, mirror))) : null,
      more);
  };

  /** 渲染标点规则专题卡（含符号点位速览、空方规则说明、带空方框的短句盲文对照）。 */
  RV.renderPunctGuideCard = function (g, mirror) {
    return h('article', { class: 'rule-card punct-guide-card', 'data-guide': g.id },
      h('div', { class: 'rc-head' },
        h('h3', { class: 'rc-title', text: g.title }),
        W.catTag(STR.catPunctRule)),
      h('p', { class: 'rc-text', text: g.summary }),
      g.notes && g.notes.length ? h('div', { class: 'rc-notes' }, g.notes.map((n) => h('p', { class: 'rc-note', text: n }))) : null,
      g.marks && g.marks.length ? h('div', { class: 'punct-mark-grid' }, g.marks.map((m) =>
        formTile(m.char, m.symbol, m.cells, mirror, m.spacing ? (m.spacing.before && m.spacing.after ? '前后空' : m.spacing.before ? '前空' : m.spacing.after ? '后空' : '不空') : ''))) : null,
      g.examples && g.examples.length ? h('div', { class: 'rc-ex-list' }, g.examples.map((e) => exampleRow(e, mirror))) : null);
  };

  /** 核心规则学习板块：专题筛选芯片 + 高信息密度规则卡片流 + 专项练入口。 */
  RV.learn = function (ctx, params, counter) {
    const S = ctx.settings;
    const data = ctx.ruleData;
    const tr = ctx.translator;
    const hasPunct = !!(data.punctGuide && data.punctGuide.length);
    const topicOrder = ['简写', '标点规则', '省写', '拼写', '分词连写'];
    const items = [['all', STR.all, data.cards.length + (hasPunct ? data.punctGuide.length : 0)]];
    for (const t of topicOrder) {
      if (t === '标点规则') {
        if (hasPunct) items.push(['标点规则', '标点规则', data.punctGuide.length]);
      } else {
        const hit = data.cats.find((c) => c.name === t);
        if (hit) items.push([t, t, hit.count]);
      }
    }
    if (!items.some(([k]) => k === ctx.ruleScope)) ctx.ruleScope = 'all';

    const listHost = h('div', { class: 'rule-topic-list' });
    const goTopicPractice = () => {
      const cat = ctx.ruleScope === '标点规则' ? '标点' : ctx.ruleScope;
      ctx.ruleCat = cat;
      ctx.module = 'rules';
      ctx.wordSource = 'std';
      ctx.go('ruleround', { mode: 'practice', cat });
    };

    function render() {
      const scope = ctx.ruleScope;
      const mirror = S.mirror;
      const nodes = [];
      if (scope === 'all' || scope === '省写') {
        nodes.push(h('button', { class: 'sheet-link sl', type: 'button', onclick: () => ctx.go('tonesheet') },
          h('span', { text: STR.toneEntry }), ICON.next()));
      }
      if (scope === '标点规则') {
        for (const g of data.punctGuide) nodes.push(RV.renderPunctGuideCard(g, mirror));
      } else {
        const cards = scope === 'all' ? data.cards : data.cards.filter((c) => c.rule.cat === scope);
        // 「全部」模式下按学习重要性优先排：简写、标点规则、省写、拼写、分词连写
        if (scope === 'all') {
          const ordered = [];
          for (const c of cards.filter((x) => x.rule.cat === '简写')) ordered.push(RV.renderRuleCard(c, mirror, tr));
          if (hasPunct) for (const g of data.punctGuide) ordered.push(RV.renderPunctGuideCard(g, mirror));
          for (const c of cards.filter((x) => x.rule.cat !== '简写')) ordered.push(RV.renderRuleCard(c, mirror, tr));
          nodes.push(...ordered);
        } else {
          for (const c of cards) nodes.push(RV.renderRuleCard(c, mirror, tr));
        }
      }
      const practiceCat = scope === '标点规则' ? '标点' : scope;
      const canPractice = root.BMRuleRound.availableTypes(data, { cat: practiceCat, includePunct: true }).length > 0;
      if (canPractice) {
        nodes.push(h('div', { class: 'topic-cta' },
          W.btn(scope === 'all' ? STR.practice : STR.practiceThisTopic, goTopicPractice, { variant: 'filled', icon: ICON.play(), cls: 'fab' })));
      }
      const totalItems = scope === '标点规则' ? data.punctGuide.length
        : scope === 'all' ? data.cards.length + (hasPunct ? data.punctGuide.length : 0)
        : data.cards.filter((c) => c.rule.cat === scope).length;
      counter.textContent = totalItems + ' 项';
      listHost.replaceChildren(...nodes);
    }

    const chips = items.map(([key, label, n]) => {
      const c = W.filterChip(label, ctx.ruleScope === key, () => {
        if (ctx.ruleScope === key) return;
        ctx.ruleScope = key;
        for (const x of chips) x.setSelected(x.dataset.scope === key);
        if (c.scrollIntoView) try { c.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (_) { /* 忽略 */ }
        render();
      }, { nav: 'rulescope', count: n });
      c.dataset.scope = key;
      return c;
    });
    const nodes = [W.chipRow(chips, STR.all), listHost];
    render();
    return {
      nodes,
      refreshMirror() { render(); },
      onKey() { return false; },
    };
  };

  /** 当前专题与题型对应的题目池。 */
  RV.pool = function (ctx) {
    const RR = root.BMRuleRound;
    const t = ctx.ruleQtype;
    const opts = { cat: ctx.ruleCat || 'all', includePunct: true };
    const types = RR.availableTypes(ctx.ruleData, opts);
    const want = t === 'mix' ? types : types.filter((x) => x === t);
    const seen = new Set();
    const out = [];
    for (const type of want) for (const it of RR.poolOf(ctx.ruleData, type, opts)) if (!seen.has(it.key)) { seen.add(it.key); out.push(it); }
    return out;
  };

  /** 词句与规则练习：专题芯片 / 题型（翻盲文 / 读词 / 判断 / 混合）/ 练习·复习·错题 / 题量。 */
  RV.practice = function (ctx) {
    const S = ctx.settings;
    const RR = root.BMRuleRound;
    const opts = () => ({ cat: ctx.ruleCat || 'all', includePunct: true });
    let avail = RR.availableTypes(ctx.ruleData, opts());
    const label = { translate: STR.rtTranslate, read: STR.rtRead, judge: STR.rtJudge };
    if (ctx.ruleQtype !== 'mix' && !avail.includes(ctx.ruleQtype)) ctx.ruleQtype = 'mix';
    let pool = RV.pool(ctx);
    let weak = P.ruleWeakItems(ctx.progress, pool).length;
    const entry = (icon, text, onclick) => {
      const countEl = h('span', { class: 'entry-count num' });
      const b = h('button', { class: 'entry-card sl', type: 'button', onclick, 'data-nav': 'entries' },
        h('span', { class: 'entry-ico' }, icon), h('span', { class: 'entry-label', text }), countEl);
      b.setCount = (n, enabled) => { countEl.textContent = String(n); b.setAttribute('aria-label', text + ' ' + n); b.disabled = !enabled; };
      return b;
    };
    const heroCount = h('span', { class: 'hero-count num' });
    const startBtn = W.btn(STR.start, () => ctx.go('ruleround', { mode: 'practice', cat: ctx.ruleCat || 'all' }), { variant: 'filled', icon: ICON.play(), cls: 'fab', autofocus: true, disabled: pool.length === 0 });
    const reviewEntry = entry(ICON.review(), STR.review, () => ctx.go('ruleround', { mode: 'review', cat: ctx.ruleCat || 'all' }));
    const weakEntry = entry(W.legendGlyph('missed'), STR.mistakes, () => { if (weak > 0) ctx.go('ruleround', { mode: 'wrong', cat: ctx.ruleCat || 'all' }); });
    const typeWrap = h('div', { class: 'opt-row' });

    function drawTypeSeg() {
      avail = RR.availableTypes(ctx.ruleData, opts());
      if (ctx.ruleQtype !== 'mix' && !avail.includes(ctx.ruleQtype)) ctx.ruleQtype = 'mix';
      const typeOpts = avail.map((t) => ({ value: t, text: label[t] }));
      if (avail.length > 1) typeOpts.push({ value: 'mix', text: STR.rtMix });
      if (typeOpts.length <= 1) { typeWrap.hidden = true; typeWrap.replaceChildren(); return; }
      typeWrap.hidden = false;
      const g = W.segmented(STR.qtype, typeOpts, ctx.ruleQtype, (v) => { g.select(v); ctx.ruleQtype = v; refresh(); });
      typeWrap.replaceChildren(h('span', { class: 'opt-label', text: STR.qtype }), g);
    }

    function refresh() {
      drawTypeSeg();
      pool = RV.pool(ctx);
      weak = P.ruleWeakItems(ctx.progress, pool).length;
      heroCount.textContent = String(pool.length);
      startBtn.disabled = pool.length === 0;
      reviewEntry.setCount(pool.length, pool.length > 0);
      weakEntry.setCount(weak, weak > 0);
    }

    const catOrder = ['all', '简写', '省写', '标点', '拼写', '分词连写'];
    const catChipsList = [];
    for (const c of catOrder) {
      const cnt = (() => {
        const seen = new Set();
        for (const t of RR.availableTypes(ctx.ruleData, { cat: c, includePunct: true })) {
          for (const it of RR.poolOf(ctx.ruleData, t, { cat: c, includePunct: true })) seen.add(it.key);
        }
        return seen.size;
      })();
      if (c !== 'all' && cnt === 0) continue;
      const text = c === 'all' ? STR.all : c === '标点' ? STR.catPunctRule : c;
      catChipsList.push([c, text, cnt]);
    }
    if (!catChipsList.some(([k]) => k === (ctx.ruleCat || 'all'))) ctx.ruleCat = 'all';
    const catChips = catChipsList.map(([key, text, n]) => {
      const ch = W.filterChip(text, (ctx.ruleCat || 'all') === key, () => {
        if ((ctx.ruleCat || 'all') === key) return;
        ctx.ruleCat = key;
        for (const x of catChips) x.setSelected(x.dataset.cat === key);
        if (ch.scrollIntoView) try { ch.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (_) { /* 忽略 */ }
        refresh();
      }, { nav: 'rulecat', count: n });
      ch.dataset.cat = key;
      return ch;
    });

    const lenSeg = (() => {
      const g = W.segmented(STR.roundLength, ctx.cfg.round.lengths.map((n) => ({ value: n, text: String(n) })), S.roundLength, (v) => { g.select(v); S.roundLength = v; ctx.save(); });
      return h('div', { class: 'opt-row' }, h('span', { class: 'opt-label', text: STR.roundLength }), g);
    })();
    const nodes = [
      catChips.length > 1 ? W.chipRow(catChips, STR.all) : null,
      h('section', { class: 'hero-card' },
        h('div', { class: 'hero-text' }, h('span', { class: 'hero-label', text: STR.practice }), heroCount),
        startBtn),
      h('div', { class: 'entry-row' }, reviewEntry, weakEntry),
      typeWrap,
      lenSeg,
    ];
    refresh();
    return { nodes };
  };
})(typeof self !== 'undefined' ? self : this);
