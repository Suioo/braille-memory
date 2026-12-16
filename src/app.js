// 触屏设备不自动聚焦按钮（否则手机上会一直显示焦点描边）
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/**
 * 应用入口：启动、路由、共享上下文、键盘分发、存档、截图预设。
 * 页面在 src/views/*.js，以 window.BMViews[name](ctx, params) → {el, onKey?, destroy?, api?} 注册。
 */
(function (root) {
  'use strict';
  const { h, ICON, nextFrame } = root.BMDom;
  const W = root.BMW;
  const STR = root.STR;
  const P = root.BMProgress;
  const Views = root.BMViews;

  const $app = document.getElementById('app');
  const $status = document.getElementById('status');
  const android = /Android/i.test(navigator.userAgent);
  document.documentElement.dataset.platform = android ? 'android' : 'desktop';

  /** 共享上下文（页面只通过它读写状态）。 */
  const ctx = {
    table: [], cats: [], rowsById: new Map(), plan: [], cfg: null, progress: null,
    extraRows: null, ext: null, translator: null, ruleData: null, module: 'base', extScope: 'all', ruleScope: 'all', ruleQtype: 'mix', ruleCat: 'all', symbolScope: 'all', learnView: 'card', textScope: 'all', // 扩展符号：extraRows 为 null = 无扩展表，相关入口隐藏
    shot: false, rng: Math.random,
    get settings() { return ctx.progress.settings; },
  };
  let current = null;
  let timers = [];
  /** 底部导航的四个标签页。 */
  const TABS = [
    { key: 'learn', label: STR.tabLearn, icon: ICON.learn },
    { key: 'practice', label: STR.tabPractice, icon: ICON.practice },
    { key: 'course', label: STR.tabCourse, icon: ICON.course },
    { key: 'me', label: STR.tabMe, icon: ICON.me },
  ];

  /**
   * 跳转页面。params.focus = 进入后要聚焦的选择器。
   * opts.dir：'fwd' 前进（共享轴 X）、'back' 返回、'tab' 标签切换（淡入穿透）、'none' 无动画（原地刷新）。
   */
  let currentName = null;
  let forceDir = null; // 预测性返回确认时：页面自己处理返回（onKey 里 ctx.go）也不再播入场动画，避免在手势动画之后又闪一下
  let tabTransition = null;
  let tabRequest = 0;
  ctx.go = function (name, params, opts) {
    const request = opts && opts.dir === 'none' ? tabRequest : ++tabRequest;
    if (tabTransition && (!opts || opts.dir !== 'none')) {
      const pending = tabTransition;
      pending.skipTransition();
      pending.updateCallbackDone.then(() => {
        if (request === tabRequest) {
          tabTransition = null;
          delete document.documentElement.dataset.tabSlide;
          ctx.go(name, params, opts);
        }
      });
      return;
    }
    // 截取已渲染的玻璃页再移动：避免两整页的 backdrop-filter 在移动中逐帧重新采样。
    // 导航留在实时 DOM 中，手势与指示块不进入截图。
    const glassTab = document.documentElement.dataset.style === 'glass' && current && current.tab && TABS.some((t) => t.key === name);
    if (glassTab && name !== currentName && (!opts || !opts.dir || opts.dir === 'tab') &&
        !android && !ctx.shot && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const html = document.documentElement;
      html.dataset.tabSlide = TABS.findIndex((t) => t.key === name) > TABS.findIndex((t) => t.key === current.tab) ? 'r' : 'l';
      const transition = document.startViewTransition(() => ctx.go(name, params, { dir: 'none' }));
      tabTransition = transition;
      transition.ready.catch(() => {}); // 连续输入主动跳过截图动画时，ready 会以 AbortError 拒绝。
      transition.finished.catch(() => {}).finally(() => {
        if (tabTransition === transition) { tabTransition = null; delete html.dataset.tabSlide; }
      });
      return;
    }
    if (ctx.progress) document.documentElement.dataset.view = ctx.settings.mirror ? 'mirror' : 'read'; // 视角小字（styles.css 的 .cell-card::before）
    ctx.clearLater();
    ctx.fx.cancel(); // 换页：立即停掉粒子 / 光圈
    const wasTab = !!(current && current.tab);
    if (current && current.destroy) current.destroy();
    params = params || {};
    const oldBody = $app.querySelector('.page-body');
    const keepScroll = (opts && opts.dir) === 'none' && name === currentName && oldBody ? oldBody.scrollTop : 0;
    const view = Views[name](ctx, params);
    current = view;
    currentName = name;
    if (root.BMFrameProbe) { root.BMFrameProbe.scene(name); root.BMFrameProbe.tag('转场', 520); }
    const isTab = !!view.tab;
    // 标签页之间切换（含原地刷新）：保留同一个 .screen 和底栏，只换中间的页面——底栏的模糊、背景的流动都不中断，不会「先透明再模糊」
    const oldScreen = $app.querySelector(':scope > .screen.with-nav');
    const oldNav = oldScreen && oldScreen.querySelector(':scope > .nav-bar');
    const oldPage = oldScreen && oldScreen.querySelector(':scope > .page:not(.page-leaving)');
    if (isTab && wasTab && oldNav && oldPage && oldNav.setCurrent) {
      // 不让快速连点累积多张仍带实时模糊的退出页。
      oldScreen.querySelectorAll(':scope > .page-leaving').forEach((el) => el.remove());
      let dir2 = (opts && opts.dir) || 'tab';
      if (dir2 === 'tab' && ctx.lastTab && ctx.lastTab !== view.tab) {
        const at = (k) => TABS.findIndex((t) => t.key === k);
        dir2 = at(view.tab) > at(ctx.lastTab) ? 'tab-r' : 'tab-l';
      } else if (dir2 === 'tab') dir2 = 'none';
      for (const c of [...oldScreen.classList]) if (c.startsWith('anim-')) oldScreen.classList.remove(c);
      oldNav.setCurrent(view.tab);
      if (dir2 === 'none' || ctx.shot) {
        oldScreen.replaceChild(view.el, oldPage);
      } else {
        const noLeave = android && document.documentElement.dataset.style === 'glass';
        if (noLeave) {
          oldScreen.replaceChild(view.el, oldPage);
        } else {
          // 新旧页面同时动：旧页向反方向滑出淡出（叠在上面、不可点），新页从另一侧滑入——不再是旧页瞬间消失
          oldScreen.insertBefore(view.el, oldPage);
          oldPage.classList.add('page-leaving', dir2 === 'tab-r' ? 'leave-l' : 'leave-r');
          oldPage.setAttribute('aria-hidden', 'true'); oldPage.inert = true;
          setTimeout(() => oldPage.remove(), 460);
          void oldScreen.offsetWidth;
        }
        const cls = 'anim-' + dir2;
        const token = (oldScreen._animToken || 0) + 1;
        oldScreen._animToken = token;
        oldScreen.classList.add(cls);
        const done = () => { if (oldScreen._animToken === token) oldScreen.classList.remove(cls); };
        view.el.addEventListener('animationend', (e) => { if (e.target === view.el) done(); });
        setTimeout(done, 700);
      }
      ctx.lastTab = view.tab;
      if (keepScroll) { const nb = oldScreen.querySelector('.page-body'); if (nb) nb.scrollTop = keepScroll; }
      const tgt = (params.focus && oldScreen.querySelector(params.focus)) || (COARSE ? null : oldScreen.querySelector('[data-autofocus]'));
      (tgt || oldScreen).focus({ preventScroll: true });
      syncHistory();
      return view;
    }
    const screen = h('main', { class: 'screen' + (isTab ? ' with-nav' : ''), tabindex: '-1' }, view.el,
      isTab ? W.navBar(TABS, view.tab, (k, byKey) => ctx.go(k, byKey ? { focus: '.nav-item.active' } : {}, { dir: 'tab' })) : null);
    let dir = forceDir || (opts && opts.dir);
    if (dir == null) dir = isTab ? (wasTab ? 'tab' : 'back') : 'fwd';
    // 标签页之间切换：内容按标签的左右位置从对应一侧滑入，和底部指示块的移动方向一致
    if (dir === 'tab' && isTab && wasTab && ctx.lastTab && ctx.lastTab !== view.tab) {
      const at = (k) => TABS.findIndex((t) => t.key === k);
      dir = at(view.tab) > at(ctx.lastTab) ? 'tab-r' : 'tab-l';
    }
    if (dir !== 'none') {
      const cls = 'anim-' + dir;
      screen.classList.add(cls);
      // 动画一结束就摘掉类：玻璃风格靠它在转场期间暂停模糊，结束后恢复（兜底定时器防止动画被关掉时类一直留着）
      const done = () => screen.classList.remove(cls);
      view.el.addEventListener('animationend', (e) => { if (e.target === view.el) done(); });
      setTimeout(done, 700);
    }
    if (isTab) ctx.lastTab = view.tab;
    $app.replaceChildren(screen);
    if (!ctx.shot && screen.querySelector('.cell-card.input-cell')) setTimeout(() => ctx.flashView(), 350); // 进入答题：提示一下当前视角
    const navEl = screen.querySelector('.nav-bar');
    if (navEl && navEl.start) navEl.start(); // 导航指示块在首次绘制前就位
    // 原地刷新（设置项改动等）保留滚动位置，否则「设置」页每点一下都会跳回顶部
    if (keepScroll) { const nb = screen.querySelector('.page-body'); if (nb) nb.scrollTop = keepScroll; }
    const target = (params.focus && screen.querySelector(params.focus)) || (COARSE ? null : screen.querySelector('[data-autofocus]'));
    (target || screen).focus({ preventScroll: true });
    syncHistory();
    return view;
  };

  // ---------- 返回键（Android WebView 的返回走 history）：不在根标签「学习」时保留一条历史 ----------
  let pushed = false;
  let ignorePop = false;
  const ESC = { key: 'Escape', repeat: false, preventDefault() {} };
  function syncHistory() {
    if (ctx.shot || !current) return;
    const want = !current.tab && !current.noBack; // noBack：页面自己说「现在返回就该退出应用」（欢迎页第一步）→ 交给系统，手势回桌面
    try {
      if (root.BMPredictiveBack) root.BMPredictiveBack.sync(want); // 不在根页才接管返回手势（预测性返回）；根页交给系统
      if (want && !pushed) { history.pushState({ bm: 1 }, ''); pushed = true; }
      else if (!want && pushed) { pushed = false; ignorePop = true; history.back(); }
    } catch (_) { /* file:// 等不支持时忽略 */ }
  }
  /** 返回（手柄 B 键）：与 Esc / 系统返回键一致——先让页面处理（关确认行、全屏页返回），没处理就回到上一级；已在「学习」根页则不动。 */
  ctx.currentView = () => current;
  ctx.syncBack = () => syncHistory();
  /** @returns {boolean} 做了什么（跳过启动画面 / 页面处理 / 回到上一级）；已在根页「学习」且没什么可返回时 false（Android 此时退出应用）。 */
  ctx.back = (opts) => {
    forceDir = (opts && opts.dir) || null;
    try { return backNow(opts); } finally { forceDir = null; }
  };
  const backNow = (opts) => {
    if (root.BMSplash && root.BMSplash.active) { root.BMSplash.skip(); return true; }
    if (!current) return false;
    if (current.onKey && current.onKey(ESC)) return true;
    if (current.tab) return false; // 四个主标签页：返回交给系统（回桌面）
    ctx.go(ctx.lastTab || 'learn', {}, { dir: (opts && opts.dir) || 'back' });
    return true;
  };
  /** 预测性返回的「底下那一页」：把返回会去的页面先做出来垫在下面（不改当前状态）；根页返回 null。用完调用 dispose。 */
  ctx.peekBack = () => {
    if (!current || current.tab || current.noPeek) return null;
    const name = ctx.lastTab || 'learn';
    const v = Views[name](ctx, {});
    const nav = v.tab ? W.navBar(TABS, v.tab, () => {}) : null;
    const el = h('main', { class: 'screen' + (nav ? ' with-nav' : ''), 'aria-hidden': 'true' }, v.el, nav);
    el.inert = true;
    return { el, attached: () => { if (nav && nav.start) nav.start(); }, dispose: () => { try { if (v.destroy) v.destroy(); } catch (_) { /* 忽略 */ } } };
  };
  if (root.BMPredictiveBack) root.BMPredictiveBack.init({ getScreen: () => $app.querySelector(':scope > .screen:not([aria-hidden])'), getHost: () => $app, peek: () => ctx.peekBack(), currentView: () => current, back: (o) => ctx.back(o) });
  // Android 系统返回键 / 返回手势：Capacitor 的 App 插件把它交给这里（没有这个监听时系统直接把应用退到桌面）。
  // 先走应用自己的返回（关确认行、全屏页返回上一级），在四个主标签页则交给系统直接回桌面。
  try {
    const cap = root.Capacitor;
    if (!ctx.shot && cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && typeof cap.addListener === 'function') {
      cap.addListener('App', 'backButton', () => { if (!ctx.back()) { try { cap.nativePromise('App', 'exitApp').catch(() => {}); } catch (_) { /* 忽略 */ } } });
    }
  } catch (_) { /* 非原生环境 */ }
  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (root.BMSplash && root.BMSplash.active) { root.BMSplash.skip(); return; } // 启动画面期间：返回键只算「跳过」，不操作底下的页面
    pushed = false;
    if (!current) return;
    const handled = current.onKey && current.onKey(ESC); // 与 Esc 相同：全屏页返回、取消确认
    if (!handled) ctx.go(ctx.lastTab || 'learn', {}, { dir: current.tab ? 'tab' : 'back' });
    syncHistory();
  });
  /** 页面内定时器（跳转时自动清除）。 */
  ctx.later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
  ctx.clearLater = () => { timers.forEach(clearTimeout); timers = []; };
  /** 读屏播报。 */
  ctx.say = (text) => { $status.textContent = ''; requestAnimationFrame(() => { $status.textContent = text; }); };
  /** 短提示（Snackbar 风格，约 1.6 s 后移除；同时读屏播报）。 */
  ctx.toast = (text) => {
    const old = document.querySelector('.toast'); if (old) old.remove();
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text;
    document.body.append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 230); }, 1600); // 先淡出再移除
  };
  /** 复制文字到剪贴板（先用 Clipboard API，不行再用 execCommand）。@returns {Promise<boolean>} */
  ctx.copyText = async (text) => {
    try {
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) { await root.navigator.clipboard.writeText(text); return true; }
    } catch (_) { /* 退回旧办法 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.append(ta); ta.select();
      const done = !!(document.execCommand && document.execCommand('copy'));
      ta.remove();
      return done;
    } catch (_) { return false; }
  };
  /** 当前范围内的符号。 */
  ctx.scopeRows = () => (ctx.settings.scope === 'all' ? ctx.table : ctx.table.filter((r) => r.category === ctx.settings.scope));
  /** 答对后自动下一题的等待。 */
  ctx.autoNextMs = () => (ctx.settings.mirror ? ctx.cfg.timing.autoNextMirrorMs : ctx.cfg.timing.autoNextMs);

  let saving = Promise.resolve();
  /** 保存进度（串行，主进程原子写入；截图模式主进程不写盘）。 */
  ctx.save = () => {
    const snapshot = JSON.parse(JSON.stringify(ctx.progress));
    saving = saving.then(() => root.bm.saveProgress(snapshot)).catch(() => false);
    return saving;
  };
  ctx.fx = root.BMFx.create({
    doc: document,
    enabled: () => !!(ctx.progress && ctx.settings.fx),
    reduced: () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
  /** 震动（仅 Android 原生；其它平台空操作）。 */
  ctx.haptic = (kind, info) => {
    if ((kind === 'correct' || kind === 'pass') && root.BMFrameProbe) root.BMFrameProbe.tag('答对动画', 1300);
    root.BMHaptics.play(kind, !!(ctx.progress && ctx.settings.haptics)); // 手机震动：行为与开关不变
    if (root.BMPadHaptics) root.BMPadHaptics.play(kind, info); // 手柄震动：只受「手柄震动」开关控制（不看华丽动效 / 减弱动效），info.streak ≥ 2 的答对 = 连对
  };
  // 滚动条平时隐藏：滚动时显示，停下 0.9 秒后淡出（鼠标移到页面上时也显示，见样式）
  // 滚动条只在「用户自己滚动」时短暂出现：滚轮、拖动滚动条、方向 / 翻页键；展开折叠组、跳转定位等程序引起的滚动或高度变化不显示
  let userScrollAt = 0;
  const markUser = () => { userScrollAt = Date.now(); };
  document.addEventListener('wheel', markUser, { capture: true, passive: true });
  document.addEventListener('pointermove', (e) => { if (e.buttons) markUser(); }, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home|End| )/.test(e.key)) markUser(); }, true);
  document.addEventListener('scroll', (e) => {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains('page-body')) return;
    if (Date.now() - userScrollAt > 700) return;
    t.classList.add('is-scrolling');
    clearTimeout(t._scrollT);
    t._scrollT = setTimeout(() => t.classList.remove('is-scrolling'), 900);
  }, true);
  W.hooks.tick = () => ctx.haptic('tick'); // 分段按钮滑过 / 迷你点图翻面的轻震
  ctx.setMirror = (m) => {
    ctx.settings.mirror = !!m; ctx.save();
    document.documentElement.dataset.view = m ? 'mirror' : 'read';
    if (ctx.shot) return;
    // 有点阵卡时，在卡片上短暂显示视角小字；没有（学习页等）时弹一句说明
    if (!ctx.flashView()) ctx.toast(m ? STR.viewToastMirror : STR.viewToastRead);
  };
  /** 点阵卡顶部短暂显示「阅读视角 / 扎写视角」小字。@returns {boolean} 页面上有没有点阵卡 */
  ctx.flashView = () => {
    const cards = [...document.querySelectorAll('.screen .cell-card')].filter((c) => !c.closest('.face'));
    if (!cards.length) return false;
    for (const c of cards) c.classList.remove('view-flash');
    void cards[0].offsetWidth;
    for (const c of cards) c.classList.add('view-flash');
    return true;
  };
  ctx.setTheme = (t) => { ctx.settings.theme = t; root.bm.setTheme(t); ctx.save(); };
  ctx.setSeed = (name) => { ctx.settings.seed = name; root.BMTheme.setSeed(name); ctx.save(); };
  ctx.setStyle = (name) => { ctx.settings.style = name; root.BMTheme.setStyle(name); ctx.save(); };
  /** 把当前设置重新应用到界面（导入 / 撤销后）。 */
  function applySettings() {
    root.bm.setTheme(ctx.settings.theme);
    root.BMTheme.setSeed(ctx.settings.seed);
    root.BMTheme.setStyle(ctx.settings.style);
    ctx.fx.sync();
    if (root.BMFrameProbe) root.BMFrameProbe.set(ctx.settings.frameProbe);
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const catNames = () => ctx.cats.map((c) => c.name);
  /** 文本库 → 练习题目；没有翻盲文引擎时为 null（文本功能隐藏，已存文本原样保留）。 */
  ctx.rebuildTexts = () => {
    ctx.textData = null;
    try { if (ctx.translator) ctx.textData = root.BMTexts.buildItems(ctx.texts, ctx.translator); } catch (_) { ctx.textData = null; }
  };
  /** 规则 / 词句练习题目池（支持按专题筛选）。 */
  ctx.textRoundData = (textId) => (ctx.textData ? {
    words: ctx.textData.items.filter((i) => !textId || textId === 'all' || i.textId === textId), judge: [],
    rule: ctx.ruleData ? ctx.ruleData.rule : () => null, byKey: ctx.textData.byKey,
  } : null);
  const textEntries = () => (ctx.textData ? ctx.textData.entries : undefined);
  /** 清洗记录时用的当前 textEntries（文本库不可用 = undefined，记录原样保留）。 */
  ctx.normProgress = (raw) => {
    const p = P.normalizeProgress(raw, ctx.table, ctx.plan, ctx.cfg, catNames(), ctx.extraRows || undefined, ctx.ruleData ? (ctx.ruleData.allEntries || ctx.ruleData.entries) : undefined, textEntries());
    P.pruneTextRuns(p, new Set(ctx.texts.texts.map((t) => t.id)));
    return p;
  };
  /** 保存文本库（串行，与进度各自一条队列）。 */
  let savingTexts = Promise.resolve();
  ctx.saveTexts = () => {
    const snapshot = clone(ctx.texts);
    savingTexts = savingTexts.then(() => root.bm.saveTexts(snapshot)).catch(() => false);
    return savingTexts;
  };
  /** 换入新的文本库并重建题目、重新清洗进度里的文本记录。 */
  ctx.setTexts = (store) => {
    ctx.texts = store;
    ctx.rebuildTexts();
    ctx.progress = ctx.normProgress(ctx.progress);
  };
  /** 导出当前记录。@returns {Promise<'ok'|'canceled'|'fail'>} */
  ctx.exportRecord = async () => {
    const r = await root.bm.exportRecord(root.BMBackup.buildExport(ctx.progress, ctx.version, undefined, ctx.texts.texts.length ? ctx.texts : undefined), root.BMBackup.defaultFileName());
    return r && r.ok ? 'ok' : r && r.canceled ? 'canceled' : 'fail';
  };
  /** 选择并校验导入文件；不改动现有记录。@returns {Promise<{canceled:true}|{ok:false,reason:string}|{ok:true,progress,imported,skipped}>} */
  ctx.pickImport = async () => {
    const r = await root.bm.pickRecord();
    if (!r || !r.ok) return r && r.canceled ? { canceled: true } : { ok: false, reason: (r && r.reason) || 'read' };
    return root.BMBackup.parseImport(r.text, ctx.table, ctx.plan, ctx.cfg, catNames(), ctx.extraRows || undefined, ctx.ruleData ? (ctx.ruleData.allEntries || ctx.ruleData.entries) : undefined, ctx.translator ? {
      normalize: root.BMTexts.normalizeStore,
      current: ctx.texts,
      entries: (store) => { try { return root.BMTexts.buildItems(store, ctx.translator).entries; } catch (_) { return undefined; } },
    } : undefined);
  };
  /** 确认后覆盖：先备份当前记录，写入失败自动恢复。@returns {Promise<boolean>} */
  ctx.applyImport = async (next) => {
    await saving;
    await savingTexts;
    const bundle = { kind: 'bundle', progress: next.progress, texts: next.texts };
    const r = await root.BMBackup.applyImport({ kind: 'bundle', progress: clone(ctx.progress), texts: clone(ctx.texts) }, bundle, { saveBackup: root.bm.saveBackup, saveProgress: root.bm.saveProgress, saveTexts: root.bm.saveTexts });
    if (!r.ok) return false;
    if (next.texts) { ctx.texts = next.texts; ctx.rebuildTexts(); }
    ctx.progress = next.progress;
    ctx.hasUndo = true;
    applySettings();
    return true;
  };
  /** 撤销上次导入：恢复到导入前的记录。 */
  ctx.undoImport = async () => {
    await saving;
    await savingTexts;
    const r = await root.BMBackup.undoImport({ loadBackup: root.bm.loadBackup, saveProgress: root.bm.saveProgress, saveTexts: root.bm.saveTexts, clearBackup: root.bm.clearBackup });
    if (!r.ok) { if (r.reason === 'none') ctx.hasUndo = false; return false; }
    if (r.texts) { const n = root.BMTexts.normalizeStore(r.texts); ctx.texts = n.ok ? n.store : root.BMTexts.emptyStore(); ctx.rebuildTexts(); }
    ctx.progress = ctx.normProgress(r.data);
    ctx.hasUndo = false;
    applySettings();
    return true;
  };
  ctx.clearProgress = () => { ctx.progress = P.clearProgress(ctx.progress, ctx.cfg); ctx.save(); };

  // ---------- 键盘 ----------
  const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  document.addEventListener('keydown', (e) => {
    if (root.BMSplash && root.BMSplash.active) { // 启动画面期间：Enter / 空格 / Esc 跳过，其余（含 Tab）一律吞掉
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') root.BMSplash.skip();
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || !current) return;
    if (e.repeat && !NAV_KEYS.includes(e.key)) return;
    const a = document.activeElement;
    // 焦点在普通按钮上时，Enter/空格交给按钮本身（避免触发两次）；点位按钮上的 Enter 仍算「提交」
    const onButton = a && a.tagName === 'BUTTON' && !a.classList.contains('dot');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    if (a && a.classList && a.classList.contains('dot') && e.key === ' ') return;
    // 分段选择/课程图/瓷砖：方向键移动焦点
    if (NAV_KEYS.includes(e.key) && a && a.dataset && a.dataset.nav) {
      const group = [...document.querySelectorAll('[data-nav="' + a.dataset.nav + '"]')].filter((x) => !x.disabled);
      const i = group.indexOf(a);
      const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      const t = group[i + d];
      if (t) t.focus();
      e.preventDefault();
      return;
    }
    if (current.onKey && current.onKey(e)) e.preventDefault();
  });

  // ---------- 截图预设（只用 CSV 推出的数据） ----------
  /** 演示进度：部分符号有分数，前三课有星。 */
  function demoProgress() {
    const p = P.createProgress(ctx.cfg);
    p.settings.autoNext = false;
    p.settings.seed = shotSeed;
    p.settings.style = shotStyle;
    ctx.table.forEach((r, i) => {
      if (i % 6 === 2) p.symbols[r.id] = { sig: P.symSig(r), score: 2 + (i % 3) * 2, right: 3, wrong: 2 };
    });
    [3, 2, 1].forEach((stars, k) => {
      const L = ctx.plan[k];
      if (L) p.lessons[L.key] = { sig: L.sig, stars, bestAcc: [1, 0.9, 0.8][k], bestAvgSec: [5, 8, 11][k], plays: 1 };
    });
    return p;
  }
  /** 揭晓样张的作答：正确点位去掉一个、加上一个非正确点。 */
  function wrongPick(row) {
    const sel = new Set(row.dots);
    sel.delete(row.dots[row.dots.length > 1 ? 1 : 0]);
    const add = [1, 2, 3, 4, 5, 6].find((n) => !row.dots.includes(n));
    if (add) sel.add(add);
    return [...sel];
  }
  const demoRow = () => ctx.table.find((r) => r.dots.length >= 3 && r.dots.length <= 5) || ctx.table[0];
  const weakIds = () => P.weakRows(ctx.progress, ctx.table).map((r) => r.id);
  const LESSON_DEMO = 3;
  let shotSeed = root.BMPalette.DEFAULT_SEED;
  let shotStyle = 'material';

  const SHOTS = {
    welcome: () => ctx.go('welcome'),
    'welcome-2': async () => { ctx.go('welcome'); document.querySelector('.welcome-actions .btn.filled').click(); },
    'welcome-3': async () => { ctx.go('welcome'); for (let i = 0; i < 2; i++) document.querySelector('.welcome-actions .btn.filled').click(); },
    'welcome-4': async () => { ctx.go('welcome'); for (let i = 0; i < 3; i++) document.querySelector('.welcome-actions .btn.filled').click(); },
    practice: () => ctx.go('practice'),
    course: () => ctx.go('course'),
    me: () => ctx.go('me'),
    'me-confirm': () => {
      ctx.go('me', { confirm: true });
      document.querySelector('[data-key="clear"]').scrollIntoView({ block: 'end' });
    },
    /** 走完整轮（全部答对，经 finish → 结果页）。 */
    'round-done': () => {
      const v = ctx.go('round', { mode: 'practice' });
      for (let k = 0; k < 40 && current === v && v.api.q; k++) {
        const q = v.api.q;
        if (q.type === 'dots') { v.api.select(q.row.dots); v.api.submit(); } else v.api.pick(q.row.id);
        v.api.cont();
      }
    },
    /** 走完整课（测验全对，经 finish → 记录 → 课结果）。 */
    'lesson-done': () => {
      const v = ctx.go('lesson', { index: LESSON_DEMO });
      v.api.skipTo('test');
      for (let k = 0; k < 40 && current === v; k++) { v.api.select(v.api.row.dots); v.api.submit(); v.api.cont(); }
    },
    'learn-front': () => ctx.go('learn'),
    'learn-back': () => ctx.go('learn', { flipped: true }),
    'learn-mirror': () => { ctx.settings.mirror = true; ctx.go('learn', { flipped: true }); },
    'practice-dots': () => {
      const r = demoRow();
      ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } }).api.select(r.dots.slice(0, 2));
    },
    'practice-wrong': () => {
      const r = demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      v.api.select(wrongPick(r));
      v.api.submit();
    },
    'practice-choose': () => {
      const r = demoRow();
      ctx.go('round', { mode: 'practice', force: { type: 'choose', rowId: r.id } });
    },
    'practice-wrong-mirror': () => {
      ctx.settings.mirror = true;
      const r = demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      v.api.select(wrongPick(r));
      v.api.submit();
    },
    'practice-correct': () => {
      const r = demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      v.api.select(r.dots);
      v.api.submit();
    },
    'practice-choose': () => ctx.go('round', { mode: 'practice', force: { type: 'choose', rowId: demoRow().id } }),
    /** 答对的整体反馈：输出答对瞬间正在播放的动画名（应含 fx-cheer-jump / fx-cheer-card / fx-cheer-mini）。 */
    'practice-cheer': () => {
      const r = ctx.table.find((x) => x.symbol === 'k、q') || demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      v.api.select(r.dots);
      v.api.submit();
      console.warn('cheer anims=' + [...new Set(document.getAnimations().map((a) => a.animationName).filter(Boolean))].join(','));
    },
    /** 同上，但把动画定格在约 260 ms 处截图（看飘字、上跳、发光的样子）。 */
    'practice-cheer-mid': async () => {
      const r = ctx.table.find((x) => x.symbol === 'k、q') || demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      await new Promise((res) => setTimeout(res, 400));
      v.api.select(r.dots);
      v.api.submit();
      await new Promise((res) => requestAnimationFrame(res));
      for (const a of document.getAnimations()) { try { a.currentTime = 260; a.commitStyles(); } catch (_) { /* 忽略 */ } a.cancel(); }
    },
    /** 扎写视角答对：小点图先按扎写弹出，约 0.6 s 后自动翻成阅读视角；之后不应再有动画（不闪）。 */
    'practice-mirror-flip': async () => {
      ctx.settings.mirror = true;
      const r = demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      await new Promise((res) => setTimeout(res, 400));
      v.api.select(r.dots);
      v.api.submit();
      const m = () => document.querySelector('.prompt .mini-cell');
      const st = () => m().getAttribute('aria-pressed') + '/' + m().getAnimations().map((x) => (x.animationName || 'js') + ':' + x.playState).join('+');
      const a = st();
      await new Promise((res) => setTimeout(res, 1300));
      console.warn('mirror-flip start=' + a + ' end=' + st() + ' label=' + m().getAttribute('aria-label'));
    },
    /** 「k、q」这类宽符号：作答前 / 答对后，题面不应跳动或越界。 */
    'practice-kq': () => { const r = ctx.table.find((x) => x.symbol === 'k、q') || demoRow(); ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } }).api.select(r.dots); },
    'practice-kq-correct': () => {
      const r = ctx.table.find((x) => x.symbol === 'k、q') || demoRow();
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: r.id } });
      v.api.select(r.dots);
      v.api.submit();
    },
    'practice-choose-wrong': () => {
      const v = ctx.go('round', { mode: 'practice', force: { type: 'choose', rowId: demoRow().id } });
      v.api.pick(v.api.q.options.find((o) => o.id !== v.api.q.row.id).id);
    },
    review: () => ctx.go('round', { mode: 'review', force: { type: 'dots' } }),
    wrong: () => ctx.go('round', { mode: 'wrong', force: { type: 'choose' } }),
    result: () => ctx.go('result', {
      summary: { mode: 'practice', total: 10, correct: 8, acc: 0.8, totalSec: 52.4, avgSec: 5.24, wrongIds: weakIds().slice(0, 2) },
      bestStreak: 6,
    }),
    /** 连续答对 3 题（答案取自当前题目的 CSV 行），停在第 3 题揭晓态，顶栏应显示「连对 3」。 */
    'practice-streak': () => {
      const v = ctx.go('round', { mode: 'practice', force: { type: 'dots', rowId: demoRow().id } });
      for (let k = 0; k < 3; k++) {
        if (k) v.api.cont();
        const q = v.api.q;
        if (q.type === 'dots') { v.api.select(q.row.dots); v.api.submit(); } else v.api.pick(q.row.id);
      }
    },
    /** 设置页滚到底，点最下面的开关/按钮后仍应停在原位（输出 scrollTop 前后值）。 */
    'me-scroll': async () => {
      ctx.go('me');
      await new Promise((r) => setTimeout(r, 80));
      const b = document.querySelector('.page-body');
      b.scrollTop = b.scrollHeight;
      const before = b.scrollTop; const max0 = b.scrollHeight - b.clientHeight;
      const sws = document.querySelectorAll('.switch');
      sws[sws.length - 1].click();
      await new Promise((r) => setTimeout(r, 80));
      const after = document.querySelector('.page-body').scrollTop;
      console.warn('me-scroll before=' + before + ' after=' + after + ' max=' + max0);
    },
    /** 设置页底部「关于」：点按 5 次版本号再按住约 1.5 秒后显示反馈行。 */
    /** e2e（tools/ai-e2e.js，配合本机模拟接口）：保存配置 → 查询模型 → 新建文本 → AI 校对。 */
    'ai-mock': async () => {
      const AIc = root.BMAi;
      const cfg = { preset: 'custom', kind: 'openai', base: 'http://127.0.0.1:18080/v1', key: 'sk-e2e', model: 'mock-a' };
      await root.bm.aiSetConfig(cfg);
      await root.BMAiViews.loadConfig(ctx);
      const m = await root.bm.aiRequest(AIc.modelsRequest(ctx.aiConfig));
      const models = AIc.parseModels('openai', m.text) || [];
      const lib = await new Promise((res) => { const s = document.createElement('script'); s.src = 'vendor/pinyin-pro.js'; s.onload = () => res(root.BMPinyinProvider.createProvider(root.pinyinPro, {})); document.head.append(s); });
      const r = root.BMTexts.createText(ctx.texts, { title: 'e2e', raw: '老师们来了，小朋友高高兴兴地回家。', source: 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
      ctx.setTexts(root.BMTexts.addText(ctx.texts, r.text));
      const out = await root.BMAiViews.reviewText(ctx, r.text.id, () => {});
      const toks = ctx.texts.texts.find((t) => t.id === r.text.id).sentences.flatMap((s) => s.tokens).filter((t) => t.a === 'ai').map((t) => t.c);
      const hz = await root.BMAiViews.guessHanzi(ctx, 'nǐde shūbāo', 4);
      console.log('e2e ai ok=' + out.ok + ' changed=' + out.changed + ' rejected=' + out.rejected + ' total=' + out.total + ' models=' + models.join(',') + ' ai=' + toks.join('|') + ' hanzi=' + hz.text + ':' + hz.fits + (out.why ? ' why=' + out.why : ''));
    },
    /** 文本详情（截图检查用）：现场标注一段示例文本，展开第一句的标注详情。 */
    'text-detail': async () => {
      const lib = await new Promise((res) => { const sc = document.createElement('script'); sc.src = 'vendor/pinyin-pro.js'; sc.onload = () => res(root.BMPinyinProvider.createProvider(root.pinyinPro, {})); document.head.append(sc); });
      const r = root.BMTexts.createText(ctx.texts, { title: '示例', raw: '老师们高高兴兴地走进教室。小朋友在树上看到了一只小鸟。他跑得很快。', source: 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
      ctx.texts = root.BMTexts.addText(ctx.texts, r.text);
      ctx.rebuildTexts();
      ctx.aiConfig = root.BMAi.normalizeConfig({ preset: 'deepseek', key: 'sk-shot', model: 'deepseek-chat' });
      ctx.go('textdetail', { textId: r.text.id });
      await new Promise((res) => setTimeout(res, 80));
      const head = document.querySelector('.sent-detail .collapse-head');
      if (head) { head.click(); await new Promise((res) => setTimeout(res, 500)); }
      const tok = document.querySelector('.tok'); if (tok) { tok.click(); await new Promise((res) => setTimeout(res, 200)); }
    },
    /** 文字盲文互转（截图检查用）。 */
    'convert-t2b': async () => {
      ctx.convertMode = 't2b'; ctx.convertText = '我们一起学习盲文。老师们高高兴兴地走进教室。';
      ctx.go('convert');
      await new Promise((res) => setTimeout(res, 1200));
    },
    'convert-b2t': async () => {
      ctx.convertMode = 'b2t'; ctx.convertBraille = '⠝⠙⠀⠱⠥⠁⠃⠖⠁';
      ctx.go('convert');
      await new Promise((res) => setTimeout(res, 200));
    },
    /** 练习 → 文本（截图检查用）：现场加两篇示例文本。 */
    'practice-texts': async () => {
      const lib = await new Promise((res) => { const sc = document.createElement('script'); sc.src = 'vendor/pinyin-pro.js'; sc.onload = () => res(root.BMPinyinProvider.createProvider(root.pinyinPro, {})); document.head.append(sc); });
      for (const [title, raw] of [['春天', '春天来了，小草绿了。'], ['课文一', '我们一起学习盲文。']]) {
        const r = root.BMTexts.createText(ctx.texts, { title, raw, source: 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
        ctx.texts = root.BMTexts.addText(ctx.texts, r.text);
      }
      ctx.rebuildTexts();
      ctx.module = 'rules'; ctx.wordSource = 'text';
      ctx.go('practice');
      await new Promise((res) => setTimeout(res, 300));
    },
    'text-edit': async () => {
      const lib = await new Promise((res) => { const sc = document.createElement('script'); sc.src = 'vendor/pinyin-pro.js'; sc.onload = () => res(root.BMPinyinProvider.createProvider(root.pinyinPro, {})); document.head.append(sc); });
      const r = root.BMTexts.createText(ctx.texts, { title: '春天', raw: '春天来了，小草绿了。我们一起去公园玩。', source: 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
      ctx.texts = root.BMTexts.addText(ctx.texts, r.text);
      ctx.rebuildTexts();
      ctx.go('textedit', { textId: r.text.id });
    },
    tonesheet: async () => {
      ctx.go('tonesheet');
      const inp = document.querySelector('.tonesheet-page input'); if (inp) { inp.value = 'fēngfān hépíng kuàilè'; inp.dispatchEvent(new Event('input')); }
    },
    'learn-rules': () => { ctx.module = 'rules'; ctx.go('learn'); },
    /** 各标签页的可滚动量（scrollHeight - clientHeight），内容放得下时应为 0。 */
    'scroll-check': async () => {
      const out = [];
      for (const [name, mod] of [['learn', 'base'], ['practice', 'base'], ['practice', 'ext'], ['course', null], ['me', null]]) {
        if (mod) ctx.module = mod;
        ctx.go(name);
        await new Promise((r) => setTimeout(r, 120));
        const b = document.querySelector('.page-body');
        out.push(name + (mod ? '/' + mod : '') + '=' + (b.scrollHeight - b.clientHeight));
      }
      console.warn('scroll-check ' + out.join(' '));
    },
    /** 学习卡：先换一张（带 q-enter 动画），再翻面；输出背面是否真的朝前（getComputedStyle 的 transform 与可见性）。 */
    'learn-flip-check': async () => {
      ctx.go('learn');
      document.querySelector('.controls .lg-btn:last-child').click();
      await new Promise((r) => setTimeout(r, 500));
      document.querySelector('.card').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      const card = document.querySelector('.card'); const back = card.querySelector('.face.back');
      console.warn('flip-check flipped=' + card.classList.contains('flipped') + ' backVis=' + getComputedStyle(back).visibility + ' innerAnim=' + getComputedStyle(card.querySelector('.card-inner')).animationName);
    },
    /** 标签切换复用同一个底栏：输出切换前后是否同一个元素、当前选中项。 */
    'tab-reuse': async () => {
      ctx.go('learn');
      const a = document.querySelector('.nav-bar');
      document.querySelector('.nav-item[data-tab="practice"]').click();
      await new Promise((r) => setTimeout(r, 300));
      const b = document.querySelector('.nav-bar');
      await new Promise((r) => setTimeout(r, 1500));
      const pill = document.querySelector('.nav-pill'); const act = document.querySelector('.nav-item.active');
      console.warn('tab-reuse pill=' + pill.style.left + ' btn=' + (act.offsetLeft + 4));
      console.warn('tab-reuse same=' + (a === b) + ' active=' + document.querySelector('.nav-item.active').dataset.tab + ' page=' + !!document.querySelector('.practice-page') + ' screens=' + document.querySelectorAll('.screen').length);
    },
    /** 扩展 → 标点：连同基础表的 4 个单方标点，共 23 个。 */
    'ext-punct': () => { ctx.module = 'ext'; ctx.extScope = '标点'; ctx.go('practice'); },
    'ext-punct-q': () => {
      ctx.module = 'ext'; ctx.extScope = '标点';
      const r = ctx.table.find((x) => x.category === '标点');
      ctx.go('extround', { mode: 'practice', force: { type: 'chooseCells', rowId: r.id } });
    },
    /** 长句答错：标准答案按词折行，超长的词在音节处断开并在行首补换行连写号。 */
    'text-long': async () => {
      const lib = await new Promise((res) => { const sc = document.createElement('script'); sc.src = 'vendor/pinyin-pro.js'; sc.onload = () => res(root.BMPinyinProvider.createProvider(root.pinyinPro, {})); document.head.append(sc); });
      const r = root.BMTexts.createText(ctx.texts, { title: '长句', raw: '我们高高兴兴地参加社会主义现代化建设，小朋友们在操场上快快乐乐地做游戏。', source: 'paste', rng: ctx.rng, map: ctx.translator.map, provider: lib });
      ctx.texts = root.BMTexts.addText(ctx.texts, r.text);
      ctx.rebuildTexts();
      ctx.textScope = r.text.id;
      const v = ctx.go('ruleround', { mode: 'practice', scope: 'text', textId: r.text.id, force: { type: 'translate' } });
      v.api.select([[1, 2], [], [3, 4]]);
      v.api.submit();
      await new Promise((res) => setTimeout(res, 300));
      const n = document.querySelectorAll('.expected-row .ws-join').length;
      console.warn('text-long joins=' + n + ' words=' + document.querySelectorAll('.expected-row .ws-word').length);
    },
    /** 学习卡左滑一次、再右滑一次，输出每次后的计数（应为 2 / N，再回 1 / N）。 */
    'learn-swipe': async () => {
      ctx.go('learn');
      const hd = document.querySelector('.card-holder');
      const ev = (t, x) => hd.firstElementChild.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, isPrimary: true, pointerId: 7, clientX: x, clientY: 300 }));
      const swipe = async (dx) => { ev('pointerdown', 200); for (let k = 1; k <= 5; k++) { ev('pointermove', 200 + dx * k / 5); await new Promise((r) => setTimeout(r, 30)); } ev('pointerup', 200 + dx); await new Promise((r) => setTimeout(r, 400)); };
      const n = () => document.querySelector('.tb-meta').textContent;
      await swipe(-200); const a = n(); await swipe(200); const b = n(); await swipe(30); const c = n();
      console.warn('learn-swipe ' + a + ' | ' + b + ' | small:' + c);
    },
    'me-ai': async () => {
      ctx.go('me');
      await new Promise((r) => setTimeout(r, 80));
      const head = Array.from(document.querySelectorAll('.collapse-head')).find((x) => x.textContent.includes(STR.groupAi));
      if (head) { head.click(); await new Promise((r) => setTimeout(r, 600)); const pb = document.querySelector('.page-body'); if (pb) pb.scrollTop = pb.scrollHeight; await new Promise((r) => setTimeout(r, 100)); }
    },
    'me-about': async () => {
      ctx.go('me');
      await new Promise((r) => setTimeout(r, 80));
      const v = document.querySelector('.about-ver');
      const ev = (t) => v.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, pointerType: 'mouse' }));
      for (let i = 0; i < 5; i++) { ev('pointerdown'); await new Promise((r) => setTimeout(r, 60)); ev('pointerup'); await new Promise((r) => setTimeout(r, 150)); }
      ev('pointerdown');
      await new Promise((r) => setTimeout(r, 1700));
      ev('pointerup');
      await new Promise((r) => setTimeout(r, 300));
      const pb = document.querySelector('.page-body'); pb.style.scrollBehavior = 'auto'; pb.scrollTop = pb.scrollHeight;
      await new Promise((r) => setTimeout(r, 200));
    },
    'lesson-learn': () => ctx.go('lesson', { index: LESSON_DEMO }),
    /** 单课学习卡背面（含迷你点图）。 */
    'lesson-study': () => ctx.go('lesson', { index: LESSON_DEMO }).api.flip(),
    /** 测验答错揭晓（盲写 → 揭晓时显示编号与迷你点图）。 */
    'lesson-test-reveal': () => {
      const v = ctx.go('lesson', { index: LESSON_DEMO });
      v.api.skipTo('test');
      v.api.select(wrongPick(v.api.row));
      v.api.submit();
    },
    'lesson-practice': () => {
      const v = ctx.go('lesson', { index: LESSON_DEMO });
      v.api.skipTo('practice');
      v.api.hint();
    },
    'lesson-card': () => {
      const v = ctx.go('lesson', { index: LESSON_DEMO });
      v.api.skipTo('practice');
      v.api.select(wrongPick(v.api.row));
      v.api.submit();
      v.api.cont();
    },
    'lesson-test': () => {
      const v = ctx.go('lesson', { index: LESSON_DEMO });
      v.api.skipTo('test');
      v.api.select(v.api.row.dots.slice(0, 1));
    },
    'lesson-result': () => {
      const L = ctx.plan[LESSON_DEMO];
      ctx.go('lessonResult', {
        index: LESSON_DEMO,
        result: { total: L.ids.length * 2, correct: L.ids.length * 2 - 1, acc: (L.ids.length * 2 - 1) / (L.ids.length * 2), avgSec: 7.4, stars: 2, wrongIds: L.ids.slice(0, 1) },
        improved: true,
      });
    },
  };

  async function settle() {
    await document.fonts.ready;
    await nextFrame();
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    await nextFrame();
  }
  /** 截图自检：含盲文方的内容不得越出其卡片 / 面 / 答题区的边框（> 1px 即报告）。 */
  function overflowReport(name) {
    const bad = [];
    const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    for (const host of document.querySelectorAll('.face:not([aria-hidden="true"]), .q-body:not(.card-holder), .cell-card, .option')) {
      const hr = host.getBoundingClientRect();
      if (!hr.width) continue;
      for (const c of host.querySelectorAll('.cell, .digits, .sym, .mini-cell, .osym, .key')) {
        const r = c.getBoundingClientRect();
        if (r.width && !inside(r, hr)) bad.push(host.className.split(' ')[0] + ' > ' + c.className.split(' ')[0]);
      }
    }
    const nav = document.querySelector('.page-body');
    if (nav && nav.scrollHeight > nav.clientHeight + 1 && document.querySelector('.q-body, .card-holder')) bad.push('page-body scrolls');
    console.warn('overflow ' + name + ': ' + (bad.length ? [...new Set(bad)].join('; ') : 'none'));
  }
  async function runShot(name) {
    ctx.progress = demoProgress();
    ctx.fx.sync();
    root.BMTheme.setSeed(shotSeed);
    root.BMTheme.setStyle(ctx.settings.style);
    ctx.rng = root.BMPick.makeRng(42);
    const fn = SHOTS[name];
    if (!fn) { console.error('unknown shot ' + name); ctx.go('learn'); } else await fn();
    await new Promise((r) => setTimeout(r, 60)); // 让 ctx.later(…, 0) 的跳转先完成
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    await settle();
    overflowReport(name);
    root.bm.shotReady(name);
  }

  /** 冒烟：在已读入的真实进度（--user-data 目录）上跑一个预设流程，存档照常写入。 */
  async function runE2e(name, loaded) {
    ctx.shot = false;
    ctx.settings.autoNext = false;
    ctx.rng = root.BMPick.makeRng(7);
    if (SHOTS[name]) await SHOTS[name](); else console.error('unknown e2e ' + name);
    await new Promise((r) => setTimeout(r, 100));
    await saving;
    console.log('e2e loaded=' + (loaded ? 'yes' : 'no') + ' symbols=' + Object.keys(ctx.progress.symbols).length + ' lessons=' + Object.keys(ctx.progress.lessons).length);
    root.bm.shotReady(name);
  }

  // ---------- 启动 ----------
  function renderError(errors) {
    $app.replaceChildren(h('main', { class: 'screen error-page', tabindex: '-1' },
      h('div', { class: 'error', role: 'alert' }, ICON.cross(), h('span', { text: STR.tableError }),
        h('span', { class: 'n', text: (errors || []).slice(0, 3).join(' ') }))));
  }

  /** 启动画面要用的主题：设置一到手就先应用种子色与风格（深浅色由系统 / 平台层处理），动画配色因此与设置一致。 */
  function applyEarlyTheme(st) {
    if (!st) return;
    try { root.BMTheme.setSeed(st.seed); root.BMTheme.setStyle(st.style); } catch (_) { /* 用默认 */ }
  }
  // 兜底：启动慢 / 数据读取一直不回来，也不会卡在原生启动屏或启动画面上
  setTimeout(() => { if (root.BMSplash) root.BMSplash.giveUp(); }, root.BMSplashPlan.MAX_MS + 200);

  (async function boot() {
    try {
      // 不等数据加载：先用已保存的设置应用主题并开始启动画面（平台层给不了就等 boot 数据再开始）
      let early = null;
      try { early = typeof root.bm.earlyBoot === 'function' ? root.bm.earlyBoot() : null; } catch (_) { early = null; }
      if (early) { applyEarlyTheme(early.settings); root.BMSplash.start({ shot: early.shot }); }
      const b = await root.bm.boot();
      if (!early) { applyEarlyTheme(b.progress && b.progress.settings); root.BMSplash.start({ shot: b.shot }); }
      await bootWith(b);
    } finally {
      root.BMSplash.ready(); // 首页（或错误提示）已渲染 / 没有可渲染的了：启动画面可以淡出
    }
  })();

  async function bootWith(b) {
    ctx.cfg = b.config;
    // 手柄震动：截图 / e2e 模式不启用（不轮询）；其余初始化一次，随后手柄出现 / 断开会自动更新设置里的开关
    // 手柄操控：截图 / e2e 模式不启用
    if (!b.shot && root.BMPadInput && root.BMPadUI) {
      const padUI = root.BMPadUI.create(ctx, document);
      root.BMPadInput.init({ onEvent: padUI.handle, enabled: () => !!ctx.progress, switchKeycap: () => !ctx.progress || ctx.settings.padSwitchKeys !== 'position' });
    }
    if (!b.shot && root.BMPadHaptics) root.BMPadHaptics.init({ getConfig: () => (ctx.cfg && ctx.cfg.haptics ? ctx.cfg.haptics.gamepad : null), isEnabled: () => !!(ctx.progress && ctx.settings.padHaptics), getStyle: () => (ctx.settings && ctx.settings.padHapticsStyle) || 'normal', dotsEnabled: () => !!(ctx.settings && ctx.settings.padDots) });
    if (!b.table.ok) {
      renderError(b.table.errors);
      if (b.shot && b.shot !== '*batch*') { await settle(); root.bm.shotReady('error'); }
      return;
    }
    ctx.table = b.table.rows;
    // 扩展符号表：缺失或有错时 ctx.extraRows = null，相关功能隐藏，且已有扩展记录原样保留
    ctx.extraRows = b.extra && b.extra.ok ? b.extra.rows : null;
    ctx.ext = ctx.extraRows ? root.BMExt.build(ctx.extraRows) : null;
    // 翻盲文引擎：规则数据、拼音还原表、两张字表都就绪才有；否则为 null，规则相关入口隐藏
    ctx.translator = null;
    try {
      if (b.rules && b.rules.ok && b.pinyinMap && b.pinyinMap.ok && ctx.extraRows) {
        const t = root.BMTranslate.createTranslator({
          table: ctx.table, extra: ctx.extraRows, rules: root.BMRules.parseRules(b.rules.text), map: JSON.parse(b.pinyinMap.text),
        });
        ctx.translator = t.ok ? t : null;
      }
    } catch (_) { ctx.translator = null; }
    // 规则 / 词句题目库（有翻盲文引擎才有）；至少要有可出的题，否则规则相关入口隐藏
    ctx.ruleData = null;
    try {
      if (ctx.translator) {
        const d = root.BMRuleItems.build({ rules: ctx.translator.rules, translator: ctx.translator });
        ctx.ruleData = d.cards.length && root.BMRuleRound.availableTypes(d).length ? d : null;
      }
    } catch (_) { ctx.ruleData = null; }
    // 拼音库分词时合并被通用分词器拆开的词：已知词 = 规则例词按其自身分写拆出的词块（只给分词，不给点位）
    try { root.BMPinyinLib.setWords(ctx.ruleData ? root.BMPinyinProvider.exampleChunks(ctx.ruleData.words, ctx.translator.parse).flat() : []); } catch (_) { /* 无 */ }
    ctx.cats = root.BMCsv.categoriesOf(ctx.table);
    ctx.rowsById = new Map(ctx.table.map((r) => [r.id, r]));
    ctx.plan = root.BMCourse.planCurriculum({ table: ctx.table, extra: ctx.extraRows, ruleData: ctx.ruleData, translator: ctx.translator, size: ctx.cfg.lessonSize });
    // 自定义文本库：读入后清洗；没有翻盲文引擎时题目为 null，已有文本记录原样保留
    { const n = root.BMTexts.normalizeStore(b.texts); ctx.texts = n.ok ? n.store : root.BMTexts.emptyStore(); }
    ctx.rebuildTexts();
    ctx.progress = ctx.normProgress(b.progress);
    ctx.shot = !!b.shot;
    if (ctx.shot) document.documentElement.dataset.shot = '1'; // 截图模式：关掉无限循环的装饰动画（会让离屏渲染崩溃）
    ctx.version = b.version || '';
    ctx.hasUndo = false;
    if (!b.shot) { try { ctx.hasUndo = !!(await root.bm.loadBackup()); } catch (_) { ctx.hasUndo = false; } }
    ctx.contact = b.contact || null;
    if (!b.shot && root.BMAiViews) root.BMAiViews.loadConfig(ctx); // AI 校对配置（可选；异步读，设置页打开前就绪） // 本机私有联系方式（可缺失）；不记录日志
    if (b.shot && b.fontScale) document.documentElement.style.fontSize = (b.fontScale * 100) + '%'; // 模拟安卓文字缩放
    shotStyle = root.BMTheme.STYLES.includes(b.style) ? b.style : 'material';
    shotSeed = b.seed || root.BMPalette.DEFAULT_SEED;
    if (b.shot && b.style) ctx.settings.style = b.style;
    root.BMTheme.setSeed(b.shot ? shotSeed : ctx.settings.seed);
    root.BMTheme.setStyle(ctx.settings.style);
    ctx.fx.sync();
    // 帧率探针（调试）：设置里打开后才有浮层和统计，关闭时零开销；截图 / e2e 模式不启用
    if (!b.shot && root.BMFrameProbe) {
      root.BMFrameProbe.init({
        meta: () => ({ version: ctx.version, style: ctx.settings.style, theme: ctx.settings.theme, ua: navigator.userAgent, dpr: root.devicePixelRatio, size: root.innerWidth + '×' + root.innerHeight }),
        copy: ctx.copyText, toast: ctx.toast,
      });
      root.BMFrameProbe.set(ctx.settings.frameProbe);
    }
    if (b.shot === '*batch*') {
      root.bm.onShotShow((page) => runShot(page));
      root.bm.shotPages(Object.keys(SHOTS));
      return;
    }
    if (b.shot && b.shot.startsWith('e2e:')) { runE2e(b.shot.slice(4), b.progress); return; }
    if (b.shot) { runShot(b.shot); return; }
    ctx.rng = root.BMPick.makeRng((Date.now() ^ (performance.now() * 1000)) >>> 0);
    if (b.themeSource !== ctx.settings.theme) root.bm.setTheme(ctx.settings.theme);
    // 新用户（本机没出现过欢迎页、也没有任何练习记录）先看外观设置；用存储失败判定为不显示，避免反复打扰
    let welcome = false;
    try {
      const ui = root.BMUiState.createStore(root.localStorage);
      const p = ctx.progress;
      const fresh = !Object.keys(p.symbols || {}).length && !Object.keys(p.lessons || {}).length;
      if (!ui.isWelcomed()) { if (fresh) welcome = true; else ui.markWelcomed(); } // 走完（或点「跳过」）才记为已看过，中途误退出下次还会出现
    } catch (_) { welcome = false; }
    ctx.go(welcome ? 'welcome' : 'learn', {}, { dir: 'tab' });
  }

  root.BMApp = { ctx, SHOTS };
})(typeof self !== 'undefined' ? self : this);
