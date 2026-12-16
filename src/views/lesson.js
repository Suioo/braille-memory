/**
 * 单课流程：学（符号卡或结构化规则卡）→ 练（按题型作答，可提示；每项干净答对 N 次）→ 测（盲写、计时）。
 * 支持四大阶段全部课型：dots（单方）、seq（多方标点）、word（短词/标点短语翻写）、judge（省写/简写/空方判断）。
 * 规则在 BMCourse.LessonSession；测验答错写 recordCourseMistake，结束写 recordLessonResult。
 */
(function (root) {
  'use strict';
  const { h, ICON, symClass, replay, fmtSec } = root.BMDom;
  const W = root.BMW;
  const C = root.BMCommon;
  const STR = root.STR;
  const Views = (root.BMViews = root.BMViews || {});

  Views.lesson = function (ctx, params) {
    const S = ctx.settings;
    const cfg = ctx.cfg;
    const lesson = ctx.plan[params.index];
    const sess = new root.BMCourse.LessonSession(lesson, ctx.rowsById, cfg, ctx.rng);
    const sw = new root.BMTimer.Stopwatch(() => performance.now());
    const JOIN = (ctx.table.find((r) => r.symbol.includes('换行连写号')) || {}).dots || null;
    let card = null;
    let curCardSpec = null;
    let input = null;
    let row = null;
    let sub = 'ask'; // ask | correct | wrong | card
    let guardUntil = 0;
    let tick = null;
    let promptEl = null;
    let expectedEl = null;
    let lastRes = null;
    let leaving = false;

    const toCourse = () => ctx.go('course', { focus: C.sel('data-lesson', lesson.index) }, { dir: 'back' });
    const mirrorBtn = C.mirrorToggle(ctx, onMirror);
    const steps = h('div', { class: 'steps', 'aria-hidden': 'true' });
    const timer = h('span', { class: 'timer num', role: 'timer' });
    const timerWrap = h('span', { class: 'timer-chip' }, ICON.timer(), timer);
    const trackHolder = h('div', { class: 'track-holder' });
    const body = h('div', { class: 'q-body' });
    const resultEl = h('div', { class: 'result' });
    const footer = h('div', { class: 'footer' });
    const el = h('div', { class: 'page lesson-page' },
      W.topBar(C.backBtn(toCourse), C.lessonTitleEl(lesson), mirrorBtn),
      h('div', { class: 'subbar' }, steps, timerWrap),
      h('div', { class: 'page-body q-page' }, trackHolder, body, resultEl, footer));

    function renderSteps() {
      const order = ['learn', 'practice', 'test'];
      const at = order.indexOf(sess.phase);
      steps.replaceChildren(...[STR.stepLearn, STR.stepPractice, STR.stepTest].map((t, k) =>
        h('span', { class: 'step' + (k === at ? ' now' : k < at ? ' done' : ''), text: t })));
    }
    function stopTick() { if (tick) { clearInterval(tick); tick = null; } }
    function showTimer() {
      timerWrap.hidden = sess.phase !== 'test' || !S.timing;
      if (timerWrap.hidden) { timer.textContent = ''; timer.removeAttribute('aria-label'); return; }
      const sec = sw.elapsed() / 1000;
      timer.textContent = STR.sec(fmtSec(sec));
      timer.setAttribute('aria-label', STR.a11yTimer(Math.floor(sec)));
    }

    const taskKind = (r) => (sess.rich ? r.kind : 'dots');
    const isRichScrollCard = (spec) => !!(sess.rich && spec && (spec.kind === 'rule' || spec.kind === 'guide'));

    // ---------- 学 ----------
    function buildLearnCard(spec, flipped) {
      if (!sess.rich) return W.cardEl(spec, { mirror: S.mirror, flipped: !!flipped, onFlip: ctx.fx.lift });
      if (spec.kind === 'dots') return W.cardEl(spec.row, { mirror: S.mirror, flipped: !!flipped, onFlip: ctx.fx.lift });
      if (spec.kind === 'seq') return W.extCardEl(spec.row, { mirror: S.mirror, flipped: !!flipped, onFlip: ctx.fx.lift });
      if (spec.kind === 'rule') return { el: root.BMRuleViews.renderRuleCard(spec.ruleCard, S.mirror, ctx.translator) };
      if (spec.kind === 'guide') return { el: root.BMRuleViews.renderPunctGuideCard(spec.guide, S.mirror) };
      return null;
    }

    function renderLearn(animate, flipped) {
      curCardSpec = sess.learnRow;
      row = curCardSpec;
      sub = 'card';
      el.classList.remove('rule-round');
      renderSteps();
      trackHolder.replaceChildren(W.progressBar((sess.learnIndex + 1) / sess.learnTotal, STR.a11yProgress(sess.learnIndex + 1, sess.learnTotal)));
      card = buildLearnCard(curCardSpec, flipped);
      const richScroll = isRichScrollCard(curCardSpec);
      body.className = richScroll ? 'q-body lesson-rule-learn' : 'q-body card-holder';
      body.replaceChildren(card.el);
      if (animate) replay(card.el, animate === 'back' ? 'q-enter-back' : 'q-enter');
      resultEl.replaceChildren();
      resultEl.hidden = true;
      showTimer();
      footer.classList.remove('word-actions');
      footer.replaceChildren(h('div', { class: 'controls' },
        W.iconBtn(ICON.prev(), STR.a11yPrev, () => { sess.learnMove(-1); renderLearn('back'); }, { variant: 'outlined', cls: 'lg-btn', disabled: sess.learnIndex === 0 }),
        !richScroll && card.flip ? W.btn(STR.flip, () => card.flip(), { variant: 'tonal', icon: ICON.flip() }) : null,
        W.btn(STR.next, learnNext, { variant: 'filled', icon: ICON.next(), autofocus: true })));
      if (!ctx.shot && !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)) { const b = footer.querySelector('[data-autofocus]'); if (b) b.focus({ preventScroll: true }); }
      const sayText = curCardSpec.row ? curCardSpec.row.symbol : curCardSpec.ruleCard ? curCardSpec.ruleCard.rule.title : curCardSpec.guide ? curCardSpec.guide.title : '';
      if (sayText) ctx.say(sayText);
    }
    function learnNext() {
      sess.learnMove(1);
      if (sess.phase === 'learn') renderLearn(true); else renderQuestion(true);
    }
    C.swipeCards(body, (d) => {
      if (d > 0) { learnNext(); return true; }
      if (sess.learnIndex === 0) return false;
      sess.learnMove(-1); renderLearn('back'); return true;
    }, () => sub === 'card' && sess.phase === 'learn' && !isRichScrollCard(curCardSpec));

    // ---------- 练 / 测 ----------
    function practiceTrack() {
      const need = cfg.course.cleanCorrect;
      const wrap = h('div', { class: 'pips', role: 'img', 'aria-label': sess.rows.map((r) => r.symbol + ' ' + sess.cleanCount(r.id) + '/' + need).join('，') });
      for (const r of sess.rows) {
        const g = h('span', { class: 'pip-group' });
        for (let k = 0; k < need; k++) g.append(h('i', { class: k < sess.cleanCount(r.id) ? 'done' : '' }));
        wrap.append(g);
      }
      return wrap;
    }

    function pinyinLine(item) {
      const line = h('div', { class: 'rule-pinyin' });
      const parsed = ctx.translator.parse(item.word.pinyin, { chars: item.word.chars });
      let k = 0;
      parsed.words.forEach((w, wi) => {
        if (wi) line.append(' ');
        for (const s of w.syllables) {
          line.append(h('span', { class: 'py-syl' + (k === item.syllable ? ' target' : ''), text: s.raw }));
          k++;
        }
      });
      return line;
    }

    function renderQuestion(animate) {
      stopTick();
      const testing = sess.phase === 'test';
      row = testing ? sess.testRow : sess.practiceRow;
      sub = 'ask';
      expectedEl = null;
      lastRes = null;
      const kind = taskKind(row);
      const isWord = kind === 'word';
      const isSeqMulti = kind === 'seq' && row.cells.length > 1;
      const isJudge = kind === 'judge';
      el.classList.toggle('rule-round', isWord || isJudge);
      renderSteps();
      trackHolder.replaceChildren(testing ? W.progressBar(sess.testIndex / sess.testItems.length, STR.a11yProgress(sess.testIndex + 1, sess.testItems.length)) : practiceTrack());

      if (kind === 'dots' || (kind === 'seq' && row.cells.length === 1)) {
        input = new W.DotsInput({ mirror: S.mirror, numbers: !testing });
        if (testing) input.el.classList.add('blind');
        input.onChange = renderFooter;
        input.onTap = () => ctx.haptic('tap');
        body.className = 'q-body';
        promptEl = h('div', { class: 'prompt' }, h('div', { class: 'sym ' + symClass(row.symbol), text: row.symbol }));
        body.replaceChildren(promptEl, input.el);
      } else if (isSeqMulti) {
        input = new W.SeqDotsInput({ n: row.cells.length, mirror: S.mirror, numbers: !testing });
        if (testing) input.inner.el.classList.add('blind');
        input.onChange = renderFooter;
        input.onTap = () => ctx.haptic('tap');
        body.className = 'q-body ext-dots';
        promptEl = h('div', { class: 'prompt prompt-ext' }, row.category ? W.catTag(row.category) : null, h('div', { class: 'sym ' + symClass(row.symbol), text: row.symbol }));
        body.replaceChildren(promptEl, input.el);
      } else if (isWord) {
        input = new W.WordInput({ mirror: S.mirror, numbers: !testing });
        if (testing) input.inner.el.classList.add('blind');
        input.onChange = renderFooter;
        input.onTap = () => ctx.haptic('tap');
        body.className = 'q-body ext-dots';
        promptEl = h('div', { class: 'prompt prompt-words' },
          h('div', { class: 'rule-chars q-chars ' + symClass(row.chars), text: row.chars }),
          h('div', { class: 'rule-pinyin', text: row.display || row.pinyin }));
        body.replaceChildren(promptEl, input.el);
      } else {
        const j = row.judgeItem;
        let opts;
        if (j.family === 'punct') {
          opts = [{ id: 1, symbol: STR.spaceYes }, { id: 2, symbol: STR.spaceNo }];
          promptEl = h('div', { class: 'prompt prompt-judge' },
            h('div', { class: 'rule-chars q-chars ' + symClass(j.chars), text: j.chars }),
            h('div', { class: 'judge-ask', text: j.targetLabel + ' · ' + STR.askPunctSpace }));
        } else {
          const isTone = j.family === 'tone';
          opts = [{ id: 1, symbol: isTone ? STR.toneWrite : STR.contractYes }, { id: 2, symbol: isTone ? STR.toneOmit : STR.contractNo }];
          promptEl = h('div', { class: 'prompt prompt-judge' },
            h('div', { class: 'rule-chars q-chars ' + symClass(j.word.chars), text: j.word.chars }),
            pinyinLine(j),
            h('div', { class: 'judge-ask', text: isTone ? j.raw + ' · ' + STR.askTone : j.char + ' · ' + STR.askContract }));
        }
        input = new W.ChooseInput(opts, pickChoice);
        body.className = 'q-body choose';
        body.replaceChildren(promptEl, input.el);
      }

      resultEl.replaceChildren();
      resultEl.hidden = false;
      renderFooter();
      if (animate) replay(body, 'q-enter');
      guardUntil = performance.now() + cfg.timing.inputGuardMs;
      sw.reset();
      if (!document.hidden && document.hasFocus()) sw.start();
      if (testing && S.timing && !ctx.shot) tick = setInterval(showTimer, 200);
      showTimer();
      ctx.say(row.symbol);
    }

    const lastSeqCell = () => input.cur === input.n - 1;
    function mainSeqAction() {
      if (sub !== 'ask' || taskKind(row) !== 'seq' || row.cells.length <= 1) return;
      if (lastSeqCell()) { if (input.complete) submit(); } else if (input.curFilled) input.next();
    }

    function renderFooter() {
      const kind = row ? taskKind(row) : 'dots';
      footer.classList.toggle('word-actions', sub === 'ask' && kind === 'word');
      if (sub === 'ask') {
        const hintBtn = sess.phase === 'practice' && kind !== 'judge'
          ? W.btn(STR.hint, hint, { variant: 'tonal', icon: ICON.hint(), disabled: sess.hinted }) : null;
        if (kind === 'word') {
          footer.replaceChildren(hintBtn,
            W.btn(STR.del, () => input.del(), { variant: 'text', disabled: !(input.curFilled || input.slots.length > 1) }),
            W.btn(STR.blankCell, () => input.blank(), { variant: 'tonal' }),
            W.btn(STR.nextCell, () => input.next(), { variant: 'tonal', disabled: !input.curFilled }),
            W.btn(STR.submit, submit, { variant: 'filled', cls: 'fab', disabled: !input.canSubmit }));
        } else if (kind === 'seq' && row.cells.length > 1) {
          footer.replaceChildren(h('div', { class: 'footer-row' }, hintBtn,
            W.btn(STR.prevCell, () => input.prev(), { variant: 'text', disabled: input.cur === 0 }),
            W.btn(lastSeqCell() ? STR.submit : STR.nextCell, mainSeqAction, { variant: 'filled', cls: 'fab', disabled: lastSeqCell() ? !input.complete : !input.curFilled })));
        } else if (kind === 'judge') {
          footer.replaceChildren();
        } else {
          footer.replaceChildren(h('div', { class: 'footer-row' }, hintBtn,
            W.btn(STR.submit, submit, { variant: 'filled', cls: 'fab', disabled: input.selected.size === 0 })));
        }
      } else if (sub === 'wrong' || (sub === 'correct' && (!S.autoNext || ctx.shot))) {
        footer.replaceChildren(W.btn(STR.next, cont, { variant: 'filled', cls: 'fab', icon: ICON.next() }));
        if (!ctx.shot) footer.querySelector('button').focus({ preventScroll: true });
      } else footer.replaceChildren();
    }

    function hint() {
      if (sess.phase !== 'practice' || sub !== 'ask') return;
      sess.useHint();
      const digits = row.cellsText || row.dotsText;
      resultEl.replaceChildren(h('div', { class: 'result-row' }, W.answerDigits(digits)));
      ctx.say(STR.a11yCell(digits));
      renderFooter();
    }
    const guarded = () => performance.now() < guardUntil;

    function answerPayload() {
      const kind = taskKind(row);
      if (kind === 'dots') return input.dots;
      if (kind === 'seq') return row.cells.length === 1 ? [input.dots] : input.answer;
      if (kind === 'word') return input.answer;
      return null;
    }

    function pickChoice(id) {
      if (sub !== 'ask' || taskKind(row) !== 'judge' || guarded() || id == null) return;
      const testing = sess.phase === 'test';
      const ms = sw.stop();
      stopTick();
      showTimer();
      const payload = { choice: id === 1 };
      const res = testing ? sess.answerTest(payload, ms) : sess.answerPractice(payload);
      if (testing && !res.correct) { root.BMProgress.recordCourseMistake(ctx.progress, res.row, cfg); ctx.save(); }
      input.showResult(id, res.row.answer ? 1 : 2);
      afterSubmit(res, testing);
    }

    function submit() {
      if (sub !== 'ask' || guarded() || !input || taskKind(row) === 'judge') return;
      const testing = sess.phase === 'test';
      const ms = sw.stop();
      stopTick();
      showTimer();
      const payload = answerPayload();
      const res = testing ? sess.answerTest(payload, ms) : sess.answerPractice(payload);
      if (testing && !res.correct) { root.BMProgress.recordCourseMistake(ctx.progress, res.row, cfg); ctx.save(); }
      afterSubmit(res, testing, payload);
    }

    function explainWord(r, ans) {
      if (!ctx.translator || !r.result) return null;
      const ex = root.BMRuleItems.explain(r.result, ans, ctx.translator);
      if (!ex) return null;
      const box = h('div', { class: 'explain' });
      const bits = [STR.firstWrong(ex.index + 1), STR.kindName[ex.kind] || ex.kind];
      if (ex.hint === 'toneShouldOmit') bits.push(STR.hintOmit);
      else if (ex.hint === 'toneMissing') bits.push(STR.hintMissing);
      else if (ex.hint === 'spaceMissing') bits.push(STR.hintSpaceMissing);
      else if (ex.hint === 'spaceExtra') bits.push(STR.hintSpaceExtra);
      else if (ex.hint === 'contractionBlocked') bits.push(STR.hintContractBlocked);
      else if (ex.hint === 'contractionMissed') bits.push(STR.hintContractMissed);
      box.append(h('div', { class: 'explain-line', role: 'alert', text: bits.join(' · ') }));
      for (const id of (ex.rules || []).slice(0, 2)) {
        const rule = ctx.ruleData && ctx.ruleData.rule(id);
        if (rule) box.append(W.ruleBoxEl(rule));
      }
      return box;
    }

    function afterSubmit(res, testing, payload) {
      lastRes = res;
      const kind = taskKind(res.row);
      if (kind === 'dots') showMini(res.row, true);
      if (res.correct) {
        sub = 'correct';
        if (kind === 'dots' || (kind === 'seq' && res.row.cells.length === 1)) input.lock();
        else if (kind === 'seq') input.lock(res.judge);
        else if (kind === 'word') input.reveal(res.judge);
        if (kind === 'word') {
          expectedEl = W.wordStripEl(res.row.cells, S.mirror, { join: JOIN });
          resultEl.replaceChildren(h('div', { class: 'result-col' },
            h('div', { class: 'result-row' }, W.verdictEl(true)),
            h('div', { class: 'expected-row' }, h('span', { class: 'k', text: STR.answer }), expectedEl)));
        } else {
          resultEl.replaceChildren(h('div', { class: 'result-row' }, W.verdictEl(true)));
        }
        ctx.fx.burst(body.querySelectorAll('.dot.on'));
        ctx.fx.cheer(body);
        ctx.haptic('correct');
        ctx.say(STR.a11yCorrect);
        if (!testing) trackHolder.replaceChildren(practiceTrack());
        if (S.autoNext && !ctx.shot) ctx.later(cont, ctx.autoNextMs());
      } else {
        sub = 'wrong';
        ctx.haptic('wrong');
        if (kind === 'dots' || (kind === 'seq' && res.row.cells.length === 1)) {
          const j = kind === 'seq' ? res.judge.cells[0] : res.judge;
          const digits = res.row.cellsText || res.row.dotsText;
          input.showReveal(j);
          if (kind === 'dots') ctx.later(() => ctx.haptic('dots', { rows: root.BMHapticsCore.dotRows(res.row.dots, S.mirror) }), 520);
          resultEl.replaceChildren(W.revealPanel(j, digits));
          ctx.say(STR.a11yIncorrect + '，' + STR.answer + ' ' + digits);
        } else if (kind === 'seq') {
          input.showReveal(res.judge);
          resultEl.replaceChildren(W.extRevealPanel(res.judge, res.row.cellsText));
          ctx.say(STR.a11yIncorrect + '，' + STR.answer + ' ' + res.row.cellsText);
        } else if (kind === 'word') {
          input.reveal(res.judge);
          expectedEl = W.wordStripEl(res.row.cells, S.mirror, { first: res.judge.firstWrong, join: JOIN });
          resultEl.replaceChildren(h('div', { class: 'result-col' },
            h('div', { class: 'result-row' }, W.verdictEl(false)),
            h('div', { class: 'expected-row' }, h('span', { class: 'k', text: STR.answer }), expectedEl),
            explainWord(res.row, payload || [])));
          ctx.say(STR.a11yIncorrect + '，' + STR.firstWrong(res.judge.firstWrong + 1));
        } else {
          const j = res.row.judgeItem;
          const nodes = [h('div', { class: 'result-row' }, W.verdictEl(false))];
          if (j.explainText) nodes.push(h('div', { class: 'item-note', text: j.explainText }));
          if (j.cells) nodes.push(h('div', { class: 'expected-row' }, h('span', { class: 'k', text: STR.answer }), W.wordStripEl(j.cells, S.mirror, { join: JOIN })));
          for (const id of (j.rules || []).slice(0, 2)) {
            const rule = ctx.ruleData && ctx.ruleData.rule(id);
            if (rule) nodes.push(W.ruleBoxEl(rule));
          }
          resultEl.replaceChildren(h('div', { class: 'result-col' }, ...nodes));
          ctx.say(STR.a11yIncorrect);
        }
        if (!testing) {
          trackHolder.replaceChildren(practiceTrack());
          if (res.showCard) showCardNext = res.row;
        }
      }
      renderFooter();
    }

    let showCardNext = null;
    function cont() {
      if (sub === 'ask' || leaving) return;
      ctx.clearLater();
      if (sub === 'card' && sess.phase === 'learn') { learnNext(); return; }
      const goNext = () => {
        leaving = false;
        if (showCardNext) { const r = showCardNext; showCardNext = null; renderReviewCard(r); return; }
        if (sess.phase === 'done') { finish(); return; }
        renderQuestion(true);
      };
      leaving = true;
      C.leaveThen(ctx, body.parentElement, goNext);
    }
    /** 练习答错后：先看该符号的学习卡（背面），再继续。 */
    function renderReviewCard(r) {
      sub = 'card';
      row = r;
      curCardSpec = sess.rich
        ? { kind: r.cells && r.cells.length > 1 ? 'seq' : 'dots', row: r.baseRow || r.extRow || r }
        : (r.baseRow || r);
      card = buildLearnCard(curCardSpec, true);
      body.className = 'q-body card-holder';
      body.replaceChildren(card.el);
      replay(card.el, 'q-enter');
      resultEl.replaceChildren();
      resultEl.hidden = true;
      footer.replaceChildren(h('div', { class: 'controls' },
        W.btn(STR.flip, () => card.flip(), { variant: 'tonal', icon: ICON.flip() }),
        W.btn(STR.next, () => {
          if (leaving) return;
          leaving = true;
          C.leaveThen(ctx, body.parentElement, () => { leaving = false; if (sess.phase === 'done') finish(); else renderQuestion(true); });
        }, { variant: 'filled', icon: ICON.next() })));
      if (!ctx.shot) footer.querySelectorAll('button')[1].focus({ preventScroll: true });
      ctx.say(r.symbol + ' ' + STR.a11yCell(r.dotsText));
    }
    function finish() {
      stopTick();
      const r = sess.result(S.timing);
      const { improved } = root.BMProgress.recordLessonResult(ctx.progress, lesson, { stars: r.stars, acc: r.acc, avgSec: r.avgSec });
      ctx.save();
      ctx.go('lessonResult', { index: lesson.index, result: r, improved });
    }

    function showMini(r, fade) {
      if (!promptEl) return;
      const dots = r.dots || (r.cells && r.cells[0]);
      if (!dots) return;
      const old = promptEl.querySelector('.mini-cell');
      const mini = W.miniCellEl(dots, S.mirror, { fade, flippable: true, reading: fade ? 'animate' : true });
      if (old) old.replaceWith(mini); else promptEl.append(mini);
      W.floatMini(promptEl, mini);
    }
    function onMirror(m) {
      if (sub === 'card') {
        if (sess.rich && (curCardSpec.kind === 'rule' || curCardSpec.kind === 'guide')) {
          card = buildLearnCard(curCardSpec, false);
          body.replaceChildren(card.el);
        } else {
          const f = card && card.flipped;
          card = buildLearnCard(curCardSpec || row, f);
          body.replaceChildren(card.el);
        }
        return;
      }
      if ((sub === 'correct' || sub === 'wrong') && taskKind(row) === 'dots' && promptEl && promptEl.querySelector('.mini-cell')) showMini(row, false);
      if (expectedEl && row.cells) {
        const first = lastRes && !lastRes.correct && lastRes.judge ? lastRes.judge.firstWrong : -1;
        const n = W.wordStripEl(row.cells, m, { first, join: JOIN });
        expectedEl.replaceWith(n);
        expectedEl = n;
      }
      if (input && typeof input.setMirror === 'function') input.setMirror(m);
    }

    const pause = () => sw.pause();
    const resume = () => { if (sub === 'ask' && sess.phase !== 'learn' && !document.hidden) sw.start(); };
    const vis = () => (document.hidden ? pause() : resume());
    window.addEventListener('blur', pause);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', vis);

    function onKey(e) {
      if (e.key === 'Escape') { toCourse(); return true; }
      if (sub === 'card') {
        if (e.key === ' ' && card && card.flip) { card.flip(); return true; }
        if (e.key === 'Enter') {
          if (sess.phase === 'learn') learnNext();
          else if (sess.phase === 'done') finish();
          else renderQuestion(true);
          return true;
        }
        if (sess.phase === 'learn' && e.key === 'ArrowLeft') { sess.learnMove(-1); renderLearn('back'); return true; }
        if (sess.phase === 'learn' && e.key === 'ArrowRight') { learnNext(); return true; }
        return false;
      }
      const kind = row ? taskKind(row) : 'dots';
      if (kind === 'judge' && sub === 'ask' && /^[1-2]$/.test(e.key)) { pickChoice(Number(e.key)); return true; }
      if (kind === 'word' && sub === 'ask') {
        if (/^[1-6]$/.test(e.key)) { if (!guarded()) input.toggle(Number(e.key)); return true; }
        if (e.key === 'Backspace') { input.del(); return true; }
        if (e.key === ' ') { input.blank(); return true; }
        if (e.key === 'Enter') { if (input.curFilled) input.next(); else submit(); return true; }
      }
      if ((kind === 'dots' || kind === 'seq') && sub === 'ask') {
        if (/^[1-6]$/.test(e.key)) { if (!guarded()) input.toggle(Number(e.key)); return true; }
        if (e.key === 'Backspace' && kind === 'seq' && row.cells.length > 1) { input.prev(); return true; }
      }
      if (e.key === 'Enter') {
        if (sub === 'ask') {
          if (kind === 'seq' && row.cells.length > 1) mainSeqAction();
          else if (kind !== 'judge' && input.selected && input.selected.size) submit();
        } else cont();
        return true;
      }
      return false;
    }
    /** 手柄：学习卡片 LB/RB 翻页；多方/词句作答 LB/RB 上/下一方，X 空方，LT 退格。 */
    function onPad(action) {
      if (sub === 'card' && sess.phase === 'learn') {
        if (action === 'lb') { sess.learnMove(-1); renderLearn('back'); return true; }
        if (action === 'rb') { learnNext(); return true; }
        return false;
      }
      const kind = row ? taskKind(row) : 'dots';
      if (sub === 'ask' && kind === 'seq' && row.cells.length > 1) {
        if (action === 'lb') { input.prev(); return true; }
        if (action === 'rb') { input.next(); return true; }
      }
      if (sub === 'ask' && kind === 'word') {
        if (action === 'lb') { input.setCur(input.cur - 1); return true; }
        if (action === 'rb') { if (input.cur < input.last) input.setCur(input.cur + 1); else if (input.curFilled) input.next(); return true; }
        if (action === 'x') { input.blank(); return true; }
        if (action === 'lt') { input.del(); return true; }
      }
      return false;
    }
    function destroy() {
      stopTick();
      window.removeEventListener('blur', pause);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', vis);
    }

    renderLearn(false);
    return {
      el, onKey, onPad, destroy,
      api: {
        sess,
        /** 截图用：跳到某阶段（练习阶段全部答对以进入测验）。 */
        skipTo(phase) {
          while (sess.phase === 'learn') sess.learnMove(1);
          if (phase === 'test') {
            while (sess.phase === 'practice') {
              const r = sess.practiceRow;
              const ans = r.kind === 'judge' ? { choice: r.answer } : r.kind === 'seq' || r.kind === 'word' ? r.cells : r.dots;
              sess.answerPractice(ans);
            }
          }
          renderQuestion(false);
        },
        get row() { return row; },
        select(dots) { input.set(dots); renderFooter(); },
        submit() { guardUntil = 0; submit(); },
        pick(id) { guardUntil = 0; pickChoice(id); },
        hint,
        cont,
        flip() { if (card && card.flip) card.flip(); },
      },
    };
  };
})(typeof self !== 'undefined' ? self : this);
