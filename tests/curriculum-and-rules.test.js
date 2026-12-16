'use strict';
// 第一阶段核心纯逻辑测试：标点完整目录、规则详情（11.1/11.2/9.4/标点空方）、新错因诊断、专题筛选、四大阶段闯关课程。
// 测试中绝不硬编码任何盲文点位。
const test = require('node:test');
const assert = require('node:assert/strict');
const { planCurriculum, lessonStatus, scaledThresholds, LessonSession } = require('../src/core/course.js');
const { RuleRound, poolOf, availableTypes } = require('../src/core/rule-round.js');
const Items = require('../src/core/rule-items.js');
const P = require('../src/core/progress.js');
const { makeRng } = require('../src/core/pick.js');
const { table, extra, cfg, rowsById, rules, translator, ruleData } = require('./helpers/fixtures.js');

const C = cfg();

test('punctCatalog covers all main and extra punctuation marks with spacing metadata', () => {
  const mainP = table.filter((r) => r.category === '标点');
  const extP = extra.filter((r) => r.category === '标点');
  assert.equal(translator.punctCatalog.length, mainP.length + extP.length);
  assert.ok(translator.punctCatalog.length >= 23);
  const comma = translator.punctCatalog.find((p) => p.chars.includes('，'));
  assert.deepEqual(comma.spacing, { before: false, after: true });
  const period = translator.punctCatalog.find((p) => p.chars.includes('。'));
  assert.deepEqual(period.spacing, { before: false, after: false });
  const openQ = translator.punctCatalog.find((p) => p.chars.includes('“'));
  assert.deepEqual(openQ.spacing, { before: true, after: false });
});

test('rule cards include full forms, all examples, and structured detail without hardcoded dots', () => {
  const c111 = ruleData.cards.find((c) => c.id === '11.1');
  assert.equal(c111.forms.length, 6);
  assert.deepEqual(c111.forms.map((f) => f.word), ['的', '么', '你', '他', '她', '它']);
  assert.equal(c111.detail.kind, 'contraction');
  assert.equal(c111.detail.contrast.word, '得');
  assert.equal(c111.examples.length, rules.byId.get('11.1').examples.length);

  const c112 = ruleData.cards.find((c) => c.id === '11.2');
  assert.equal(c112.detail.kind, 'blockContraction');
  assert.deepEqual(c112.detail.blockedChars, ['的', '么', '你', '他', '它']);
  assert.deepEqual(c112.detail.unblockedChars, ['她']);
  const sheRow = c112.detail.rows.find((r) => r.char === '她');
  const taRow = c112.detail.rows.find((r) => r.char === '他');
  assert.equal(sheRow.blocked, false);
  assert.deepEqual(sheRow.afterZeroCharCells, sheRow.shortCells); // 「她」不受限仍简写
  assert.equal(taRow.blocked, true);
  assert.notDeepEqual(taRow.afterZeroCharCells, taRow.shortCells); // 「他」不简写

  const c94 = ruleData.cards.find((c) => c.id === '9.4');
  assert.equal(c94.detail.kind, 'specialForm');
  assert.deepEqual(c94.detail.items.map((x) => x.word), ['他', '它', '她']);
});

test('punctGuide, punctWords, and punctJudge are derived from engine and spacing rules', () => {
  assert.equal(ruleData.punctGuide.length, 4);
  assert.ok(ruleData.punctWords.length >= 14);
  assert.ok(ruleData.punctJudge.length >= 16);
  assert.ok(ruleData.punctJudge.some((j) => j.answer === true));
  assert.ok(ruleData.punctJudge.some((j) => j.answer === false));
  for (const w of ruleData.punctWords) assert.ok(ruleData.allByKey.has(w.key));
  for (const j of ruleData.punctJudge) assert.ok(ruleData.allByKey.has(j.key));
});

test('explain reports spaceMissing, spaceExtra, contractionBlocked, and contractionMissed', () => {
  const commaPhrase = ruleData.punctWords.find((w) => w.chars.includes('，'));
  const spaceIdx = commaPhrase.result.cells.findIndex((c) => c.kind === 'space');
  assert.ok(spaceIdx > 0);
  const noSpaceAns = commaPhrase.cells.filter((_, i) => i !== spaceIdx);
  const ex1 = Items.explain(commaPhrase.result, noSpaceAns, translator);
  assert.equal(ex1.index, spaceIdx);
  assert.equal(ex1.hint, 'spaceMissing');

  const periodPhrase = ruleData.punctWords.find((w) => w.chars.includes('。'));
  const withExtraSpace = periodPhrase.cells.slice(0, 1).concat([[]], periodPhrase.cells.slice(1));
  const ex2 = Items.explain(periodPhrase.result, withExtraSpace, translator);
  assert.equal(ex2.hint, 'spaceExtra');

  const taYong = ruleData.words.find((w) => w.chars === '他用');
  const taShort = translator.word('tā', '他').cells.map((c) => c.dots);
  const wrongContractAns = taShort.concat(taYong.result.syllables[1].cells.map((c) => c.dots));
  const ex3 = Items.explain(taYong.result, wrongContractAns, translator);
  assert.equal(ex3.hint, 'contractionBlocked');
  assert.ok(ex3.rules.includes('11.2'));

  const niDe = ruleData.words.find((w) => w.chars === '你的');
  const niFull = translator.word('nǐ', '丁').cells.map((c) => c.dots);
  const ex4 = Items.explain(niDe.result, niFull.concat(niDe.cells.slice(1)), translator);
  assert.equal(ex4.hint, 'contractionMissed');
});

