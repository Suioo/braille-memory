/**
 * 分课闯关：课程表、解锁、评星、单课流程（学 → 练 → 测）。
 * 渲染进程：window.BMCourse；Node：require()。依赖 BMCell / BMPick。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./cell.js'), require('./pick.js'), require('./seq.js'));
  } else root.BMCourse = factory(root.BMCell, root.BMPick, root.BMSeq);
})(typeof self !== 'undefined' ? self : this, function (Cell, Pick, Seq) {
  'use strict';

  /**
   * 按 CSV 类别（首次出现顺序）与行序分课：每类 L = ceil(c/size) 课，均分，
   * 余数给前面的课（各课相差不超过 1）。
   * @param {{id:number, category:string}[]} rows
   * @param {number} size 每课上限
   * @returns {{key:string, category:string, number:number, index:number, ids:number[], sig:string}[]}
   */
  function planLessons(rows, size) {
    const byCat = new Map();
    for (const r of rows) {
      if (!byCat.has(r.category)) byCat.set(r.category, []);
      byCat.get(r.category).push(r.id);
    }
    const plan = [];
    for (const [category, ids] of byCat) {
      const L = Math.ceil(ids.length / size);
      const base = Math.floor(ids.length / L);
      const rem = ids.length % L;
      let at = 0;
      for (let k = 0; k < L; k++) {
        const n = base + (k < rem ? 1 : 0);
        const part = ids.slice(at, at + n);
        at += n;
        plan.push({ key: category + '#' + (k + 1), category, number: k + 1, index: plan.length, ids: part, sig: part.join(',') });
      }
    }
    return plan;
  }

  /**
   * 每课状态：顺序解锁（第一课总是解锁；前一课 ≥1 星则解锁）；已有星星的课永远解锁
   * （字表增补后课程表中间插入新课，已通关的后续课不能因此被重新锁住）。
   * @returns {{lesson:object, stars:number, unlocked:boolean, passed:boolean}[]}
   */
  function lessonStatus(plan, progress) {
    const out = [];
    for (let i = 0; i < plan.length; i++) {
      const e = progress.lessons[plan[i].key];
      const stars = e ? e.stars : 0;
      const unlocked = i === 0 || out[i - 1].passed || stars >= 1;
      out.push({ lesson: plan[i], stars, unlocked, passed: stars >= 1 });
    }
    return out;
  }

  /**
   * 评星：依次检查阈值（过关 / 2 星 / 3 星），连续满足几档就几星；0 = 未过关。
   * timing=false 时只看正确率。
   * @param {number} acc 0..1
   * @param {number|null} avgSec
   * @param {{acc:number, avgSec:number}[]} thresholds
   * @param {boolean} timing
   */
  function starsFor(acc, avgSec, thresholds, timing) {
    let stars = 0;
    for (const t of thresholds) {
      const accOk = acc + 1e-9 >= t.acc;
      const timeOk = !timing || (avgSec != null && avgSec <= t.avgSec + 1e-9);
      if (accOk && timeOk) stars++; else break;
    }
    return stars;
  }

  /** 按每课题目平均方数动态放大评星均时线（单方课程原样返回）。 */
  function scaledThresholds(thresholds, tasks) {
    if (!tasks || !tasks.length) return thresholds;
    const avgCells = tasks.reduce((s, t) => s + (t.cellsCount || 1), 0) / tasks.length;
    if (avgCells <= 1.1) return thresholds;
    const factor = 1 + 0.75 * (avgCells - 1);
    return thresholds.map((t) => ({ acc: t.acc, avgSec: Math.round(t.avgSec * factor * 10) / 10 }));
  }

  /**
   * 全新四大阶段闯关课程表：
   *  1. 声母（4 课，保留旧 key 与 sig，无缝延续既有星星）
   *  2. 韵母（7 课，保留旧 key 与 sig，无缝延续既有星星）
   *  3. 标点与规则（6 课：4 课覆盖全部 23 个标点 + 2 课空方与连用规则）——去掉冗余的独立声调课
   *  4. 省写与简写（6 课：拼写省 i、省调与例外、本调与不省调、六字简写、后接零声母不简写）
   * 无额外数据时安全退回声母/韵母/主表标点。
   */
  function planCurriculum(o) {
    const { table, extra, ruleData, translator, size } = o;
    const plan = [];
    const pushBaseCat = (cat) => {
      const part = planLessons(table.filter((r) => r.category === cat), size);
      for (const l of part) plan.push(Object.assign({}, l, { index: plan.length }));
    };
    pushBaseCat('声母');
    pushBaseCat('韵母');

    const byId = new Map(table.map((r) => [r.id, r]));
    const mainBySym = new Map(table.map((r) => [r.symbol, r]));
    const extBySym = new Map((extra || []).map((r) => [r.symbol, r]));
    const punctCat = (translator && translator.punctCatalog) || [];
    const punctBySym = new Map(punctCat.map((p) => [p.symbol, p]));

    const symRow = (sym) => {
      const p = punctBySym.get(sym);
      if (p) return p;
      const m = mainBySym.get(sym);
      if (m) return { id: m.id, symbol: m.symbol, category: m.category, where: 'main', baseRow: m, cells: [m.dots.slice()], cellsText: m.dotsText, note: '' };
      const e = extBySym.get(sym);
      if (e) return { id: e.id, symbol: e.symbol, category: e.category, where: 'extra', baseRow: null, cells: e.cells.map((c) => c.slice()), cellsText: e.cellsText, note: e.note || '' };
      return null;
    };
    const mkSymCard = (sym, overrideNote, displaySym) => {
      const r = symRow(sym);
      if (!r) return null;
      const rowCopy = Object.assign({}, r, {
        symbol: displaySym || r.symbol,
        note: overrideNote != null ? overrideNote : (r.note || ''),
      });
      return { kind: r.cells.length === 1 && !overrideNote ? 'dots' : 'seq', row: rowCopy };
    };
    const mkSymTask = (sym, displaySym) => {
      const r = symRow(sym);
      if (!r) return null;
      return {
        id: 's:' + r.id,
        kind: r.cells.length === 1 ? 'dots' : 'seq',
        symbol: displaySym || r.symbol,
        category: r.category,
        cells: r.cells.map((c) => c.slice()),
        cellsText: r.cellsText,
        cellsCount: r.cells.length,
        dots: r.cells.length === 1 ? r.cells[0].slice() : undefined,
        dotsText: r.cells.length === 1 ? r.cells[0].join('') : r.cellsText,
        recordKind: r.baseRow ? 'base' : 'ext',
        baseRow: r.baseRow || null,
        extRow: r.baseRow ? null : r,
        sig: 's:' + r.id + ':' + r.cellsText,
      };
    };
    const mkWordTask = (w) => {
      if (!w) return null;
      return {
        id: w.key,
        kind: 'word',
        symbol: w.chars,
        chars: w.chars,
        pinyin: w.pinyin,
        display: w.display,
        cells: w.cells.map((c) => c.slice()),
        cellsText: w.cellsText,
        cellsCount: w.cells.length,
        result: w.result,
        note: w.note || '',
        recordKind: 'rule',
        ruleItem: w,
        sig: w.key + ':' + w.cellsText,
      };
    };
    const mkJudgeTask = (j) => {
      if (!j) return null;
      const isPunct = j.family === 'punct';
      return {
        id: j.key,
        kind: 'judge',
        family: j.family,
        symbol: isPunct ? j.targetLabel : (j.family === 'tone' ? j.raw : j.char),
        judgeItem: j,
        answer: j.answer,
        cellsCount: 1,
        recordKind: 'rule',
        ruleItem: j,
        sig: j.key + ':' + j.answer,
      };
    };
    const addRichLesson = (category, number, title, cards, tasks, preview) => {
      const cList = cards.filter(Boolean);
      const tList = tasks.filter(Boolean);
      if (!tList.length) return;
      plan.push({
        key: category + '#' + number,
        category,
        number,
        title,
        preview: preview || tList.map((t) => t.symbol).join(' '),
        index: plan.length,
        ids: tList.map((t) => t.id),
        cards: cList,
        tasks: tList,
        sig: tList.map((t) => t.sig).join(';'),
      });
    };

    // 阶段 3：标点与规则（6 课）
    if (extra && extra.length) {
      addRichLesson('标点与规则', 1, '句末与停顿',
        [
          mkSymCard('句号', '句号：前后均不空方'),
          mkSymCard('问号', '问号：前后均不空方'),
          mkSymCard('叹号', '叹号：前后均不空方'),
          mkSymCard('逗号、着重号', '与着重号同点位；逗号前不空、后接词语空一方', '逗号 / 着重号'),
          mkSymCard('顿号', '顿号：前不空、后接词语空一方'),
        ],
        [
          mkSymTask('句号'), mkSymTask('问号'), mkSymTask('叹号'),
          mkSymTask('逗号、着重号', '逗号 / 着重号'), mkSymTask('顿号'),
        ],
        '。 ？ ！ ， 、');

      addRichLesson('标点与规则', 2, '分冒与连接',
        [
          mkSymCard('分号', '分号：前不空、后接词语空一方'),
          mkSymCard('冒号、连接号、换行连写号', '同点位：冒号后空一方；换行连写号用于长词跨行新行行首', '冒号 / 连接 / 换行连写'),
          mkSymCard('破折号', '破折号：两方连续'),
          mkSymCard('省略号', '省略号：三方连续'),
          mkSymCard('间隔号', '间隔号：前后均不空方'),
        ],
        [
          mkSymTask('分号'), mkSymTask('冒号、连接号、换行连写号', '冒号 / 换行连写号'),
          mkSymTask('破折号'), mkSymTask('省略号'), mkSymTask('间隔号'),
        ],
        '； ： —— …… ·');

      addRichLesson('标点与规则', 3, '引号与括号',
        [
          mkSymCard('双引号（前）', '双引号前后同点位；开号前空一方，闭号后空一方', '双引号 “ ”'),
          mkSymCard('单引号（前）', '单引号前后同点位（两方）', '单引号 ‘ ’'),
          mkSymCard('圆括号（前）', '圆括号（前）：前后均不空方'),
          mkSymCard('圆括号（后）', '圆括号（后）：前后均不空方'),
          mkSymCard('方括号（前）', '方括号前后同点位；前后均不空方', '方括号 ［ ］'),
        ],
        [
          mkSymTask('双引号（前）', '双引号 “ ”'), mkSymTask('单引号（前）', '单引号 ‘ ’'),
          mkSymTask('圆括号（前）'), mkSymTask('圆括号（后）'), mkSymTask('方括号（前）', '方括号 ［ ］'),
        ],
        '“ ” ‘ ’ （ ） ［ ］');

      addRichLesson('标点与规则', 4, '书名号与注释',
        [
          mkSymCard('双书名号（前）', '开书名号前空一方（句首不空）'),
          mkSymCard('双书名号（后）', '闭书名号后空一方（句尾不空）'),
          mkSymCard('单书名号（前）', '与问号同点位；开号前空一方'),
          mkSymCard('单书名号（后）', '闭单书名号后空一方'),
          mkSymCard('注释号', '注释号（两方）'),
        ],
        [
          mkSymTask('双书名号（前）'), mkSymTask('双书名号（后）'),
          mkSymTask('单书名号（前）'), mkSymTask('单书名号（后）'), mkSymTask('注释号'),
        ],
        '《 》 〈 〉 *');
    } else {
      pushBaseCat('标点');
    }

    if (ruleData) {
      const guideById = new Map((ruleData.punctGuide || []).map((g) => [g.id, g]));
      const ruleCardById = new Map((ruleData.cards || []).map((c) => [c.id, c]));
      const pj = ruleData.punctJudge || [];
      const pw = ruleData.punctWords || [];
      const findPJ = (substr) => pj.find((x) => x.targetLabel.includes(substr));
      const findPW = (substr) => pw.find((x) => x.chars.includes(substr));
      const allWords = ruleData.words || [];
      const allJudge = ruleData.judgeAll || ruleData.judge || [];
      const findW = (chars) => allWords.find((w) => w.chars === chars);
      const findRuleW = (ruleId, idx) => allWords.filter((w) => w.ruleId === ruleId)[idx || 0];
      const findTJ = (raw) => allJudge.find((j) => j.family === 'tone' && j.raw === raw);
      const findCJ = (ch, ans) => allJudge.find((j) => j.family === 'contract' && j.char === ch && j.answer === ans);
      const mkRuleCard = (id) => {
        const c = ruleCardById.get(id);
        return c ? { kind: 'rule', ruleCard: c } : null;
      };
      const mkGuideCard = (id) => {
        const g = guideById.get(id);
        return g ? { kind: 'guide', guide: g } : null;
      };

      if (guideById.size && pw.length && pj.length) {
        addRichLesson('标点与规则', 5, '停顿空方规则',
          [mkGuideCard('pg-pause'), mkGuideCard('pg-special')],
          [
            mkJudgeTask(findPJ('「，」后面')),
            mkJudgeTask(findPJ('「。」后面')),
            mkJudgeTask(findPJ('「：」后面')),
            mkWordTask(findPW('，')),
            mkWordTask(findPW('。')),
          ],
          '，_  。  ：_');

        addRichLesson('标点与规则', 6, '引括书名与连用',
          [mkGuideCard('pg-pairs'), mkGuideCard('pg-combo')],
          [
            mkJudgeTask(findPJ('「：」与「“」之间')),
            mkJudgeTask(findPJ('「！」与「”」之间')),
            mkJudgeTask(findPJ('「（」前面')),
            mkWordTask(findPW('“')),
            mkWordTask(findPW('《')),
          ],
          '：“ ”  《 》  （ ）');
      }

      // 阶段 4：省写与简写（6 课）
      addRichLesson('省写与简写', 1, '拼写与省 i',
        [mkRuleCard('9.1'), mkRuleCard('9.2'), mkRuleCard('9.3')],
        [
          mkWordTask(findW('知') || findRuleW('9.2', 0)),
          mkWordTask(findW('日') || findRuleW('9.2', 3)),
          mkWordTask(findW('思') || findRuleW('9.2', 6)),
          mkWordTask(findW('爱') || findRuleW('9.3', 0)),
          mkWordTask(findW('悦') || findRuleW('9.3', 4)),
        ],
        'zhi..si  y/w→韵母');

      addRichLesson('省写与简写', 2, '省阴平与阳平',
        [mkRuleCard('10.2.1'), mkRuleCard('10.2.2')],
        [
          mkJudgeTask(findTJ('fēn') || findTJ('fēi')),
          mkJudgeTask(findTJ('tóu')),
          mkWordTask(findW('芬') || findRuleW('10.2.1', 0)),
          mkWordTask(findW('和平') || findRuleW('10.2.2', 1)),
          mkWordTask(findW('田头') || findRuleW('10.2.2', 6)),
        ],
        'f省阴平 · tóu照写');

      addRichLesson('省写与简写', 3, '省去声与特例',
        [mkRuleCard('10.2.3'), mkRuleCard('10.2.4'), mkRuleCard('10.2.5'), mkRuleCard('10.2.6')],
        [
          mkJudgeTask(findTJ('lè')),
          mkJudgeTask(findTJ('wǒ')),
          mkJudgeTask(findTJ('wò')),
          mkWordTask(findW('快乐') || findRuleW('10.2.3', 6)),
          mkWordTask(findW('爱国') || findRuleW('10.2.4', 1)),
        ],
        'lè/zì · 一而我也有 · o/e');

      addRichLesson('省写与简写', 4, '本调与不省调',
        [mkRuleCard('10.1.2'), mkRuleCard('10.2.7'), mkRuleCard('10.2.8')],
        [
          mkJudgeTask(findTJ('cí') || findTJ('shì')),
          mkJudgeTask(findTJ('zài!') || findTJ('wèn!')),
          mkWordTask(findW('一头') || findRuleW('10.1.2', 0)),
          mkWordTask(findW('慈爱') || findRuleW('10.2.7', 0)),
          mkWordTask(findW('再') || findRuleW('10.2.8', 2)),
        ],
        '标本调 · 慈爱 · 区分音义');

      const cRule = ruleCardById.get('11.1');
      const formTask = (word) => {
        const f = cRule && cRule.forms.find((x) => x.word === word);
        const w = findW(word === '的' ? '你的' : word === '么' ? '怎么' : word === '他' ? '他乡' : word === '它' ? '它们' : word);
        if (!f) return mkWordTask(w);
        const res = translator.word(f.pinyin, f.word);
        if (!res.ok) return mkWordTask(w);
        return mkWordTask({
          key: 'cf:' + f.word, ruleId: '11.1', chars: f.word, pinyin: f.pinyin, display: f.pinyin,
          note: '单字简写', result: res, cells: res.cells.map((c) => c.dots.slice()),
          cellsText: res.cells.map((c) => c.dots.join('')).join(' '),
        });
      };
      addRichLesson('省写与简写', 5, '六字简写',
        [mkRuleCard('11.1')],
        [
          formTask('的'), formTask('么'), formTask('你'), formTask('他'), formTask('她'), formTask('它'),
        ],
        '的 么 你 他 她 它');

      const spRule = ruleCardById.get('9.4');
      const spTask = (word) => {
        const f = spRule && spRule.forms.find((x) => x.word === word);
        if (!f) return null;
        const res = translator.word(f.pinyin, f.word);
        if (!res.ok) return null;
        return mkWordTask({
          key: 'sf:' + f.word, ruleId: '9.4', chars: f.word, pinyin: f.pinyin, display: f.pinyin,
          note: f.desc || '不简写时的特殊写法（不标调）', result: res, cells: res.cells.map((c) => c.dots.slice()),
          cellsText: res.cells.map((c) => c.dots.join('')).join(' '),
        });
      };
      const sheZero = (() => {
        const res = translator.word('tāài', '她爱');
        if (!res.ok) return null;
        return mkWordTask({
          key: 'sf:她爱', ruleId: '11.2', chars: '她爱', pinyin: 'tāài', display: 'tāài',
          note: '「她」不受 11.2 限制，后接零声母仍简写', result: res, cells: res.cells.map((c) => c.dots.slice()),
          cellsText: res.cells.map((c) => c.dots.join('')).join(' '),
        });
      })();
      addRichLesson('省写与简写', 6, '后接零声母不简写',
        [mkRuleCard('11.2'), mkRuleCard('9.4')],
        [
          mkJudgeTask(findCJ('他', false) || findCJ('么', false)),
          spTask('他'),
          spTask('它'),
          mkWordTask(findW('他用') || findRuleW('11.2', 0)),
          mkWordTask(findW('怎么样') || findRuleW('11.2', 1)) || sheZero,
        ],
        '不简写 · 她仍简写');
    }

    return plan;
  }

  /**
   * 单课流程状态机。同时兼容：
   *  - 旧单方模式（!lesson.tasks）：this.rows = lesson.ids.map(id => rowsById.get(id))
   *  - 综合多题型模式（lesson.tasks）：支持 dots / seq / word / judge 四类任务与 cards 学习卡
   * phase: 'learn' → 'practice' → 'test' → 'done'
   */
  class LessonSession {
    /**
     * @param {object} lesson planLessons 或 planCurriculum 的一项
     * @param {Map<number, object>} rowsById
     * @param {object} cfg 合并后的配置
     * @param {() => number} rng
     */
    constructor(lesson, rowsById, cfg, rng) {
      this.lesson = lesson;
      this.rich = Array.isArray(lesson.tasks) && lesson.tasks.length > 0;
      this.cards = this.rich ? lesson.cards.slice() : null;
      this.rows = this.rich ? lesson.tasks.slice() : lesson.ids.map((id) => rowsById.get(id));
      this.cfg = cfg;
      this.rng = rng;
      this.phase = 'learn';
      this.learnIndex = 0;
      this.clean = new Map(this.rows.map((r) => [r.id, 0]));
      this.queue = this.rows.slice();
      this.hinted = false;
      this.testItems = [];
      this.testIndex = 0;
      this.testLog = [];
    }

    get learnTotal() { return this.rich ? this.cards.length : this.rows.length; }

    /** 学习阶段当前卡片。 */
    get learnRow() {
      if (this.phase !== 'learn') return null;
      return this.rich ? this.cards[this.learnIndex] : this.rows[this.learnIndex];
    }

    /** 学习阶段前后移动；越过最后一张进入练习。 */
    learnMove(delta) {
      if (this.phase !== 'learn') return;
      const i = this.learnIndex + delta;
      if (i < 0) return;
      if (i >= this.learnTotal) { this.phase = 'practice'; return; }
      this.learnIndex = i;
    }

    /** 练习阶段当前题目的符号/任务。 */
    get practiceRow() { return this.phase === 'practice' ? this.queue[0] : null; }

    /** 练习阶段每个符号/任务已干净答对的次数。 */
    cleanCount(id) { return this.clean.get(id) || 0; }

    /** 练习阶段使用提示：本题即使答对也不算干净答对。 */
    useHint() { if (this.phase === 'practice') this.hinted = true; }

    /** 按任务类型判分（单方传 number[]；多方/词句传 number[][]；判断传 {choice:boolean}）。 */
    _judgeTask(row, selected) {
      if (!this.rich || row.kind === 'dots') return Cell.judge(row.dots, selected);
      if (row.kind === 'seq' || row.kind === 'word') return Seq.judgeSeq(row.cells, selected);
      if (row.kind === 'judge') {
        const choice = selected && typeof selected === 'object' ? !!selected.choice : !!selected;
        return { correct: choice === row.answer, choice, expected: row.answer };
      }
      return { correct: false };
    }

    /**
     * 练习阶段作答。
     * 答对且未提示：干净次数 +1，达到要求则移出队列，否则排到队尾。
     * 答错：干净次数清零，隔 requeueGap 个再出现；单方符号调用方应先显示学习卡，综合课在原地直接看错因揭晓即可。
     */
    answerPractice(selected) {
      if (this.phase !== 'practice') throw new Error('not in practice');
      const row = this.queue.shift();
      const j = this._judgeTask(row, selected);
      const need = this.cfg.course.cleanCorrect;
      if (j.correct) {
        if (!this.hinted) this.clean.set(row.id, this.cleanCount(row.id) + 1);
        if (this.cleanCount(row.id) < need) this.queue.push(row);
      } else {
        this.clean.set(row.id, 0);
        this.queue.splice(Math.min(this.cfg.course.requeueGap, this.queue.length), 0, row);
      }
      this.hinted = false;
      if (this.queue.length === 0) this.startTest();
      return { correct: j.correct, judge: j, showCard: !j.correct && (!this.rich || row.kind === 'dots'), row };
    }

    /** 进入测验：每符号 testRepeats 次，打乱且尽量不相邻。 */
    startTest() {
      const items = [];
      for (let k = 0; k < this.cfg.course.testRepeats; k++) items.push(...this.rows);
      this.testItems = Pick.shuffleNoAdjacent(items, this.rng);
      this.testIndex = 0;
      this.testLog = [];
      this.phase = 'test';
    }

    /** 测验当前题。 */
    get testRow() { return this.phase === 'test' ? this.testItems[this.testIndex] : null; }

    /**
     * 测验作答。
     * @param {number[]|number[][]|{choice:boolean}} selected
     * @param {number} ms 本题用时（不含揭晓等待与暂停）
     */
    answerTest(selected, ms) {
      if (this.phase !== 'test') throw new Error('not in test');
      const row = this.testItems[this.testIndex];
      const j = this._judgeTask(row, selected);
      this.testLog.push({ id: row.id, correct: j.correct, ms: Math.max(0, ms) });
      this.testIndex++;
      if (this.testIndex >= this.testItems.length) this.phase = 'done';
      return { correct: j.correct, judge: j, row };
    }

    /**
     * 测验结果。
     * @param {boolean} timing 是否计时
     * @returns {{total:number, correct:number, acc:number, avgSec:number|null, stars:number, wrongIds:(number|string)[]}}
     */
    result(timing) {
      const total = this.testLog.length;
      const correct = this.testLog.filter((x) => x.correct).length;
      const acc = total ? correct / total : 0;
      const avgSec = timing && total ? this.testLog.reduce((s, x) => s + x.ms, 0) / total / 1000 : null;
      const thresholds = this.rich ? scaledThresholds(this.cfg.course.stars, this.rows) : this.cfg.course.stars;
      const stars = starsFor(acc, avgSec, thresholds, timing);
      const wrongIds = [...new Set(this.testLog.filter((x) => !x.correct).map((x) => x.id))];
      return { total, correct, acc, avgSec, stars, wrongIds };
    }
  }

  return { planLessons, planCurriculum, lessonStatus, starsFor, scaledThresholds, LessonSession };
});
