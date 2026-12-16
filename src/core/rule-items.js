/**
 * 规则 / 词句题目库（纯逻辑）：由 rules.json 的例词与翻盲文引擎推出，不手写任何点位、规则或拼音。
 *  - words    词句：每个可翻译的例词 = 汉字 + 拼音 + 引擎给出的盲方序列（空方为 []）
 *  - judge    规则判断：按规则的 apply 由引擎判定正反例
 *               tone     该音节的声调符号写不写（省写规则 omitTone / syllableTone / disableRules / manualKeepTone 的例词）
 *               contract 该字简写不简写（简写 contraction / 11.2 blockContraction 的例词）
 *             只有数据能支撑（正反例都有、足够多）的题型才算可用，否则整类隐藏
 *  - cards    规则卡：每条规则一张（例词取自 examples，没有则取 forms）
 * 每个题目有稳定的 key 与内容签名 sig（规则数据一改，旧进度自动作废）。
 * 渲染进程：window.BMRuleItems；Node：require()。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rules.js'), require('./pick.js'), require('./seq.js'), require('./annotate.js'));
  } else root.BMRuleItems = factory(root.BMRules, root.BMPick, root.BMSeq, root.BMAnnotate);
})(typeof self !== 'undefined' ? self : this, function (Rules, Pick, Seq, Annotate) {
  'use strict';

  const TONE_TYPES = ['omitTone', 'syllableTone', 'disableRules', 'manualKeepTone'];
  const CONTRACT_TYPES = ['contraction', 'blockContraction'];
  /** 一类判断题至少要有这么多题，且正反例都有，才算「数据能支撑」。 */
  const MIN_JUDGE = 4;

  const cellsKey = (cells) => cells.map((d) => (d.length ? d.join('') : '_')).join(' ');
  const dotsText = (cells) => cells.map((d) => (d.length ? d.join('') : '空')).join(' ');

  /** 从 words 中按汉字查一条干净词条；没有则返回 null。 */
  function findWordEntry(words, chars) {
    return words.find((w) => w.chars === chars && !/[\s'!]/.test(w.pinyin)) || null;
  }

  /** 用 Annotate + translator 动态翻译一条由词/标点/空方组成的短语。 */
  function buildPhrase(rawTokens, translator) {
    const spaced = Annotate.spaceTokens(rawTokens, translator.map.punctuationSpacing);
    const st = Annotate.check(spaced, translator);
    if (!st.ok) return null;
    const chars = rawTokens.map((t) => (t.k === 'b' ? ' ' : t.c || '')).join('');
    return {
      chars,
      pinyin: Annotate.pinyinLine(spaced),
      spaced,
      result: st.result,
      cells: st.result.cells.map((c) => c.dots.slice()),
      cellsText: cellsKey(st.result.cells.map((c) => c.dots)),
    };
  }

  /** 为每条规则提取结构化要点（全部从规则与引擎动态推出，绝不硬编码点位）。 */
  function buildRuleDetail(r, words, rules, translator) {
    const a = r.apply;
    if (!a || !a.type) return null;
    if (a.type === 'apical') {
      const items = (a.syllables || []).map((sy) => {
        const ex = words.find((w) => w.ruleId === r.id && w.result.syllables.some((s) => s.raw.startsWith(sy.slice(0, -1))));
        const res = translator.word(sy.slice(0, -1) + 'ī', '丁');
        const cells = res.ok ? res.cells.filter((c) => c.kind === 'initial').map((c) => c.dots.slice()) : (ex ? ex.cells : []);
        return { syllable: sy, chars: ex ? ex.chars : sy, cells };
      });
      return { kind: 'apical', items };
    }
    if (a.type === 'zeroInitial') {
      const zi = translator.map.zeroInitial || {};
      const groups = [
        { label: 'y → i / ü', keys: ['yi', 'ya', 'ye', 'yao', 'you', 'yan', 'yang', 'yin', 'ying', 'yong', 'yu', 'yue', 'yuan', 'yun'] },
        { label: 'w → u', keys: ['wu', 'wa', 'wo', 'wai', 'wei', 'wan', 'wang', 'wen', 'weng'] },
      ].map((g) => ({
        label: g.label,
        pairs: g.keys.filter((k) => zi[k]).map((k) => ({ from: k, to: zi[k], cells: translator.symbolCells(zi[k]) || [] })),
      }));
      return { kind: 'zeroInitial', groups };
    }
    if (a.type === 'specialForm') {
      const rawForms = r.forms || [];
      const items = rawForms.map((f) => ({
        word: f.word, pinyin: f.pinyin, desc: f.desc || '',
        cells: rules.forms.find((x) => x.rule === r.id && x.word === f.word).dots.map((d) => d.slice()),
      }));
      const she = translator.word('tā', '她');
      if (she.ok) items.push({ word: '她', pinyin: 'tā', desc: '常规拼写（t + a + 阴平），对比照写声调', cells: she.cells.map((c) => c.dots.slice()), contrast: true });
      return { kind: 'specialForm', items };
    }
    if (a.type === 'omitTone') {
      return {
        kind: 'omitTone', tone: a.tone, toneName: translator.map.toneNames[String(a.tone)],
        toneDots: translator.toneDots(a.tone), initials: a.initials.slice(),
        keepSyllables: (a.keepSyllables || []).slice(), overriddenBy: (a.overriddenBy || []).slice(),
      };
    }
    if (a.type === 'syllableTone') {
      return { kind: 'syllableTone', omit: a.omit.slice(), keep: a.keep.slice() };
    }
    if (a.type === 'disableRules') {
      return { kind: 'disableRules', disable: a.disable.slice() };
    }
    if (a.type === 'contraction') {
      const rawForms = r.forms || [];
      const items = rawForms.map((f) => ({
        word: f.word, pinyin: f.pinyin, desc: f.desc || '',
        cells: rules.forms.find((x) => x.rule === r.id && x.word === f.word).dots.map((d) => d.slice()),
      }));
      const deNormal = translator.word('de', '得');
      return {
        kind: 'contraction', items,
        contrast: deNormal.ok ? { word: '得', pinyin: 'de', cells: deNormal.cells.map((c) => c.dots.slice()) } : null,
      };
    }
    if (a.type === 'blockContraction') {
      const blocked = a.chars.slice();
      const unblocked = translator.contractChars.filter((c) => !blocked.includes(c));
      const contractRule = (rules.byType.get('contraction') || [])[0];
      const contractForms = new Map((rules.forms || []).filter((f) => contractRule && f.rule === contractRule.id).map((f) => [f.word, f]));
      // 从 9.3 规则例词动态取一个真正的零声母音节（如 ài），不手写拼音
      const zeroRule = (rules.byType.get('zeroInitial') || [])[0];
      const zeroWord = zeroRule ? words.find((w) => w.ruleId === zeroRule.id && w.result.syllables.length === 1) : null;
      const zChars = zeroWord ? zeroWord.chars : '爱';
      const zPinyin = zeroWord ? zeroWord.display : 'ài';
      const rows = translator.contractChars.map((ch) => {
        const f = contractForms.get(ch);
        const py = f ? f.pinyin : '';
        const shortCells = f ? f.dots.map((d) => d.slice()) : [];
        const combo = py ? translator.word(py + zPinyin, ch + zChars) : null;
        const firstCells = combo && combo.ok ? combo.syllables[0].cells.map((c) => c.dots.slice()) : [];
        const comboCells = combo && combo.ok ? combo.cells.map((c) => c.dots.slice()) : [];
        const isBlocked = blocked.includes(ch);
        return {
          char: ch, pinyin: py, blocked: isBlocked, shortCells,
          afterZeroChars: ch + zChars, afterZeroPinyin: py + zPinyin,
          afterZeroCharCells: firstCells, afterZeroCells: comboCells,
        };
      });
      return { kind: 'blockContraction', blockedChars: blocked, unblockedChars: unblocked, rows };
    }
    return null;
  }

  /** 构建标点专题教学卡（4 张）+ 标点翻写题 + 标点空方判断题（全部由引擎和 spacing 规则推出）。 */
  function buildPunctModule(words, translator) {
    const cat = translator.punctCatalog || [];
    const byChar = new Map();
    for (const p of cat) for (const ch of p.chars) byChar.set(ch, p);
    const sp = translator.map.punctuationSpacing || {};
    const W = (chars) => {
      const hit = findWordEntry(words, chars);
      return hit ? { k: 'w', c: hit.chars, p: hit.display, a: 'auto' } : null;
    };
    const U = (c) => ({ k: 'u', c });
    const rowOf = (c) => byChar.get(c);

    // 挑选来自真实词库的简短常用词做标点示例与题目
    const wGood = W('好') || W('人人');
    const wSay = W('说说笑笑') || W('阅读') || wGood;
    const wChina = W('中国') || W('全国') || wGood;
    const wPeace = W('和平') || W('人民') || wGood;
    const wRead = W('阅读') || W('晚会') || wGood;
    const wFriend = W('朋友') || W('孩子们') || wGood;
    const wWork = W('劳动') || W('方法') || wGood;
    const wLove = W('爱国') || W('非凡') || wGood;
    const wHow = W('怎么') || W('你们') || wGood;
    const wYour = W('你的') || W('它们') || wGood;
    const wDay = W('年年') || W('看看') || wGood;

    const markInfo = (ch, extraNote) => {
      const p = rowOf(ch);
      if (!p) return null;
      return { char: ch, symbol: p.symbol, cells: p.cells, cellsText: p.cellsText, spacing: p.spacing, note: extraNote || p.note || '' };
    };
    const ex = (rawTokens, note) => {
      const p = buildPhrase(rawTokens, translator);
      return p ? Object.assign(p, { note: note || '' }) : null;
    };

    const punctGuide = [
      {
        id: 'pg-pause',
        title: '句末与句内停顿标点',
        summary: '句末标点（。 ？ ！）前后均不空方；句内停顿（， 、 ； ：）前不空、后接词语空一方。',
        marks: ['。', '？', '！', '，', '、', '；', '：'].map((c) => markInfo(c)).filter(Boolean),
        examples: [
          ex([wGood, U('，'), wPeace, U('。')], '逗号后空一方；句号前后都不空'),
          ex([wChina, U('、'), wPeace, U('。')], '顿号后空一方'),
          ex([wRead, U('；'), wWork, U('。')], '分号后空一方'),
          ex([wHow, U('？'), wLove, U('！')], '问号、叹号前后都不空方'),
        ].filter(Boolean),
      },
      {
        id: 'pg-pairs',
        title: '引号、括号与书名号',
        summary: '引号（“ ”）和书名号（《 》 〈 〉）开号前空一方、闭号后空一方（句首/句尾不补）；圆/方括号（（ ） ［ ］）前后均不空方。单引号（‘ ’）按具体文句显式空方。',
        marks: ['“', '”', '‘', '’', '（', '）', '［', '］', '《', '》', '〈', '〉'].map((c) => markInfo(c)).filter(Boolean),
        examples: [
          ex([wYour, U('“'), wPeace, U('”'), wGood], '双引号前后同点位；开前空、闭后空'),
          ex([wLove, U('《'), wChina, U('》'), wRead], '双书名号前后异形；开前空、闭后空'),
          ex([wChina, U('（'), wPeace, U('）'), wWork], '圆括号前后均不空方'),
        ].filter(Boolean),
      },
      {
        id: 'pg-combo',
        title: '两个标点连用的空方规则',
        summary: '前一个标点要求「后空」且后一个标点要求「前空」时，两者之间才空一方；其余情况紧挨不空（不会连续空两方）。',
        marks: [],
        examples: [
          ex([wSay, U('：'), U('“'), wGood, U('！'), U('”')], '「：」后空且「“」前空 → 中间空一方；「！」不后空 → 「！”」紧挨'),
          ex([wGood, U('，'), U('“'), wPeace, U('”'), U('，'), wRead], '「，」后空且「“」前空 → 空一方；「”」后空但「，」不前空 → 「”，」紧挨'),
          ex([wPeace, U('。'), U('“'), wChina, U('”')], '句号「。」不后空 → 「。“」中间不空方'),
        ].filter(Boolean),
      },
      {
        id: 'pg-special',
        title: '共用点位、间隔号、省略号与换行连写号',
        summary: '间隔号（·）前后不空方；破折号（——）、省略号（……）、注释号（*）按文意使用。注意「逗号 / 着重号」同点位、「冒号 / 连接号 / 换行连写号」同点位。',
        marks: ['·', '——', '……', '*', '，', '：'].map((c) => markInfo(c)).filter(Boolean),
        notes: [
          '换行连写号：与冒号同点位，专用于长词在行尾写不下、按音节断开转到下一行时写在「新行行首」，且不能插在音节与标点之间（平常用不到时不要手写）。',
          '连接号：短词组（如「八九天」「十七八岁」「中小学」）在盲文里直接连写，不写连接号。',
        ],
        examples: [
          ex([wChina, U('·'), wPeace], '间隔号前后不空方'),
          ex([wGood, U('……'), wPeace], '省略号三方连续'),
          ex([wPeace, U('——'), wChina], '破折号两方连续'),
        ].filter(Boolean),
      },
    ];

    // 标点短语翻写题（全部来自词表真词 + 标点引擎）
    const phraseSpecs = [
      [[wPeace, U('。')], '句号前后不空方'],
      [[wHow, U('？')], '问号前后不空方'],
      [[wLove, U('！')], '叹号前后不空方'],
      [[wGood, U('，'), wPeace], '逗号前不空、后空一方'],
      [[wChina, U('、'), wPeace], '顿号前不空、后空一方'],
      [[wRead, U('；'), wWork], '分号前不空、后空一方'],
      [[wDay, U('：'), wGood], '冒号前不空、后空一方'],
      [[wYour, U('“'), wPeace, U('”')], '开引号前空一方，句尾闭引号后不空'],
      [[U('“'), wPeace, U('”'), wGood], '句首开引号前不空，闭引号后空一方'],
      [[wLove, U('《'), wChina, U('》')], '开书名号前空一方'],
      [[U('《'), wChina, U('》'), wRead], '闭书名号后接词空一方'],
      [[wChina, U('（'), wPeace, U('）')], '圆括号前后均不空方'],
      [[wChina, U('·'), wPeace], '间隔号前后均不空方'],
      [[wFriend, U('：'), U('“'), wGood, U('！'), U('”')], '「：“」空一方，「！”」不空方'],
      [[wGood, U('。'), U('“'), wPeace, U('”')], '「。“」之间不空方'],
      [[wGood, U('——'), wPeace], '破折号两方连续'],
      [[wGood, U('……')], '省略号三方连续'],
    ];
    const punctWords = [];
    const seenP = new Set();
    phraseSpecs.forEach(([toks, note], idx) => {
      if (toks.some((t) => !t)) return;
      const p = buildPhrase(toks, translator);
      if (!p || seenP.has(p.chars)) return;
      seenP.add(p.chars);
      const key = 'pw:' + idx;
      punctWords.push({
        id: key, key, ruleId: 'punct', cat: '标点', chars: p.chars, pinyin: p.pinyin, display: p.pinyin,
        note, result: p.result, cells: p.cells, cellsText: p.cellsText,
        sig: 'pw|' + p.chars + '|' + p.cellsText,
      });
    });

    // 标点空方判断题（正反例均由 Annotate.spaceTokens 真实推导）
    const judgeSpecs = [
      [[wGood, U('，'), wPeace], 1, 'after', '「，」后面', '逗号前不空方、后接词语空一方'],
      [[wGood, U('，'), wPeace], 1, 'before', '「，」前面', '逗号与前面的词之间不空方'],
      [[wChina, U('、'), wPeace], 1, 'after', '「、」后面', '顿号前不空方、后接词语空一方'],
      [[wRead, U('；'), wWork], 1, 'after', '「；」后面', '分号前不空方、后接词语空一方'],
      [[wDay, U('：'), wGood], 1, 'after', '「：」后面', '冒号前不空方、后接词语空一方'],
      [[wPeace, U('。'), wGood], 1, 'after', '「。」后面', '句号前后都不空方'],
      [[wHow, U('？'), wLove], 1, 'after', '「？」后面', '问号前后都不空方'],
      [[wLove, U('！'), wPeace], 1, 'after', '「！」后面', '叹号前后都不空方'],
      [[wYour, U('“'), wPeace, U('”')], 1, 'before', '「“」前面', '开双引号前接词语时要空一方'],
      [[U('“'), wPeace, U('”'), wGood], 2, 'after', '「”」后面', '闭双引号后接词语时要空一方'],
      [[wLove, U('《'), wChina, U('》')], 1, 'before', '「《」前面', '开书名号前接词语时要空一方'],
      [[U('《'), wChina, U('》'), wRead], 2, 'after', '「》」后面', '闭书名号后接词语时要空一方'],
      [[wChina, U('（'), wPeace, U('）'), wWork], 1, 'before', '「（」前面', '圆括号前后都不空方'],
      [[wChina, U('（'), wPeace, U('）'), wWork], 3, 'after', '「）」后面', '圆括号前后都不空方'],
      [[wChina, U('·'), wPeace], 1, 'after', '「·」后面', '间隔号前后都不空方'],
      [[wFriend, U('：'), U('“'), wGood, U('”')], 1, 'after', '「：」与「“」之间', '「：」后空且「“」前空，两标点之间空一方'],
      [[wFriend, U('，'), U('“'), wGood, U('”')], 1, 'after', '「，」与「“」之间', '「，」后空且「“」前空，两标点之间空一方'],
      [[wPeace, U('。'), U('“'), wGood, U('”')], 1, 'after', '「。」与「“」之间', '句号不后空，因此「。“」之间不空方'],
      [[wFriend, U('：'), U('“'), wGood, U('！'), U('”')], 4, 'after', '「！」与「”」之间', '叹号不后空，闭引号不前空，紧挨不空方'],
      [[U('《'), wChina, U('》'), U('，'), wGood], 2, 'after', '「》」与「，」之间', '「》」后空但「，」不前空，紧挨不空方'],
    ];
    const punctJudge = [];
    judgeSpecs.forEach(([toks, idx, side, targetLabel, explainText], n) => {
      if (toks.some((t) => !t)) return;
      const p = buildPhrase(toks, translator);
      if (!p) return;
      const prev = toks[idx - 1];
      const cur = toks[idx];
      const next = toks[idx + 1];
      let answer = false;
      if (side === 'before' && prev) {
        const rp = prev.k === 'u' ? sp[prev.c] : null;
        const rc = sp[cur.c];
        answer = prev.k === 'u' ? !!(rp && rp.after && rc && rc.before) : !!(rc && rc.before);
      } else if (side === 'after' && next) {
        const rc = sp[cur.c];
        const rn = next.k === 'u' ? sp[next.c] : null;
        answer = next.k === 'u' ? !!(rc && rc.after && rn && rn.before) : !!(rc && rc.after);
      }
      const key = 'pj:' + n;
      punctJudge.push({
        id: key, key, family: 'punct', cat: '标点', chars: p.chars, targetLabel, answer,
        cells: p.cells, cellsText: p.cellsText, explainText, rules: [],
        sig: 'pj|' + p.chars + '|' + targetLabel + '|' + answer,
      });
    });

    return { punctGuide, punctWords, punctJudge };
  }

  /**
   * @param {{rules: object, translator: object}} o rules = parseRules 的结果；translator = createTranslator 的结果（ok）
   */
  function build(o) {
    const { rules, translator } = o;
    const marker = translator.marker;
    const words = [];
    const seen = new Set();
    for (const r of rules.rules) {
      (r.examples || []).forEach((e, idx) => {
        if ((e[2] || '').includes(Rules.UNSUPPORTED_MARK)) return;
        const dupe = e[0] + '|' + e[1];
        if (seen.has(dupe)) return;
        const res = translator.word(e[1], e[0]);
        if (!res.ok) return;
        seen.add(dupe);
        const cells = res.cells.map((c) => c.dots.slice());
        const key = 'w:' + r.id + '#' + idx;
        words.push({
          id: key, key, ruleId: r.id, chars: e[0], pinyin: e[1], display: marker ? e[1].split(marker).join('') : e[1], note: e[2] || '',
          result: res, cells, cellsText: cellsKey(cells), sig: e[0] + '|' + e[1] + '|' + cellsKey(cells),
        });
      });
    }

    const judge = [];
    const typesOf = (ids) => new Set(ids.flatMap((t) => (rules.byType.get(t) || []).map((r) => r.id)));
    const toneRules = typesOf(TONE_TYPES);
    const contractRules = typesOf(CONTRACT_TYPES);
    const contractRule = (rules.byType.get('contraction') || [])[0];
    const blockRule = (rules.byType.get('blockContraction') || [])[0];
    for (const w of words) {
      w.result.syllables.forEach((s, k) => {
        const kinds = s.cells.map((c) => c.kind);
        const special = kinds.some((x) => x === 'contraction' || x === 'special');
        if (toneRules.has(w.ruleId) && s.tone && !special && s.toneDecision) {
          const why = [s.toneDecision.rule].concat(s.notes.filter((n) => n.what === 'disabled').map((n) => n.rule)).filter(Boolean);
          const answer = s.toneDecision.write;
          judge.push({ id: 'j:t:' + w.key + '.' + k, key: 'j:t:' + w.key + '.' + k, family: 'tone', word: w, syllable: k, raw: s.raw, answer, rules: [...new Set(why)],
            sig: w.sig + '|' + k + '|' + answer });
        }
        if (contractRules.has(w.ruleId) && s.char != null) {
          const contracted = kinds.length > 0 && kinds.every((x) => x === 'contraction');
          const blocked = s.notes.some((n) => n.what === 'contractionBlocked');
          if (contracted || blocked) {
            const why = contracted ? [contractRule && contractRule.id] : [blockRule && blockRule.id, contractRule && contractRule.id];
            judge.push({ id: 'j:c:' + w.key + '.' + k, key: 'j:c:' + w.key + '.' + k, family: 'contract', word: w, syllable: k, raw: s.raw, char: s.char, answer: contracted,
              rules: why.filter(Boolean), sig: w.sig + '|' + k + '|' + contracted });
          }
        }
      });
    }
    const families = {};
    for (const f of ['tone', 'contract']) {
      const list = judge.filter((x) => x.family === f);
      families[f] = list.length >= MIN_JUDGE && list.some((x) => x.answer) && list.some((x) => !x.answer);
    }
    const judgeUsable = judge.filter((x) => families[x.family]);

    const cards = rules.rules.map((r) => {
      const exList = words.filter((x) => x.ruleId === r.id).map((w) => ({ key: w.key, chars: w.chars, pinyin: w.display, cells: w.cells, note: w.note }));
      const rawForms = r.forms || [];
      const formList = rules.forms.filter((f) => f.rule === r.id).map((f) => {
        const raw = rawForms.find((rf) => rf.word === f.word);
        return { word: f.word, pinyin: f.pinyin, cells: f.dots.map((d) => d.slice()), desc: (raw && raw.desc) || '' };
      });
      let example = null;
      if (exList.length) example = { chars: exList[0].chars, pinyin: exList[0].pinyin, cells: exList[0].cells };
      else if (formList.length) example = { chars: formList[0].word, pinyin: formList[0].pinyin, cells: formList[0].cells };
      const detail = buildRuleDetail(r, words, rules, translator);
      return { key: 'c:' + r.id, id: r.id, rule: r, example, examples: exList, forms: formList, detail };
    });
    const cats = [];
    for (const c of cards) { const hit = cats.find((x) => x.name === c.rule.cat); if (hit) hit.count++; else cats.push({ name: c.rule.cat, count: 1 }); }

    const { punctGuide, punctWords, punctJudge } = Annotate ? buildPunctModule(words, translator) : { punctGuide: [], punctWords: [], punctJudge: [] };
    const all = words.concat(judgeUsable);
    const allExtended = all.concat(punctWords, punctJudge);
    return {
      words, judge: judgeUsable, judgeAll: judge, families, cards, cats,
      punctGuide, punctWords, punctJudge,
      byKey: new Map(all.map((x) => [x.key, x])),
      allByKey: new Map(allExtended.map((x) => [x.key, x])),
      /** 进度清洗用：{key, sig} 清单（含词句与标点规则题）。 */
      entries: all.map((x) => ({ key: x.key, sig: x.sig })),
      allEntries: allExtended.map((x) => ({ key: x.key, sig: x.sig })),
      rule: (id) => rules.byId.get(id),
    };
  }

  /** 第一个不同的方（0 起；全相同返回 -1）。两边都是各方点位数组，空方为 []。 */
  function firstDiff(expected, answer) {
    const n = Math.max(expected.length, answer.length);
    for (let i = 0; i < n; i++) {
      const a = expected[i];
      const b = answer[i];
      if (!a || !b || a.join('') !== b.join('')) return i;
    }
    return -1;
  }

  /**
   * 指出第一个出错的方来自哪条规则（或哪张字表）。
   * @param {{cells:object[], syllables:object[]}} result 标准答案（translator 的结果）
   * @param {number[][]} answer 作答的各方（空方为 []）
   * @param {object} translator
   * @returns {null|{index:number, kind:string, syllable:string|null, rules:string[], hint:string|null, expected:number[]|null}}
   *   kind = 标准答案这一方的类别（initial / final / tone / contraction / special / space / punct，或作答多出来的 extra）；
   *   hint = toneShouldOmit | toneMissing | spaceMissing | spaceExtra | contractionBlocked | contractionMissed | null
   */
  function explain(result, answer, translator) {
    const i = firstDiff(result.cells.map((c) => c.dots), answer);
    if (i < 0) return null;
    const e = result.cells[i];
    const user = answer[i] || [];
    const prev = i > 0 ? result.cells[i - 1] : null;
    const ps = prev && prev.syllable >= 0 ? result.syllables[prev.syllable] : null;
    // 多写了应省写的声调（这一方在标准答案里是下一个音节，或已经没有了）
    if (ps && ps.tone && ps.toneDecision && !ps.toneDecision.write && user.join('') === translator.toneDots(ps.tone).join('')) {
      return { index: i, kind: e ? e.kind : 'extra', syllable: ps.raw, rules: [ps.toneDecision.rule], hint: 'toneShouldOmit', expected: e ? e.dots.slice() : null };
    }
    if (!e) return { index: i, kind: 'extra', syllable: null, rules: [], hint: null, expected: null };
    const s = e.syllable >= 0 ? result.syllables[e.syllable] : null;
    let rules = [];
    let hint = null;
    if (e.rule) rules.push(e.rule);
    if (s) for (const n of s.notes) if (n.rule) rules.push(n.rule);
    if (s && e.kind === 'tone' && s.toneDecision) rules.push(s.toneDecision.rule);
    // 漏写空方 / 多写空方
    if (e.kind === 'space' && user.length > 0) hint = 'spaceMissing';
    else if (user.length === 0 && e.dots.length > 0 && answer[i] !== undefined) hint = 'spaceExtra';
    // 漏掉了应写的声调（作答这一方正好是标准答案的下一方）
    else if (e.kind === 'tone' && answer[i] && result.cells[i + 1] && answer[i].join('') === result.cells[i + 1].dots.join('')) hint = 'toneMissing';
    // 后接零声母误简写（11.2）：标准答案当前音节被阻断，且用户已写入该字简写序列却直接跳到后续方
    else if (s && s.notes.some((n) => n.what === 'contractionBlocked')) {
      const cRule = (translator.rules.byType.get('contraction') || [])[0];
      const cForm = cRule && translator.rules.forms.find((f) => f.rule === cRule.id && f.word === s.char);
      const sylStart = result.cells.findIndex((c) => c.syllable === e.syllable);
      if (cForm && sylStart >= 0 && answer.length >= sylStart + cForm.dots.length) {
        const userSlice = answer.slice(sylStart, sylStart + cForm.dots.length).map((d) => d.join('')).join('|');
        const cSlice = cForm.dots.map((d) => d.join('')).join('|');
        if (userSlice === cSlice) hint = 'contractionBlocked';
      }
    } else if (e.kind === 'contraction' || (ps && ps.cells.every((c) => c.kind === 'contraction'))) {
      if (ps && ps.cells.every((c) => c.kind === 'contraction') && e.kind !== 'contraction') {
        const cRule = (translator.rules.byType.get('contraction') || [])[0];
        if (cRule && !rules.includes(cRule.id)) rules.push(cRule.id);
      }
      hint = 'contractionMissed';
    }
    return { index: i, kind: e.kind, syllable: s ? s.raw : null, rules: [...new Set(rules)], hint, expected: e.dots.slice() };
  }

  /**
   * 「盲文读词」的选项：目标 + 其他例词；点位序列两两不同、显示文字两两不同；优先取长度相近的。
   * @param {object[]} words
   * @param {object} target
   * @param {'chars'|'pinyin'} ask 选项显示汉字还是拼音
   * @returns {{key:string, text:string, word:object}[]|null} 凑不出 2 个选项返回 null
   */
  function readOptions(words, target, ask, rng, n) {
    const text = (w) => (ask === 'chars' ? w.chars : w.display);
    const used = new Set([target.cellsText]);
    const shown = new Set([text(target)]);
    const pool = Pick.shuffle(words.filter((w) => w.key !== target.key), rng)
      .sort((a, b) => Math.abs(a.cells.length - target.cells.length) - Math.abs(b.cells.length - target.cells.length));
    const chosen = [];
    for (const w of pool) {
      if (chosen.length >= n - 1) break;
      if (used.has(w.cellsText) || shown.has(text(w))) continue;
      used.add(w.cellsText);
      shown.add(text(w));
      chosen.push(w);
    }
    if (!chosen.length) return null;
    chosen.splice(Math.floor(rng() * (chosen.length + 1)), 0, target);
    return chosen.map((w) => ({ key: w.key, text: text(w), word: w }));
  }

  /** 逐方判分（空方为 []）：沿用多方符号的判分。 */
  const judgeCells = (expected, answer) => Seq.judgeSeq(expected, answer);

  return { TONE_TYPES, CONTRACT_TYPES, MIN_JUDGE, build, firstDiff, explain, readOptions, judgeCells, cellsKey, dotsText };
});