test('RuleRound supports topic cat filter and punct judge items', () => {
  assert.ok(availableTypes(ruleData, { cat: '标点' }).includes('translate'));
  assert.ok(availableTypes(ruleData, { cat: '标点' }).includes('judge'));
  assert.ok(poolOf(ruleData, 'translate', { cat: '简写' }).every((w) => ruleData.rule(w.ruleId).cat === '简写'));

  const p = P.createProgress(C);
  const r = new RuleRound({
    mode: 'practice', data: ruleData, cat: '标点', translator, progress: p, cfg: C, length: 5, qtype: 'judge', rng: makeRng(7),
  });
  const q = r.next();
  assert.equal(q.type, 'judge');
  assert.equal(q.item.family, 'punct');
  const ans = r.answer({ choice: !q.item.answer }, 1000);
  assert.equal(ans.correct, false);
  assert.ok(ans.explain.text && ans.explain.cells);
});

test('planCurriculum builds 4 stages without standalone tone stage, keeping initial/final keys and sigs', () => {
  const oldPlan = require('./helpers/fixtures.js').plan;
  const plan = planCurriculum({ table, extra, ruleData, translator, size: C.lessonSize });
  const cats = [...new Set(plan.map((l) => l.category))];
  assert.deepEqual(cats, ['声母', '韵母', '标点与规则', '省写与简写']);
  assert.equal(cats.includes('声调'), false);

  for (const l of plan.filter((x) => x.category === '声母' || x.category === '韵母')) {
    const old = oldPlan.find((x) => x.key === l.key);
    assert.ok(old);
    assert.equal(l.sig, old.sig);
  }
  assert.equal(plan.filter((x) => x.category === '标点与规则').length, 6);
  assert.equal(plan.filter((x) => x.category === '省写与简写').length, 6);

  const p = P.createProgress(C);
  for (const l of plan.filter((x) => x.category === '声母' || x.category === '韵母')) {
    P.recordLessonResult(p, l, { stars: 2, acc: 0.95, avgSec: 5 });
  }
  const st = lessonStatus(plan, p);
  const firstPunct = st.find((x) => x.lesson.category === '标点与规则');
  assert.equal(firstPunct.unlocked, true);
});

test('rich LessonSession handles seq/word/judge tasks, scaledThresholds, and recordCourseMistake', () => {
  const plan = planCurriculum({ table, extra, ruleData, translator, size: C.lessonSize });
  const punctRuleLesson = plan.find((l) => l.key === '标点与规则#6');
  const s = new LessonSession(punctRuleLesson, rowsById, C, makeRng(3));
  assert.equal(s.rich, true);
  assert.equal(s.phase, 'learn');
  for (let i = 0; i < s.learnTotal; i++) s.learnMove(1);
  assert.equal(s.phase, 'practice');

  const p = P.createProgress(C);
  while (s.phase === 'practice') {
    const row = s.practiceRow;
    const ans = row.kind === 'judge' ? { choice: row.answer } : row.kind === 'dots' ? row.dots : row.cells;
    s.answerPractice(ans);
  }
  assert.equal(s.phase, 'test');
  let k = 0;
  while (s.phase === 'test') {
    const row = s.testRow;
    const wrong = row.kind === 'judge' ? { choice: !row.answer } : row.kind === 'dots' ? [row.dots[0] === 1 ? 2 : 1] : [];
    const ans = k === 0 ? wrong : (row.kind === 'judge' ? { choice: row.answer } : row.kind === 'dots' ? row.dots : row.cells);
    const res = s.answerTest(ans, 6000);
    if (!res.correct) P.recordCourseMistake(p, res.row, C);
    k++;
  }
  const r = s.result(true);
  assert.equal(r.wrongIds.length, 1);
  assert.ok(Object.keys(p.rules.items).length === 1);
  const scaled = scaledThresholds(C.course.stars, punctRuleLesson.tasks);
  assert.ok(scaled[2].avgSec > C.course.stars[2].avgSec);
});
