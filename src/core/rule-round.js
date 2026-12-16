/**
 * 规则 / 词句的一轮练习 / 复习 / 错题（纯逻辑；写分写在 progress.rules，与其他记录分开）。
 * 题型：
 *  - translate 词句翻盲文：看汉字 + 拼音，逐方输入（含空方）；揭晓时指出第一个出错的方来自哪条规则
 *  - read      盲文读词：看点位串选汉字或拼音；选错时指出与答案第一个不同的方来自哪条规则
 *  - judge     规则判断：声调写不写 / 简写不简写（只在数据能支撑时出）
 * qtype：'translate' | 'read' | 'judge' | 'mix'；某题型没有可用题目时不出。
 * 渲染进程：window.BMRuleRound；Node：require()。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rule-items.js'), require('./pick.js'), require('./progress.js'));
  } else root.BMRuleRound = factory(root.BMRuleItems, root.BMPick, root.BMProgress);
})(typeof self !== 'undefined' ? self : this, function (Items, Pick, Prog) {
  'use strict';

  const MODES = ['practice', 'review', 'wrong'];
  /** 进度读写：词句用 progress.rules，自定义文本（scope:'text'）用 progress.texts；两处的算分一致。 */
  const PROG = {
    rule: { state: Prog.ruleState, weak: Prog.ruleWeakItems, record: Prog.recordRuleAnswer },
    text: { state: Prog.textState, weak: Prog.textWeakItems, record: Prog.recordTextAnswer },
  };
  const TYPES = ['translate', 'read', 'judge'];

  /** 各题型的题目池（可选按规则专题 cat 与是否含标点规则题 includePunct 过滤）。 */
  function poolOf(data, type, opts) {
    const cat = opts && opts.cat;
    const includePunct = !!(opts && opts.includePunct);
    if (type === 'judge') {
      const base = data.judge || [];
      const pj = data.punctJudge || [];
      if (cat === '标点') return pj;
      if (cat && cat !== 'all') {
        return base.filter((x) => {
          const wr = x.word && data.rule && data.rule(x.word.ruleId);
          if (wr && wr.cat === cat) return true;
          return (x.rules || []).some((id) => { const r = data.rule && data.rule(id); return r && r.cat === cat; });
        });
      }
      return includePunct ? base.concat(pj) : base;
    }
    const base = data.words || [];
    const pw = data.punctWords || [];
    if (cat === '标点') return pw;
    if (cat && cat !== 'all') return base.filter((w) => { const r = data.rule && data.rule(w.ruleId); return r && r.cat === cat; });
    return includePunct ? base.concat(pw) : base; // translate / read 都用例词（共用同一份进度）
  }
  /** 当前有题可出的题型。 */
  function availableTypes(data, opts) {
    return TYPES.filter((t) => poolOf(data, t, opts).length > (t === 'read' ? 1 : 0));
  }

  class RuleRound {
    /**
     * @param {object} o
     * @param {'practice'|'review'|'wrong'} o.mode
     * @param {object} o.data Items.build 的结果（scope:'text' 时是 {words: 文本题目, judge: []}）
     * @param {'rule'|'text'} [o.scope]
     * @param {string} [o.cat] 规则专题筛选（'all' | '标点' | '省写' | '简写' | '拼写' | '分词连写'）
     * @param {boolean} [o.includePunct] 是否合并标点专题题库
     * @param {object} o.translator
     * @param {object} o.progress
     * @param {object} o.cfg
     * @param {number} o.length
     * @param {'translate'|'read'|'judge'|'mix'} o.qtype
     * @param {() => number} o.rng
     */
    constructor(o) {
      if (!MODES.includes(o.mode)) throw new Error('mode ' + o.mode);
      Object.assign(this, o);
      this.scope = o.scope === 'text' ? 'text' : 'rule';
      this.P = PROG[this.scope];
      if (this.scope === 'text') this.qtype = 'translate'; // 文本只练翻盲文；o.timed = 开了「计时」，每句用时写进记录
      this.filterOpts = this.scope === 'text' ? undefined : (o.cat || o.includePunct ? { cat: o.cat || 'all', includePunct: !!o.includePunct } : undefined);
      this.index = 0;
      this.current = null;
      this.log = [];
      this.lastKey = undefined;
      this.ended = false;
    }

    /** 本轮能出的题型（wrong 模式只算有待加强题目的题型）。 */
    types() {
      const avail = availableTypes(this.data, this.filterOpts);
      const want = this.qtype === 'mix' ? avail : avail.filter((t) => t === this.qtype);
      return this.mode === 'wrong' ? want.filter((t) => this.P.weak(this.progress, poolOf(this.data, t, this.filterOpts)).length > 0) : want;
    }
    pool(type) {
      const all = poolOf(this.data, type, this.filterOpts);
      return this.mode === 'wrong' ? this.P.weak(this.progress, all) : all;
    }

    /**
     * 出下一题；结束时返回 null。
     * @param {{type?: string, key?: string, ask?: string}} [force] 测试 / 截图用
     * @returns {{n:number, type:string, item:object, options?:object[], ask?:string}|null}
     */
    next(force) {
      if (this.ended) return null;
      const types = this.types();
      if (this.index >= this.length || !types.length) { this.ended = true; this.current = null; return null; }
      let type = force && force.type && types.includes(force.type) ? force.type : types[Math.floor(this.rng() * types.length)];
      const pool = this.pool(type);
      let item = force && force.key ? pool.find((x) => x.key === force.key) : null;
      if (!item) {
        const weight = this.mode === 'practice' ? () => 1 : (x) => 1 + this.P.state(this.progress, x).score;
        item = Pick.pickWeighted(pool, weight, this.rng, this.lastKey);
      }
      const q = { type, item };
      if (type === 'read') {
        q.ask = force && force.ask ? force.ask : (this.rng() < 0.5 ? 'chars' : 'pinyin');
        q.options = Items.readOptions(pool, item, q.ask, this.rng, this.cfg.options);
        if (!q.options) { q.type = 'translate'; q.ask = undefined; delete q.options; }
      }
      this.index++;
      this.lastKey = item.key;
      this.current = Object.assign({ n: this.index }, q);
      return this.current;
    }

    /**
     * 作答并写分。
     * @param {{cells?: number[][], key?: string, choice?: boolean}} answer translate: 各方（空方 []）；read: 选项的 key；judge: 选「是」(true) / 「否」(false)
     * @param {number} ms
     * @returns {{correct:boolean, type:string, item:object, judge?:object, explain?:object|null}}
     */
    answer(answer, ms) {
      const q = this.current;
      if (!q) throw new Error('no question');
      let correct;
      let judge = null;
      let explain = null;
      if (q.type === 'translate') {
        const cells = answer.cells || [];
        judge = Items.judgeCells(q.item.cells, cells);
        correct = judge.correct;
        if (!correct) explain = Items.explain(q.item.result, cells, this.translator);
      } else if (q.type === 'read') {
        const opt = q.options.find((o) => o.key === answer.key);
        correct = !!opt && opt.key === q.item.key;
        if (opt && !correct) explain = Items.explain(q.item.result, opt.word.cells, this.translator);
      } else {
        correct = answer.choice === q.item.answer;
        explain = q.item.family === 'punct'
          ? { rules: [], text: q.item.explainText || '', cells: q.item.cells || null }
          : { rules: q.item.rules.slice() };
      }
      this.P.record(this.progress, q.item, correct, this.cfg, this.scope === 'text' && this.timed ? ms : undefined);
      this.log.push({ key: q.item.key, correct, ms: Math.max(0, ms) });
      this.current = null;
      return { correct, type: q.type, item: q.item, judge, explain };
    }

    summary() {
      const total = this.log.length;
      const correct = this.log.filter((x) => x.correct).length;
      const ms = this.log.reduce((s, x) => s + x.ms, 0);
      const wrongKeys = [...new Set(this.log.filter((x) => !x.correct).map((x) => x.key))];
      return { mode: this.mode, total, correct, acc: total ? correct / total : 0, totalSec: ms / 1000, avgSec: total ? ms / total / 1000 : 0, wrongKeys };
    }
  }

  return { MODES, TYPES, poolOf, availableTypes, RuleRound };
});
