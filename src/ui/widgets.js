/**
 * 界面部件（Material 3 风格）：顶部应用栏、底部导航栏、按钮、芯片、分段按钮、开关、
 * 盲文方、点点位输入、选符号输入、学习卡、星、进度条、揭晓面板。
 * window.BMW。只负责显示与输入，不含规则。
 */
(function (root) {
  'use strict';
  const { h, s, ICON, symClass, replay } = root.BMDom;
  const { DOT_NUMBERS, dotPosition, cellLayout } = root.BMCell;
  const STR = root.STR;
  /** 外部挂钩（app.js 注入）：tick = 轻震（滑过分段 / 迷你图翻面）。 */
  const hooks = { tick: null };

  // ---------- 盲文方 ----------
  /**
   * @param {object} o
   * @param {Set<number>} o.dots 凸起点
   * @param {boolean} o.mirror 镜像（只换列，不换编号）
   * @param {boolean} [o.numbers] 显示编号
   * @param {{hit:number[],missed:number[],extra:number[]}|null} [o.reveal]
   * @param {(n:number, el:HTMLElement)=>void} [o.onToggle] 有则可点
   */
  function cellEl(o) {
    const interactive = !!o.onToggle;
    const cell = h('div', { class: 'cell' + (o.mirror ? ' mirrored' : ''), role: interactive ? 'group' : 'img' });
    let missedIdx = 0;
    for (const n of DOT_NUMBERS) {
      const pos = dotPosition(n, o.mirror);
      let state = o.dots.has(n) ? 'on' : 'off';
      let badge = null;
      if (o.reveal) {
        if (o.reveal.hit.includes(n)) { state = 'on hit'; badge = ICON.check(); }
        else if (o.reveal.missed.includes(n)) { state = 'missed'; badge = ICON.plus(); }
        else if (o.reveal.extra.includes(n)) { state = 'on extra'; badge = ICON.cross(); }
        else state = 'off';
      }
      const ring = s('svg', { class: 'ring', viewBox: '0 0 100 100', 'aria-hidden': 'true' },
        s('rect', { x: 3, y: 3, width: 94, height: 94, rx: 47, pathLength: 96 }));
      const dot = h(interactive ? 'button' : 'span', {
        class: 'dot ' + state + (interactive ? ' interactive' : ''),
        'data-n': n,
        type: interactive ? 'button' : null,
        'aria-label': interactive ? STR.a11yDot(n) : null,
        'aria-pressed': interactive ? String(o.dots.has(n)) : null,
        'aria-hidden': interactive ? null : 'true',
      }, ring,
      o.numbers ? h('span', { class: 'num', 'aria-hidden': 'true', text: String(n) }) : null,
      h('span', { class: 'badge', 'aria-hidden': 'true' }, badge));
      dot.style.gridRow = String(pos.row);
      dot.style.gridColumn = String(pos.col);
      if (state === 'missed') dot.style.setProperty('--i', String(missedIdx++));
      if (interactive) dot.addEventListener('click', () => o.onToggle(n, dot));
      cell.append(dot);
    }
    if (!interactive) cell.setAttribute('aria-label', STR.a11yCell([...o.dots].sort().join('')));
    return cell;
  }

  /**
   * 迷你预览点图：像真实盲文的小方格（无编号、无角标）。凸起 = 实心小圆，空位 = 很淡的细圈。
   * 跟随阅读/镜像视角；读屏名称列出凸起点编号。
   * @param {number[]} dots
   * @param {boolean} mirror
   * @param {{xs?:boolean, fade?:boolean}} [o] xs = 芯片内超小号；fade = 随揭晓淡入
   */
  /**
   * 把揭晓的迷你点图「浮」在题面上，不占排版位置：符号始终居中，作答前后不跳动。
   * 优先放在符号右侧；右边放不下（如「k、q」）就放到符号下方，再不行贴在题面右上角。题面尺寸变化时重新摆放。
   * @param {HTMLElement} promptEl 题面（.prompt）
   * @param {HTMLElement} mini miniCellEl 的结果（已替换掉旧的那个或刚放进去）
   */
  function floatMini(promptEl, mini) {
    mini.classList.add('mini-float');
    const place = () => {
      const sym = promptEl.querySelector('.sym');
      if (!sym || !mini.isConnected) return;
      const p = promptEl.getBoundingClientRect();
      const r = sym.getBoundingClientRect();
      const mw = mini.offsetWidth;
      const mh = mini.offsetHeight;
      const gap = 16;
      let left = r.right - p.left + gap;
      let top = r.top - p.top + (r.height - mh) / 2;
      if (left + mw > p.width - 4) {
        left = (p.width - mw) / 2;
        top = r.bottom - p.top + 4;
        if (top + mh > p.height) { left = p.width - mw - 4; top = 0; }
      }
      mini.style.left = Math.max(0, left) + 'px';
      mini.style.top = Math.max(0, top) + 'px';
    };
    place();
    if (!promptEl._miniRO && typeof ResizeObserver === 'function') {
      promptEl._miniRO = new ResizeObserver(() => { const m = promptEl.querySelector('.mini-float'); if (m) { mini = m; place(); } });
      promptEl._miniRO.observe(promptEl);
    }
  }
  /**
   * 迷你点图（像真实盲文）。
   * @param {{xs?:boolean, fade?:boolean, flippable?:boolean, reading?:boolean|'animate'}} [o]
   *   fade = 揭晓时弹出；flippable = 可点按切换视角；
   *   reading = 最终按阅读视角显示（真实盲文摸读的样子）：true 直接显示为阅读视角；
   *   'animate' 在扎写视角下先按扎写出现，稍后自动翻成阅读视角（阅读视角下无需翻）
   */
  function miniCellEl(dots, mirror, o) {
    o = o || {};
    const flippable = !!o.flippable;
    const orient = root.BMInteract.createMiniOrient(mirror);
    const reducedNowMini = () => typeof root.matchMedia === 'function' && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (flippable && mirror && (o.reading === true || (o.reading === 'animate' && reducedNowMini()))) orient.toggle();
    const el = h(flippable ? 'button' : 'span', {
      class: 'mini-cell' + (o.xs ? ' xs' : '') + (o.fade ? ' mini-pop' : '') + (flippable ? ' flippable' : ''),
      type: flippable ? 'button' : null,
      role: flippable ? null : 'img',
      'aria-label': flippable ? STR.a11yMini(orient.mirror) : STR.a11yCell(dots.slice().sort((a, b) => a - b).join('')),
      'aria-pressed': flippable ? String(orient.flipped) : null,
    });
    const cells = [];
    for (let k = 0; k < 6; k++) { const i = h('i', { 'aria-hidden': 'true' }); cells.push(i); el.append(i); }
    /** 按迷你图自己的朝向摆放（点位只来自传入的 CSV 行数据）。 */
    const layout = () => {
      cellLayout(dots, orient.mirror).forEach((d, k) => {
        cells[k].classList.toggle('r', d.raised);
        cells[k].style.gridRow = String(d.row);
        cells[k].style.gridColumn = String(d.col);
      });
    };
    layout();
    if (flippable) {
      let anims = [];
      const stop = () => { for (const a of anims) a.cancel(); anims = []; };
      const reduced = reducedNowMini;
      let touched = false;
      const flip = (byUser) => {
        orient.toggle();
        el.setAttribute('aria-pressed', String(orient.flipped));
        el.setAttribute('aria-label', STR.a11yMini(orient.mirror));
        if (byUser && hooks.tick) hooks.tick();
        stop();
        if (reduced() || typeof el.animate !== 'function') { layout(); return; }
        // 水平翻面：先压扁到 0，在中点换朝向，再展开（共约 260 ms）
        const out = el.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
          { duration: 130, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)', fill: 'forwards' });
        anims = [out];
        out.onfinish = () => {
          layout();
          const back = el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
            { duration: 130, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' });
          anims = [back];
          back.onfinish = () => { anims = []; };
          out.cancel();
        };
      };
      el.addEventListener('click', () => { touched = true; flip(true); });
      // 扎写视角揭晓：弹出落定后自动翻成阅读视角（用户先点过就不再自动翻）
      if (o.reading === 'animate' && mirror && !orient.flipped) setTimeout(() => { if (!touched && el.isConnected && !orient.flipped) flip(false); }, o.flipDelay || 620);
    }
    return el;
  }

  /** 点点位输入：管理选中集合、回弹动画、揭晓。外层是 surface-container 卡片。 */
  class DotsInput {
    /** @param {{mirror:boolean, numbers:boolean}} o */
    constructor(o) {
      this.mirror = o.mirror;
      this.numbers = o.numbers;
      this.selected = new Set();
      this.reveal = null;
      this.locked = false;
      this.onChange = null;
      this.el = h('div', { class: 'cell-card input-cell' });
      this.render();
    }
    render() {
      this.el.classList.toggle('revealed', !!this.reveal);
      this.el.replaceChildren(cellEl({
        dots: this.selected, mirror: this.mirror,
        numbers: this.numbers || !!this.reveal,
        reveal: this.reveal,
        onToggle: this.locked ? null : (n, el) => this.toggle(n, el),
      }));
    }
    /** 按点位编号切换（键盘 1–6 也走这里）。 */
    toggle(n, el) {
      if (this.locked) return;
      if (this.selected.has(n)) this.selected.delete(n); else this.selected.add(n);
      const dot = el || this.el.querySelector('.dot[data-n="' + n + '"]');
      if (dot) {
        const on = this.selected.has(n);
        dot.classList.toggle('on', on);
        dot.classList.toggle('off', !on);
        dot.setAttribute('aria-pressed', String(on));
        replay(dot, 'pop');
      }
      if (this.onTap) this.onTap(n, this.selected.has(n));
      if (this.onChange) this.onChange();
    }
    /** 预设选中（截图用）。 */
    set(dots) { this.selected = new Set(dots); this.render(); }
    setMirror(m) { this.mirror = m; this.render(); }
    /** 锁定并显示揭晓态。 */
    showReveal(judge) { this.locked = true; this.reveal = judge; this.render(); }
    /** 锁定（答对）。 */
    lock() { this.locked = true; this.el.classList.add('correct'); this.render(); }
    get dots() { return [...this.selected].sort((a, b) => a - b); }
  }

  /**
   * 学习卡翻面（基础 / 扩展 / 规则三种卡共用）：卡片本身可点按翻面（也有「翻面」按钮），role=button + aria-pressed，Enter / 空格可翻。
   *  - 点按 = 手指移动 ≤ 10px 且按下 ≤ 500ms；滑动页面 / 长按不算（滚动时浏览器会发 pointercancel）。
   *  - 卡内其他可点元素（迷你点图、「展开」等按钮）自己处理点击，不触发翻面。
   *  - 翻面动画进行中再次翻面一律忽略（减弱动效下无动画、不忽略），不会出现两面同时可见或卡在 90°。
   *  - 键盘事件在卡片上处理并停止冒泡，避免页面级 Enter / 空格再翻一次。
   * 返回 {el, flip, set, flipped}：flip() 用于按钮，同样受动画期间忽略的约束。
   */
  const FLIP_TAP_MAX_MS = 500;
  const FLIP_MOVE_MAX_PX = 10;
  const FLIP_LOCK_MS = 150; // 只防一次点按被算成两次；翻面中途再点会从当前角度平滑翻回（CSS 过渡可逆），连点不会「卡一下」
  function makeFlip(el, front, back, o) {
    let flipped = false;
    let lockUntil = 0;
    const set = (f) => {
      flipped = f;
      el.classList.toggle('flipped', f);
      el.setAttribute('aria-pressed', String(f));
      front.setAttribute('aria-hidden', String(f));
      back.setAttribute('aria-hidden', String(!f));
    };
    const flip = () => {
      if (Date.now() < lockUntil) return flipped;
      set(!flipped);
      if (!reducedNow()) lockUntil = Date.now() + FLIP_LOCK_MS;
      if (o.onFlip) o.onFlip(el);
      return flipped;
    };
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    if (o.label && !el.getAttribute('aria-label')) el.setAttribute('aria-label', o.label);
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.isPrimary === false) return;
      const inner = e.target.closest && e.target.closest('button, a, input, select, textarea, [role="button"]');
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), ok: !inner || inner === el, moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > FLIP_MOVE_MAX_PX) down.moved = true;
    });
    el.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || e.pointerId !== d.id || !d.ok || d.moved) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > FLIP_MOVE_MAX_PX || performance.now() - d.t > FLIP_TAP_MAX_MS) return;
      flip();
    });
    el.addEventListener('pointercancel', () => { down = null; });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el || e.ctrlKey || e.altKey || e.metaKey || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) flip();
    });
    set(!!o.flipped);
    return { el, flip, set, get flipped() { return flipped; } };
  }

  /** 选符号输入：4 个选项卡片，键 1–4。 */
  class ChooseInput {
    constructor(options, onPick) {
      this.options = options;
      this.locked = false;
      this.el = h('div', { class: 'options', role: 'group' });
      this.buttons = options.map((row, i) => h('button', {
        class: 'option sl', type: 'button', 'data-id': row.id, 'data-nav': 'options',
        'aria-label': STR.a11yOption(i + 1, row.symbol),
        onclick: () => { if (!this.locked) onPick(row.id); },
      }, h('span', { class: 'key', 'aria-hidden': 'true', text: String(i + 1) }),
      h('span', { class: 'osym ' + symClass(row.symbol), text: row.symbol }),
      h('span', { class: 'mark', 'aria-hidden': 'true' })));
      this.el.append(...this.buttons);
    }
    idAt(k) { return this.options[k - 1] ? this.options[k - 1].id : null; }
    /** 正确项 ✓（primary），选错项 ✕（error，虚线框）。 */
    showResult(pickedId, correctId) {
      this.locked = true;
      for (const b of this.buttons) {
        const id = Number(b.dataset.id);
        b.disabled = true;
        const mark = b.querySelector('.mark');
        if (id === correctId) { b.classList.add('right'); mark.replaceChildren(ICON.check()); }
        else if (id === pickedId) { b.classList.add('wrong'); mark.replaceChildren(ICON.cross()); }
        else b.classList.add('dim');
      }
    }
  }

  // ---------- 学习卡 ----------
  function cardEl(row, o) {
    const front = h('div', { class: 'face front' }, h('div', { class: 'sym ' + symClass(row.symbol), text: row.symbol }));
    const note = row.usageNote || row.note;
    const back = h('div', { class: 'face back' },
      h('div', { class: 'back-head' }, miniCellEl(row.dots, o.mirror, { flippable: true }), h('div', { class: 'sym small', text: row.symbol })),
      h('div', { class: 'card-cell' }, cellEl({ dots: new Set(row.dots), mirror: o.mirror, numbers: true })),
      h('div', { class: 'digits', text: row.dotsText }),
      note ? h('div', { class: 'card-note', text: note }) : null);
    const el = h('div', { class: 'card' }, h('div', { class: 'card-inner' }, front, back));
    return makeFlip(el, front, back, Object.assign({ label: row.symbol + '，' + STR.a11yFlip }, o));
  }

  // ---------- 星（三个盲文点） ----------
  function starsEl(n, big) {
    const el = h('span', { class: 'stars' + (big ? ' big' : ''), role: 'img', 'aria-label': STR.a11yStars(n) });
    for (let i = 0; i < 3; i++) el.append(h('i', { class: i < n ? 'on' : '' }));
    return el;
  }

  // ---------- 按钮 ----------
  /**
   * M3 普通按钮。variant: filled | tonal | outlined | text | error-text
   */
  function btn(text, onclick, o) {
    o = o || {};
    return h('button', {
      class: 'btn sl ' + (o.variant || 'filled') + (o.cls ? ' ' + o.cls : ''), type: 'button',
      onclick, disabled: !!o.disabled, 'aria-label': o.label || null, 'data-autofocus': o.autofocus ? '' : null,
    }, o.icon ? o.icon : null, h('span', { text }));
  }
  /** M3 图标按钮。variant: standard | tonal | filled | outlined；toggle = 是否按下（可切换按钮）。 */
  function iconBtn(icon, label, onclick, o) {
    o = o || {};
    return h('button', {
      class: 'icon-btn sl ' + (o.variant || 'standard') + (o.cls ? ' ' + o.cls : ''), type: 'button',
      'aria-label': label, title: label, onclick, disabled: !!o.disabled,
      'aria-pressed': o.toggle == null ? null : String(!!o.toggle),
    }, icon);
  }
  // ---------- 按住滑动选择（分段按钮、底部导航、类别芯片共用） ----------
  const reducedNow = () => { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; } };
  /** 芯片行：按住约这么久再拖动才是「选择」，之前的快速划动仍是横向滚动。 */
  const CHIP_HOLD_MS = 150;

  /**
   * 把「按住滑动选择」接到容器 el 上；指示块（indEl）负责显示，位置 / 尺寸全由这里写（width / height / translate）。
   * 判定逻辑在 core/interact.js 的 createSlideSession（有单元测试），这里只管 DOM：
   *  - 拖动中指示块吸附到手指所在的那一项（260 ms 过渡）、经过每一项轻震；松手才切换并归位（420 ms，同一条曲线）；
   *  - 上下离开太远松手 = 放弃；pointercancel / 失焦 = 恢复到按下前的选中项；
   *  - 滑动中容器滚动、尺寸变化、旋转时重新测量；滑动中禁止页面滚动与文字选中；
   *  - 触屏有隐式捕获：改由容器捕获后，按钮的 lostpointercapture 会冒泡上来，只处理 target 是容器本身的事件。
   * @param {HTMLElement} el 容器（position: relative；可横向滚动也行）
   * @param {HTMLElement} indEl 指示块（绝对定位）
   * @param {{items:()=>HTMLElement[], current:()=>HTMLElement|null, commit:(index:number)=>void, holdMs?:number, inset?:{x?:number,y?:number}, busy?:(ms:number)=>void}} o
   * @returns {{place:(animate:boolean, target?:HTMLElement|null)=>boolean, resized:()=>void, justDragged:()=>boolean, readonly dragging:boolean}}
   */
  function attachSlide(el, indEl, o) {
    const I = root.BMInteract;
    const now = () => (root.performance ? root.performance.now() : Date.now());
    const ix = (o.inset && o.inset.x) || 0;
    const iy = (o.inset && o.inset.y) || 0;
    const rectOf = (b) => ({ left: b.offsetLeft + ix, top: b.offsetTop + iy, width: b.offsetWidth - 2 * ix, height: b.offsetHeight - 2 * iy });
    /**
     * 把指示块放到 r。「拉伸跟随」：左右两条边各自过渡（CSS left / right，不用 scale）——前沿先到（240 ms），后沿晚 40 ms 出发、360 ms 到位，
     * 向左 / 向右时前后沿互换（core/interact.js 的 stretchPlan）。起点取指示块「当前看到的」左右边缘，所以快速连续移动时从当前位置继续，
     * 不会先跳回再走；两条边都向各自目标单调运动，宽度始终 > 0。首次放置 / 不要动画 / 减弱动效：瞬间到位。
     */
    let anim = null; // 弹簧动画：{l, r, vl, vr, tl, tr, k, raf, last}
    const stopAnim = () => { if (anim && anim.raf) root.cancelAnimationFrame(anim.raf); anim = null; };
    // 玻璃底栏四项等宽，只平移整块玻璃；不逐帧改变模糊面的尺寸。
    const rigidNav = () => el.classList.contains('nav-bar') && document.documentElement.dataset.style === 'glass';
    let rigidLeft = 0;
    const paint = (l, r) => {
      if (rigidNav()) {
        rigidLeft = l;
        indEl.style.transform = 'translate3d(' + l + 'px,0,0)';
      } else {
        indEl.style.transform = '';
        indEl.style.left = l + 'px'; indEl.style.right = (el.clientWidth - r) + 'px';
      }
    };
    const frame = (t) => {
      if (!anim) return;
      if (!el.isConnected) { stopAnim(); return; }
      const s = I.stepIndicator({ left: anim.l, right: anim.r, vl: anim.vl, vr: anim.vr }, { left: anim.tl, right: anim.tr }, (t - anim.last) / 1000, anim.k);
      anim.last = t;
      anim.l = s.left; anim.r = s.right; anim.vl = s.vl; anim.vr = s.vr;
      paint(s.left, s.right);
      anim.raf = s.done ? 0 : root.requestAnimationFrame(frame);
      if (s.done) anim = null;
    };
    /**
     * 把指示块放到 r。「弹簧跟随」：左右两条边各自是临界阻尼弹簧（core/interact.js 的 stepIndicator），前沿更硬、后沿更软，
     * 移动中自然拉长、到位后收回；目标随时可改（快速划过多项 / 连续点按），位置和速度都保持连续，不会重启过渡、不会跳变，
     * 宽度始终 > 0。拖动时用略跟手的一组参数。首次放置 / 不要动画 / 减弱动效：瞬间到位。
     */
    const apply = (r, animate, drag) => {
      const L = r.left;
      const R = r.left + r.width;
      const st = indEl.style;
      st.top = r.top + 'px';
      st.height = r.height + 'px';
      st.transition = 'none';
      const first = !st.left;
      if (rigidNav()) { st.left = '0px'; st.right = 'auto'; st.width = r.width + 'px'; }
      else st.width = '';
      if (!animate || first || reducedNow() || typeof root.requestAnimationFrame !== 'function') {
        stopAnim();
        paint(L, R);
        return;
      }
      if (!anim) {
        let cl;
        let cr;
        if (rigidNav()) {
          cl = rigidLeft;
          cr = rigidLeft + r.width;
        } else {
          const cs = root.getComputedStyle(indEl);
          cl = parseFloat(cs.left);
          cr = el.clientWidth - parseFloat(cs.right);
        }
        anim = { l: Number.isFinite(cl) ? cl : L, r: Number.isFinite(cr) ? cr : R, vl: 0, vr: 0, tl: L, tr: R, k: null, raf: 0, last: 0 };
      }
      anim.tl = L; anim.tr = R;
      anim.k = drag ? I.SPRING.drag : I.SPRING.settle;
      if (rigidNav()) anim.k = { ...anim.k, rear: anim.k.front };
      if (!anim.raf) { anim.last = now(); anim.raf = root.requestAnimationFrame(frame); }
    };
    let session = null;
    let timer = null;
    let dragEnd = 0;
    let pid = null;
    let sliding = false;
    const busy = (ms) => { if (o.busy) o.busy(ms); };
    const place = (animate, target) => {
      const t = target || o.current();
      if (!t || !t.offsetWidth) return false;
      apply(rectOf(t), animate);
      return true;
    };
    const measure = () => {
      const g = el.getBoundingClientRect();
      return { rects: o.items().map((b) => { const r = b.getBoundingClientRect(); return { left: r.left, right: r.right }; }), box: { top: g.top, bottom: g.bottom } };
    };
    /** 滑动中指示块吸附到指针下的那一项（放弃时回到当前选中项）；带短过渡（.dragging 下 260 ms），快速划过多项时从当前位置继续，不会先跳回再走。 */
    const follow = (hover) => {
      const items = o.items();
      const t = (hover >= 0 ? items[hover] : null) || o.current();
      for (const b of items) b.classList.toggle('slide-over', b === t); // 指示块下面那一项（文字跟着变色）
      if (t && t.offsetWidth) apply(rectOf(t), true, true);
    };
    const stopTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const endSliding = () => {
      sliding = false;
      el.classList.remove('dragging');
      for (const b of o.items()) b.classList.remove('slide-over');
      if (pid != null) { try { el.releasePointerCapture(pid); } catch (_) { /* 已释放 */ } }
      pid = null;
    };
    const beginSliding = (r) => {
      sliding = true;
      el.classList.add('dragging');
      if (pid != null) { try { el.setPointerCapture(pid); } catch (_) { /* 忽略 */ } }
      busy(600);
      follow(r.hover);
      if (r.entered && session && session.holdMs && hooks.tick) hooks.tick(); // 按满时间抓住指示块：轻震一下确认
    };
    const restore = () => { busy(600); place(true); };

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.isPrimary === false) return;
      const hold = e.pointerType === 'mouse' ? 0 : (o.holdMs || 0);
      session = I.createSlideSession({ holdMs: hold });
      session.holdMs = hold;
      pid = e.pointerId;
      const m = measure();
      session.down({ id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), rects: m.rects, box: m.box });
      stopTimer();
      if (hold > 0) {
        timer = setTimeout(() => { timer = null; const r = session && session.tick(now()); if (r) beginSliding(r); }, hold);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!session || e.pointerId !== pid) return;
      const r = session.move({ x: e.clientX, y: e.clientY, t: now() });
      if (!r) return;
      if (r.phase === 'scrolling') { stopTimer(); return; }
      if (r.phase !== 'sliding') return;
      stopTimer();
      if (r.entered) beginSliding(r);
      busy(600);
      if (r.changed && !r.entered) {
        follow(r.hover);
        if (r.hover >= 0 && hooks.tick) hooks.tick();
      }
    });
    const finish = (e, canceled) => {
      if (!session || e.pointerId !== pid) return;
      stopTimer();
      const s = session;
      session = null;
      if (canceled) {
        const c = s.cancel();
        if (c.restore) { endSliding(); dragEnd = Date.now(); restore(); } else endSliding();
        return;
      }
      const u = s.up();
      if (!sliding) { endSliding(); return; } // 点按交给 click
      endSliding();
      dragEnd = Date.now();
      if (u.commit && o.items()[u.index] !== o.current()) { busy(600); o.commit(u.index); } else restore();
    };
    el.addEventListener('pointerup', (e) => finish(e, false));
    el.addEventListener('pointercancel', (e) => finish(e, true));
    el.addEventListener('lostpointercapture', (e) => { if (e.target === el) finish(e, true); });
    // 滑动期间：不让页面 / 行自己滚动，不选中文字
    el.addEventListener('touchmove', (e) => { if (sliding && e.cancelable) e.preventDefault(); }, { passive: false });
    el.addEventListener('selectstart', (e) => { if (sliding || session) e.preventDefault(); });
    el.addEventListener('contextmenu', (e) => { if (sliding || session) e.preventDefault(); });
    // 滑动中行自己被滚动 / 窗口尺寸变化 / 旋转：重新测量，指示块与指针下的项重新对齐；节点卸载后自清理监听
    const remeasure = () => {
      if (!el.isConnected) {
        stopAnim();
        if (root.removeEventListener) {
          root.removeEventListener('resize', remeasure);
          root.removeEventListener('orientationchange', remeasure);
        }
        return;
      }
      if (!session || !sliding) return;
      const m = measure();
      const r = session.remeasure(m.rects, m.box);
      if (r) { follow(r.hover); if (r.changed && r.hover >= 0 && hooks.tick) hooks.tick(); }
    };
    el.addEventListener('scroll', remeasure, { passive: true });
    if (root.addEventListener) { root.addEventListener('resize', remeasure); root.addEventListener('orientationchange', remeasure); }
    return {
      place,
      resized() { if (sliding) remeasure(); else place(false); },
      justDragged: () => Date.now() - dragEnd < 150,
      get dragging() { return sliding; },
    };
  }

  /** 筛选芯片：选中时前置 ✓；选中时填充主色。 */
  function filterChip(text, selected, onclick, o) {
    o = o || {};
    const b = h('button', {
      class: 'chip filter sl' + (selected ? ' selected' : ''), type: 'button', role: 'radio',
      'aria-checked': String(!!selected), 'data-nav': o.nav || null, onclick,
    }, h('span', { class: 'chip-ico', 'aria-hidden': 'true' }, ICON.check()), h('span', { text }),
    o.count != null ? h('span', { class: 'n', text: String(o.count) }) : null);
    /** 就地改选中态（同一个节点）；所在芯片行的指示块随之滑到新位置。 */
    b.setSelected = (v) => { b.classList.toggle('selected', !!v); b.setAttribute('aria-checked', String(!!v)); if (b._row) b._row.sync(); };
    return b;
  }
  /**
   * 类别芯片行（radiogroup）：点按，或按住约 150 ms 后左右滑动选择（快速划动仍是横向滚动）。
   * 选中底板是会滑动的主色指示块（高对比度）；滑动中指示块下面那一项的文字跟着变色。
   * @param {HTMLElement[]} chips filterChip 的结果
   * @param {string} label 读屏名称
   */
  function chipRow(chips, label) {
    const ind = h('span', { class: 'chip-ind slide-ind', 'aria-hidden': 'true' });
    const row = h('div', { class: 'chip-row slide-row', role: 'radiogroup', 'aria-label': label }, ind);
    let busyUntil = 0;
    const slide = attachSlide(row, ind, {
      items: () => chips,
      current: () => chips.find((c) => c.classList.contains('selected')) || null,
      commit: (i) => chips[i].click(),
      holdMs: CHIP_HOLD_MS,
      busy: (ms) => { busyUntil = Date.now() + ms; },
    });
    const placed = () => !!ind.style.left;
    row.sync = () => { busyUntil = Date.now() + 500; slide.place(placed() && row.isConnected); };
    for (const c of chips) { c._row = row; row.append(c); }
    if (typeof root.ResizeObserver === 'function') {
      let seen = false;
      const ro = new root.ResizeObserver(() => {
        if (row.isConnected) seen = true;
        else if (seen) { ro.disconnect(); return; }
        if (Date.now() > busyUntil || !row.isConnected) slide.resized();
      });
      ro.observe(row);
    }
    else if (root.requestAnimationFrame) root.requestAnimationFrame(() => slide.place(false));
    if (root.document && root.document.fonts && root.document.fonts.ready) root.document.fonts.ready.then(() => slide.place(false)).catch(() => {});
    row.chips = chips;
    return row;
  }
  /** 辅助芯片（静态）。 */
  const assistChip = (text) => h('span', { class: 'chip assist', role: 'listitem', text });
  /** 带迷你点图的辅助芯片（结果页答错符号）。 */
  const symbolChip = (row, mirror) => h('span', { class: 'chip assist with-mini', role: 'listitem', 'aria-label': row.symbol + ' ' + STR.a11yCell(row.dotsText) },
    miniCellEl(row.dots, mirror, { xs: true }), h('span', { text: row.symbol }));

  /**
   * 分段按钮（单选）：选中段前置 ✓（始终在 DOM 里，靠 CSS 淡入），选中底板是一个会滑动的指示块（.seg-ind）。
   * 返回的元素带 select(value)：就地改选中态（同一个节点，CSS 过渡可播放）。←/→ 移动焦点。
   */
  function segmented(label, options, current, onChange) {
    const group = h('div', { class: 'segmented slide-row', role: 'radiogroup', 'aria-label': label });
    const nav = 'seg-' + Math.random().toString(36).slice(2, 8);
    const ind = h('span', { class: 'seg-ind slide-ind', 'aria-hidden': 'true' });
    const btns = [];
    let cur = current;
    group.append(ind);
    let slide = null;
    for (const opt of options) {
      const b = h('button', {
        class: 'seg sl', type: 'button', role: 'radio',
        'data-nav': nav, 'data-value': String(opt.value),
        onclick: () => { if (!slide.justDragged() && opt.value !== cur) onChange(opt.value); },
      }, h('span', { class: 'chip-ico' }, ICON.check()), h('span', { text: opt.text }));
      b._value = opt.value;
      btns.push(b);
      group.append(b);
    }
    let busy = 0;
    slide = attachSlide(group, ind, {
      items: () => btns,
      current: () => btns.find((b) => b.classList.contains('selected')) || null,
      commit: (i) => onChange(btns[i]._value),
      busy: (ms) => { busy = Date.now() + ms; },
    });
    function mark() {
      for (const b of btns) {
        const on = b._value === cur;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-checked', String(on));
      }
    }
    mark();
    // 选中段的 ✓ 占位会让整体宽度立即变化；动画期间忽略这次尺寸回调，否则指示块会被瞬间拉到终点
    group.select = (v) => { cur = v; mark(); busy = Date.now() + 500; slide.place(true); };
    // 首次排版 / 尺寸变化（字号缩放、旋转）后无动画就位
    if (typeof root.ResizeObserver === 'function') {
      let seen = false;
      const ro = new root.ResizeObserver(() => {
        if (group.isConnected) seen = true;
        else if (seen) { ro.disconnect(); return; }
        if (Date.now() > busy) slide.resized();
      });
      ro.observe(group);
    }
    else if (root.requestAnimationFrame) root.requestAnimationFrame(() => slide.place(false));
    return group;
  }
  /** 开关（role=switch）。返回的元素带 setChecked(v)：就地改状态，滑块 / 轨道颜色 / ✓ 随 CSS 过渡。 */
  function switchEl(label, checked, onChange) {
    const el = h('button', {
      class: 'switch' + (checked ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(!!checked),
      'aria-label': label, onclick: () => onChange(!checked),
    }, h('span', { class: 'track' }, h('span', { class: 'thumb' }, ICON.check())));
    el.setChecked = (v) => { checked = !!v; el.classList.toggle('on', checked); el.setAttribute('aria-checked', String(checked)); };
    return el;
  }

  /** 顶部应用栏：前导 / 标题 / 尾部操作。 */
  function topBar(leading, title, trailing) {
    return h('header', { class: 'top-bar' },
      h('div', { class: 'tb-lead' }, leading),
      h('div', { class: 'tb-title' }, title),
      h('div', { class: 'tb-trail' }, trailing));
  }

  /** 上一次显示的导航指示块所在标签：页面（含导航栏）每次切换都会重建，靠它让新导航栏的指示块从旧位置滑到新位置。 */
  let navPrevKey = null;
  /**
   * 底部导航栏。items: [{key, label, icon}]
   * 选中底板是一块会滑动的指示块（.nav-pill，JS 只写 width / translateX）：点按切换时从上一个标签滑过来；
   * 按住横向拖动时指示块跟着指针吸附到所在标签，松手才跳转（和分段按钮一致）。
   */
  function navBar(items, current, onSelect) {
    const nav = h('nav', { class: 'nav-bar slide-row', 'aria-label': STR.appName });
    const pill = h('span', { class: 'nav-pill slide-ind', 'aria-hidden': 'true' });
    nav.append(pill);
    let slide = null;
    const btns = items.map((it) => {
      const b = h('button', {
        class: 'nav-item' + (it.key === current ? ' active' : ''), type: 'button', 'data-nav': 'navbar',
        'aria-current': it.key === current ? 'page' : null, 'data-tab': it.key,
        onclick: (e) => { if (!slide.justDragged() && it.key !== current) onSelect(it.key, e.detail === 0); }, // detail 0 = 键盘触发（current 随 setCurrent 更新）
      }, h('span', { class: 'nav-ind' }, it.icon()), h('span', { class: 'nav-label', text: it.label }));
      b._key = it.key;
      nav.append(b);
      return b;
    });
    const byKey = (k) => btns.find((b) => b._key === k);
    let cur = byKey(current);
    let busy = 0;
    let started = false;
    slide = attachSlide(nav, pill, {
      items: () => btns,
      current: () => cur,
      inset: { x: 4 },
      commit: (i) => {
        navPrevKey = btns[i]._key; // 新导航栏的指示块直接就位在松手处，不再从旧位置回滑
        onSelect(btns[i]._key);
      },
      busy: (ms) => { busy = Date.now() + ms; },
    });
    const start = () => {
      if (started) return;
      const from = navPrevKey && navPrevKey !== current ? byKey(navPrevKey) : null;
      if (!slide.place(false, from || cur)) return;
      started = true;
      if (from) {
        // 新导航栏一出现，高亮（图标 / 文字颜色）先留在旧标签上，等指示块滑到一半再交给新标签：隔得远（第 1 → 第 4）时颜色和指示块同步，不会指示块还在路上、字已经变色
        btns.forEach((item) => item.classList.toggle('active', item === cur));
        void pill.offsetWidth; busy = Date.now() + 500; slide.place(true, cur);
      }
      navPrevKey = current;
    };
    nav.start = start; // 页面插入 DOM 后由 app.js 立即调用：同一帧内就位，指示块不会闪空
    /** 标签之间切换时复用同一个导航栏（不重建，模糊和背景不中断）：指示块从当前位置滑到新标签。 */
    nav.setCurrent = (key) => {
      const b = byKey(key);
      if (!b || b === cur) return;
      const prev = cur;
      cur = b; current = key; navPrevKey = key;
      prev.removeAttribute('aria-current'); b.setAttribute('aria-current', 'page');
      btns.forEach((item) => item.classList.toggle('active', item === b));
      busy = Date.now() + 500;
      slide.place(true, b);
    };
    if (typeof root.ResizeObserver === 'function') {
      let seen = false;
      const ro = new root.ResizeObserver(() => {
        if (nav.isConnected) seen = true;
        else if (seen) { ro.disconnect(); return; }
        if (!started) start(); else if (Date.now() > busy) slide.resized();
      });
      ro.observe(nav);
    } else if (root.requestAnimationFrame) root.requestAnimationFrame(start);
    return nav;
  }

  // ---------- 结果标记 ----------
  function verdictEl(ok) {
    return s('svg', { class: 'verdict ' + (ok ? 'ok' : 'bad'), viewBox: '0 0 52 52', role: 'img',
      'aria-label': ok ? STR.a11yCorrect : STR.a11yIncorrect },
    s('circle', { cx: 26, cy: 26, r: 24 }),
    s('path', ok ? { d: 'M15 27l7 7 15-16', pathLength: 1 } : { d: 'M18 18l16 16M34 18L18 34' }));
  }
  /** 图例：漏点 = 虚线圆 +，多点 = 实心圆 ✕。 */
  function legendGlyph(kind) {
    return s('svg', { class: 'lg ' + kind, viewBox: '0 0 32 32', 'aria-hidden': 'true' },
      s('circle', { cx: 16, cy: 16, r: 14, pathLength: 48 }),
      s('path', { d: kind === 'missed' ? 'M16 10v12M10 16h12' : 'M11.5 11.5l9 9M20.5 11.5l-9 9' }));
  }
  function revealPanel(judge, correctDigits) {
    return h('div', { class: 'result-row' },
      verdictEl(false),
      h('div', { class: 'legend' },
        h('div', { class: 'legend-row', 'aria-label': STR.a11yMissed(judge.missed) }, legendGlyph('missed'), String(judge.missed.length)),
        h('div', { class: 'legend-row', 'aria-label': STR.a11yExtra(judge.extra) }, legendGlyph('extra'), String(judge.extra.length))),
      answerDigits(correctDigits));
  }
  function answerDigits(digits) {
    return h('div', { class: 'answer' }, h('span', { class: 'k', text: STR.answer }), h('span', { class: 'digits', text: digits }));
  }

  /** M3 线性进度条。 */
  function progressBar(value, label) {
    const el = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(value * 100)), 'aria-label': label || null },
    h('span', { class: 'bar-active' }), h('span', { class: 'bar-stop' }));
    el.style.setProperty('--v', String(Math.max(0, Math.min(1, value))));
    return el;
  }


  // ---------- 扩展符号（多方） ----------
  /** 类别小标签（题面 / 学习卡上始终标明类别，避免与主表同点位的符号混淆）。 */
  const catTag = (name) => h('span', { class: 'cat-tag', 'aria-label': STR.a11yCat(name), text: name });

  /**
   * 整串迷你点图，按显示顺序排列（阅读：第 1 方在最左；扎写：整串从右往左、各方内部左右列互换）。
   * @param {number[][]} cells
   * @param {boolean} mirror
   * @param {{xs?:boolean}} [o]
   */
  function seqStripEl(cells, mirror, o) {
    o = o || {};
    const text = cells.map((c) => c.join('')).join(' ');
    const el = h('span', { class: 'seq-strip' + (o.xs ? ' xs' : ''), role: 'img', 'aria-label': STR.a11ySeq(text) });
    for (const index of root.BMSeq.displayOrder(cells.length, mirror)) el.append(miniCellEl(cells[index], mirror, { xs: !!o.xs }));
    return el;
  }

  /** 带整串迷你点图的辅助芯片（结果页答错符号）。 */
  const extSymbolChip = (row, mirror) => h('span', { class: 'chip assist with-mini', role: 'listitem', 'aria-label': row.symbol + ' ' + STR.a11ySeq(row.cellsText) },
    seqStripEl(row.cells, mirror, { xs: true }), h('span', { text: row.symbol }));

  /** 扩展符号学习卡：正面 = 符号 + 类别；背面 = 各方大方格（带编号 / 第几方）+ 点位 + 备注。 */
  function extCardEl(row, o) {
    const n = row.cells.length;
    const front = h('div', { class: 'face front' }, h('div', { class: 'sym ' + symClass(row.symbol), text: row.symbol }), catTag(row.category));
    const cellsEl = h('div', { class: 'card-cell seq' });
    cellsEl.style.setProperty('--n', String(n));
    const build = (mirror) => {
      cellsEl.replaceChildren(...root.BMSeq.displayOrder(n, mirror).map((index) => h('div', { class: 'seq-cell' },
        cellEl({ dots: new Set(row.cells[index]), mirror, numbers: true }),
        n > 1 ? h('span', { class: 'cell-no num', 'aria-hidden': 'true', text: String(index + 1) }) : null)));
    };
    build(o.mirror);
    const note = row.note && row.usageNote && row.note !== row.usageNote ? row.note + ' · ' + row.usageNote : (row.note || row.usageNote);
    const back = h('div', { class: 'face back' },
      h('div', { class: 'back-head' }, seqStripEl(row.cells, o.mirror), h('div', { class: 'sym small', text: row.symbol })),
      cellsEl,
      h('div', { class: 'digits', text: row.cellsText }),
      note ? h('div', { class: 'card-note', text: note }) : null);
    const el = h('div', { class: 'card' }, h('div', { class: 'card-inner' }, front, back));
    return makeFlip(el, front, back, Object.assign({ label: row.symbol + '，' + STR.a11yFlip }, o));
  }

  /**
   * 逐方点位输入：上方一排「第几方」小格（按显示顺序；扎写时第 1 方在最右），下方一个大方输入当前这一方。
   * 输入顺序始终从第 1 方开始；点哪一方的小格就切到哪一方。揭晓后小格标对错，点小格看该方的漏点 / 多点。
   */
  class SeqDotsInput {
    /** @param {{n:number, mirror:boolean, numbers:boolean}} o */
    constructor(o) {
      this.n = o.n;
      this.mirror = o.mirror;
      this.cells = Array.from({ length: o.n }, () => new Set());
      this.cur = 0;
      this.judge = null;
      this.locked = false;
      this.onChange = null;
      this.onTap = null;
      this.inner = new DotsInput({ mirror: o.mirror, numbers: o.numbers });
      this.inner.selected = this.cells[0];
      this.inner.render();
      this.inner.onChange = () => { this.drawSlot(this.cur); if (this.onChange) this.onChange(); };
      this.inner.onTap = (n, on) => { if (this.onTap) this.onTap(n, on); };
      this.slots = h('div', { class: 'seq-slots', role: 'group', 'aria-label': STR.a11ySeq('') });
      this.slots.hidden = o.n < 2;
      this.btns = [];
      for (let i = 0; i < o.n; i++) {
        const b = h('button', { class: 'slot sl', type: 'button', 'data-i': i, onclick: () => this.setCur(i) });
        this.btns.push(b);
        this.drawSlot(i, b);
      }
      this.el = h('div', { class: 'seq-input' }, this.slots, this.inner.el);
      this.layoutSlots();
    }
    drawSlot(i, b) {
      b = b || this.btns[i];
      const dots = [...this.cells[i]].sort((x, y) => x - y);
      const j = this.judge && this.judge.cells[i];
      b.classList.toggle('current', i === this.cur);
      b.classList.toggle('filled', dots.length > 0);
      b.classList.toggle('ok', !!(j && j.correct));
      b.classList.toggle('bad', !!(j && !j.correct));
      b.setAttribute('aria-current', i === this.cur ? 'true' : 'false');
      b.setAttribute('aria-label', STR.a11ySlot(i + 1, this.n, dots.join(''), j ? '，' + (j.correct ? STR.a11yCorrect : STR.a11yIncorrect) : ''));
      const kids = [miniCellEl(dots, this.mirror, {}), h('span', { class: 'slot-no num', 'aria-hidden': 'true', text: String(i + 1) })];
      if (j) kids.push(h('span', { class: 'slot-mark', 'aria-hidden': 'true' }, j.correct ? ICON.check() : ICON.cross()));
      b.replaceChildren(...kids);
    }
    layoutSlots() {
      this.slots.replaceChildren(...root.BMSeq.displayOrder(this.n, this.mirror).map((i) => this.btns[i]));
    }
    /** 切到第 i 方（0 起）。 */
    setCur(i) {
      if (i < 0 || i >= this.n || i === this.cur) return;
      const old = this.cur;
      this.cur = i;
      this.inner.selected = this.cells[i];
      this.inner.reveal = this.judge && !this.judge.correct ? this.judge.cells[i] : null;
      this.inner.render();
      this.drawSlot(old);
      this.drawSlot(i);
      if (this.onChange) this.onChange();
    }
    next() { this.setCur(this.cur + 1); }
    prev() { this.setCur(this.cur - 1); }
    toggle(n) { this.inner.toggle(n); }
    get curFilled() { return this.cells[this.cur].size > 0; }
    get complete() { return this.cells.every((s) => s.size > 0); }
    /** 各方作答（每方点位升序）。 */
    get answer() { return this.cells.map((s) => [...s].sort((x, y) => x - y)); }
    setMirror(m) {
      this.mirror = m;
      this.inner.setMirror(m);
      for (let i = 0; i < this.n; i++) this.drawSlot(i);
      this.layoutSlots();
    }
    /** 预设各方作答（截图 / 测试用）。 */
    set(all) {
      all.forEach((d, i) => { this.cells[i].clear(); d.forEach((x) => this.cells[i].add(x)); });
      this.inner.render();
      for (let i = 0; i < this.n; i++) this.drawSlot(i);
    }
    /** 揭晓：逐方标对错，大方显示当前这一方的漏点 / 多点。 */
    showReveal(judge) {
      this.locked = true;
      this.judge = judge;
      this.inner.showReveal(judge.cells[this.cur]);
      for (let i = 0; i < this.n; i++) this.drawSlot(i);
    }
    /** 答对：锁定。 */
    lock(judge) {
      this.locked = true;
      this.judge = judge || null;
      this.inner.lock();
      for (let i = 0; i < this.n; i++) this.drawSlot(i);
    }
  }

  /** 选择题（扩展）：mode 'cells' = 选项是整串点位；'symbol' = 选项是符号。键 1–4。 */
  class SeqChooseInput {
    constructor(options, onPick, o) {
      this.options = options;
      this.locked = false;
      this.mode = o.mode;
      this.el = h('div', { class: 'options' + (o.mode === 'cells' ? ' opts-seq' : ''), role: 'group' });
      this.build(o.mirror, onPick);
    }
    build(mirror, onPick) {
      this.onPick = onPick || this.onPick;
      this.buttons = this.options.map((row, i) => h('button', {
        class: 'option sl' + (this.mode === 'cells' ? ' opt-seq' : ''), type: 'button', 'data-id': row.id, 'data-nav': 'options',
        'aria-label': STR.a11yOption(i + 1, this.mode === 'cells' ? STR.a11ySeq(row.cellsText) : row.symbol),
        onclick: () => { if (!this.locked) this.onPick(row.id); },
      }, h('span', { class: 'key', 'aria-hidden': 'true', text: String(i + 1) }),
      this.mode === 'cells' ? seqStripEl(row.cells, mirror) : h('span', { class: 'osym ' + symClass(row.symbol), text: row.symbol }),
      h('span', { class: 'mark', 'aria-hidden': 'true' })));
      this.el.replaceChildren(...this.buttons);
    }
    setMirror(m) { if (this.mode === 'cells' && !this.locked) this.build(m); }
    idAt(k) { return this.options[k - 1] ? this.options[k - 1].id : null; }
    showResult(pickedId, correctId) {
      this.locked = true;
      for (const b of this.buttons) {
        const id = Number(b.dataset.id);
        b.disabled = true;
        const mark = b.querySelector('.mark');
        if (id === correctId) { b.classList.add('right'); mark.replaceChildren(ICON.check()); }
        else if (id === pickedId) { b.classList.add('wrong'); mark.replaceChildren(ICON.cross()); }
        else b.classList.add('dim');
      }
    }
  }

  /** 多方揭晓面板：结果标记 + 全部方合计的漏点 / 多点 + 正确点位（各方以空格分隔）。 */
  function extRevealPanel(judge, cellsText) {
    const all = (k) => judge.cells.flatMap((j) => j[k]);
    return h('div', { class: 'result-row' },
      verdictEl(false),
      h('div', { class: 'legend' },
        h('div', { class: 'legend-row', 'aria-label': STR.a11yMissed(all('missed')) }, legendGlyph('missed'), String(all('missed').length)),
        h('div', { class: 'legend-row', 'aria-label': STR.a11yExtra(all('extra')) }, legendGlyph('extra'), String(all('extra').length))),
      answerDigits(cellsText));
  }


  // ---------- 规则 / 词句 ----------
  /**
   * 一个词的整串迷你点图：空方画成虚线空框；扎写（镜像）时整串从右往左排、各方内部左右互换。
   * 折行只发生在词与词之间（空方处），一个词整体不拆开；词比一行还长时按音节断开，
   * 并在新一行行首加换行连写号（GF 0019—2018 第 5 页注：用在行首，前后音节保持完整）。
   * @param {number[][]} cells 各方点位（空方为 []）
   * @param {boolean} mirror
   * @param {{marks?: (string|null)[], first?: number, syl?: number[], join?: number[]|null}} [o]
   *   marks = 逐方标记（'ok' | 'bad'）；first = 第一个出错的方；syl = 各方所属音节序号（-1 = 标点 / 数字，跟在前一方后面）；
   *   join = 换行连写号的点位（取自点位表；缺省时只在词间折行、不加连写号）
   */
  function wordStripEl(cells, mirror, o) {
    o = o || {};
    const el = h('div', { class: 'word-strip' + (mirror ? ' rtl' : ''), role: 'img', 'aria-label': STR.a11yWordCells(cells.length) });
    let word = null;
    let unit = null;
    let unitSyl = null;
    cells.forEach((d, i) => {
      const m = o.marks && o.marks[i];
      const cls = 'ws-cell' + (m ? ' ' + m : '') + (o.first === i ? ' first' : '');
      if (!d.length) { // 空方：词与词的分界，跟在前一个词末尾（行首不会出现空方），其后可以折行
        const b = h('span', { class: cls }, h('span', { class: 'mini-cell blank', 'aria-hidden': 'true' }));
        if (unit && word) unit.append(b); else el.append(b);
        word = null;
        return;
      }
      const sy = o.syl ? o.syl[i] : -1;
      if (!word) { word = h('span', { class: 'ws-word' }); el.append(word); unit = null; }
      // 词首的标点（开引号、开括号等）跟着后面的音节走：换行连写号不能用在音节与标点之间（教材 换行连写号 规定 2）
      if (unit && unitSyl === -1 && sy >= 0) unitSyl = sy;
      else if (!unit || (o.syl && sy >= 0 && sy !== unitSyl)) { unit = h('span', { class: 'ws-syl' }); word.append(unit); unitSyl = sy; }
      unit.append(h('span', { class: cls }, miniCellEl(d, mirror, {})));
    });
    fitStrip(el, o.join && o.syl ? o.join : null, mirror);
    return el;
  }
  /**
   * 排好后的整理（宽度变了就重做；只看宽度，避免补号改变高度后反复触发）：
   * 折成多行时改为从行首对齐，便于按顺序读；词内折行处补换行连写号（有 join 时）。
   */
  function fitStrip(el, dots, mirror) {
    let lastW = -1;
    const run = () => {
      for (const j of el.querySelectorAll('.ws-join')) j.remove();
      if (dots) {
        for (const word of el.querySelectorAll('.ws-word')) {
          const units = word.children;
          for (let k = 1; k < units.length; k++) {
            if (units[k].offsetTop > units[k - 1].offsetTop + 2) units[k].prepend(h('span', { class: 'ws-cell ws-join', title: STR.joinMark }, miniCellEl(dots, mirror, {})));
          }
        }
      }
      const kids = el.children;
      el.classList.toggle('wrapped', kids.length > 1 && kids[kids.length - 1].offsetTop > kids[0].offsetTop + 2);
    };
    if (typeof ResizeObserver !== 'function') return;
    new ResizeObserver((ents) => {
      const wNow = Math.round(ents[0].contentRect.width);
      if (wNow === lastW || !el.isConnected) return;
      lastW = wNow;
      run();
    }).observe(el);
  }

  /**
   * 词句翻盲文的逐方输入：一排已输入的小格 + 一个大方输入当前这一方。
   * 「下一方」确认当前方并新开一方；「空方」把当前方记为空方（词与词之间）；「删除」撤销最后一方（或清空当前方）。
   * 轻点任一小格可回头修改。提交时去掉末尾还没写的空草稿方。
   */
  class WordInput {
    /** @param {{mirror:boolean, numbers:boolean}} o */
    constructor(o) {
      this.mirror = o.mirror;
      this.slots = [new Set()];
      this.cur = 0;
      this.locked = false;
      this.onChange = null;
      this.onTap = null;
      this.inner = new DotsInput({ mirror: o.mirror, numbers: o.numbers });
      this.inner.selected = this.slots[0];
      this.inner.render();
      this.inner.onChange = () => { this.draw(); if (this.onChange) this.onChange(); };
      this.inner.onTap = (n, on) => { if (this.onTap) this.onTap(n, on); };
      this.strip = h('div', { class: 'word-slots' + (o.mirror ? ' rtl' : ''), role: 'group', 'aria-label': STR.a11yWordCells(1) });
      this.el = h('div', { class: 'seq-input word-input' }, this.strip, this.inner.el);
      this.draw();
    }
    get last() { return this.slots.length - 1; }
    /** 作答：各方点位（空方 []），去掉末尾还没写的空草稿方。 */
    get answer() {
      const a = this.slots.map((s) => [...s].sort((x, y) => x - y));
      while (a.length && a[a.length - 1].length === 0) a.pop();
      return a;
    }
    get curFilled() { return this.slots[this.cur].size > 0; }
    get canSubmit() { return this.answer.some((d) => d.length > 0); }
    draw() {
      const kids = this.slots.map((set, i) => {
        const dots = [...set].sort((x, y) => x - y);
        const blank = dots.length === 0 && i < this.last;
        const b = h('button', {
          class: 'slot sl' + (i === this.cur ? ' current' : '') + (dots.length ? ' filled' : '') + (blank ? ' is-blank' : ''), type: 'button', 'data-i': i,
          'aria-current': i === this.cur ? 'true' : 'false',
          'aria-label': STR.a11ySlot(i + 1, this.slots.length, blank ? STR.blankCell : dots.join(''), ''),
          onclick: () => this.setCur(i),
        }, blank ? h('span', { class: 'mini-cell blank', 'aria-hidden': 'true' }) : miniCellEl(dots, this.mirror, {}),
        h('span', { class: 'slot-no num', 'aria-hidden': 'true', text: String(i + 1) }));
        return b;
      });
      this.strip.replaceChildren(...kids);
      this.strip.setAttribute('aria-label', STR.a11yWordCells(this.answer.length));
      const c = this.strip.querySelector('.slot.current');
      if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) { /* 忽略 */ } }
    }
    setCur(i) {
      if (this.locked || i < 0 || i > this.last || i === this.cur) return;
      this.cur = i;
      this.inner.selected = this.slots[i];
      this.inner.render();
      this.draw();
      if (this.onChange) this.onChange();
    }
    /** 确认当前方（非空）并去下一方；在末尾则新开一方。 */
    next() {
      if (this.locked || !this.curFilled) return;
      if (this.cur === this.last) this.slots.push(new Set());
      this.setCur(this.cur + 1);
    }
    /** 当前方记为空方并去下一方。 */
    blank() {
      if (this.locked) return;
      this.slots[this.cur].clear();
      this.inner.render();
      if (this.cur === this.last) this.slots.push(new Set());
      this.setCur(Math.min(this.cur + 1, this.last));
      this.draw();
      if (this.onChange) this.onChange();
    }
    /** 删除：当前方有点 → 清空；当前方是空的 → 退回上一方（去掉末尾草稿）。 */
    del() {
      if (this.locked) return;
      if (this.curFilled) { this.slots[this.cur].clear(); this.inner.render(); this.draw(); if (this.onChange) this.onChange(); return; }
      if (this.slots.length > 1 && this.cur === this.last) {
        this.slots.pop();
        this.cur = this.last;
        this.inner.selected = this.slots[this.cur];
        this.inner.render();
        this.draw();
        if (this.onChange) this.onChange();
      }
    }
    toggle(n) { if (!this.locked) this.inner.toggle(n); }
    setMirror(m) {
      this.mirror = m;
      if (this.revealStrip) { this.paintReveal(); return; }
      this.strip.classList.toggle('rtl', m);
      this.inner.setMirror(m);
      this.draw();
    }
    paintReveal() {
      const ans = this.answer;
      const j = this.revealJudge;
      const marks = ans.map((_, i) => (j.cells[i] && j.cells[i].correct ? 'ok' : 'bad'));
      const strip = wordStripEl(ans, this.mirror, { marks, first: j.firstWrong });
      strip.classList.add('answer-strip');
      this.revealStrip.replaceWith(strip);
      this.revealStrip = strip;
    }
    /** 预设作答（截图 / 测试用）。 */
    set(all) {
      this.slots = all.map((d) => new Set(d));
      this.slots.push(new Set());
      this.cur = this.last;
      this.inner.selected = this.slots[this.cur];
      this.inner.render();
      this.draw();
    }
    /** 揭晓：锁定，隐藏大方，逐方标对错、标出第一个出错的方。 */
    reveal(judge) {
      this.locked = true;
      this.el.classList.add('revealed');
      this.revealJudge = judge;
      this.revealStrip = this.strip;
      this.paintReveal();
    }
  }

  /** 规则卡（学习）：正面 = 编号 + 类别 + 页码 + 例词迷你点位串；背面 = 规则正文（默认 3 行，可展开）。 */
  /** 规则的主标题 + 编号小标签（没有 title 时退回只显示编号）。sm = 紧凑版（背面标题行、说明条）。 */
  function ruleHeadEl(r, sm) {
    const no = h('span', { class: 'rule-no num', text: r.id });
    if (!r.title) return h('span', { class: 'rule-id num' + (sm ? ' sm' : ''), text: r.id });
    return h('span', { class: 'rule-titleline' + (sm ? ' sm' : '') }, h('span', { class: 'rule-title', text: r.title }), no);
  }

  function ruleCardEl(card, o) {
    const r = card.rule;
    const ex = card.example;
    const front = h('div', { class: 'face front rule-face' },
      h('div', { class: 'rule-front-head' }, ruleHeadEl(r, false)),
      h('div', { class: 'rule-meta' }, catTag(r.cat), h('span', { class: 'cat-tag pg', text: STR.rulePage(r.page) })),
      ex ? h('div', { class: 'rule-example' }, h('div', { class: 'rule-chars', text: ex.chars }), wordStripEl(ex.cells, o.mirror, {})) : null);
    const text = h('p', { class: 'rule-text clamped', text: r.text });
    const note = r.note ? h('p', { class: 'rule-note', text: r.note }) : null;
    const toggle = h('button', { class: 'btn sl text rule-more', type: 'button', 'aria-expanded': 'false', onclick: () => {
      const open = text.classList.toggle('clamped') === false;
      back.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('span').textContent = open ? STR.collapse : STR.expand;
    } }, h('span', { text: STR.expand }));
    const back = h('div', { class: 'face back rule-face' },
      h('div', { class: 'rule-head' }, ruleHeadEl(r, true), catTag(r.cat), h('span', { class: 'cat-tag pg', text: STR.rulePage(r.page) })),
      h('div', { class: 'rule-body' }, text, note), toggle);
    const el = h('div', { class: 'card', 'aria-label': STR.a11yRuleCard(r.id, r.cat, r.page, r.title) }, h('div', { class: 'card-inner' }, front, back));
    return makeFlip(el, front, back, o);
  }

  let collapseSeq = 0;
  /** 折叠动画参数（与 styles.css 里箭头的过渡一致）：展开慢而柔，收起更利落。 */
  const COLLAPSE_OPEN = { ms: 400, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', fromY: -8, fadeDelayMs: 70 }; // 起步柔和（不再一上来就蹿出一大截），内容稍晚淡入
  const COLLAPSE_CLOSE = { ms: 300, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', toY: -6, fadeDelayMs: 0 };
  const COLLAPSE_MIN_MS = 120; // 中途反向时按剩余距离缩短，但不低于此值
  const reducedMotion = () => { try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; } };
  const translateY = (node) => { try { return new DOMMatrix(getComputedStyle(node).transform).m42 || 0; } catch (_) { return 0; } };

  /**
   * 折叠区：标题行是一个按钮（aria-expanded / aria-controls），内容在下方；折叠时内容不可聚焦（inert）。
   * 展开 / 折叠就地进行（不重建）。动画用 Web Animations API：对 height 做 当前高度 ↔ 目标高度 的动画（动画期间 overflow: clip，
   * 结束后回到 height: auto），内容同步淡入 / 淡出并微移；连点时从当前位置反向，不跳。减弱动效下瞬时完成。
   * 展开：360 ms，cubic-bezier(0.2,0,0,1)，内容 opacity 0→1、translateY -6px→0；收起：260 ms，cubic-bezier(0.3,0,0.2,1)，内容 1→0、上移 4px。
   * @param {{title: string|Node, open?: boolean, cls?: string, onToggle?: (open:boolean)=>void}} o
   * @returns {HTMLElement} 带 setOpen(v)（不播放动画）/ isOpen()
   */
  function collapse(o, ...kids) {
    const id = 'cb' + (++collapseSeq);
    let open = !!o.open;
    let anims = [];
    const pad = h('div', { class: 'collapse-pad' }, ...kids);
    const body = h('div', { class: 'collapse-body', id, role: 'region' }, pad);
    const head = h('button', { class: 'collapse-head sl', type: 'button', 'aria-controls': id, 'aria-expanded': String(open) },
      h('span', { class: 'ch-title' }, o.title), h('span', { class: 'ch-chev', 'aria-hidden': 'true' }, ICON.next()));
    const el = h('section', { class: 'collapse' + (o.cls ? ' ' + o.cls : '') + (open ? ' open' : '') }, head, body);
    const apply = () => {
      el.classList.toggle('open', open);
      head.setAttribute('aria-expanded', String(open));
      body.inert = !open;
      if (!open) body.setAttribute('aria-hidden', 'true'); else body.removeAttribute('aria-hidden');
    };
    const stop = () => { for (const a of anims) a.cancel(); anims = []; el.classList.remove('collapsing'); };
    /** 切换到 open，animate 时从「当前看到的位置」开始动画。 */
    function go(next, animate) {
      const can = animate && !reducedMotion() && typeof body.animate === 'function';
      // 先读当前（可能正在动画中的）高度、透明度、位移，再取消动画
      const fromH = can ? body.getBoundingClientRect().height : 0;
      const fromOp = can ? parseFloat(getComputedStyle(pad).opacity) : 0;
      const fromY = can ? translateY(pad) : 0;
      stop();
      open = next;
      apply();
      if (!can) return;
      const full = pad.offsetHeight; // 内容的自然高度（折叠时它在 height:0 的裁剪盒里照常排版）
      const toH = open ? full : 0;
      if (Math.abs(toH - fromH) < 1) return;
      const cfg = open ? COLLAPSE_OPEN : COLLAPSE_CLOSE;
      const dur = Math.round(Math.max(COLLAPSE_MIN_MS, cfg.ms * Math.min(1, Math.abs(toH - fromH) / Math.max(full, 1))));
      const opts = { duration: dur, easing: cfg.ease };
      const startY = open && fromOp < 0.01 ? COLLAPSE_OPEN.fromY : fromY;
      el.classList.add('collapsing');
      anims = [
        body.animate([{ height: fromH + 'px' }, { height: toH + 'px' }], opts),
        pad.animate([{ opacity: fromOp, transform: 'translateY(' + startY + 'px)' }, open ? { opacity: 1, transform: 'translateY(0px)' } : { opacity: 0, transform: 'translateY(' + COLLAPSE_CLOSE.toY + 'px)' }],
          { duration: Math.max(60, dur - cfg.fadeDelayMs), delay: cfg.fadeDelayMs, easing: cfg.ease, fill: 'both' }),
      ];
      const mine = anims;
      Promise.all(mine.map((a) => a.finished)).then(() => { if (anims === mine) stop(); }, () => { /* 被新一次切换取消 */ });
    }
    head.addEventListener('click', () => { go(!open, true); if (o.onToggle) o.onToggle(open); });
    el.setOpen = (v) => go(!!v, false);
    el.isOpen = () => open;
    apply();
    return el;
  }

  /** 规则说明条（揭晓时「错在哪条规则」）：标题行 = 编号 · 类别 · 页码，默认折叠；展开后是规则正文（默认 3 行，可再展开全文）。 */
  function ruleBoxEl(rule) {
    const text = h('p', { class: 'rule-text clamped', text: rule.text });
    const more = h('button', { class: 'btn sl text rule-more', type: 'button', 'aria-expanded': 'false', onclick: () => {
      const open = text.classList.toggle('clamped') === false;
      more.setAttribute('aria-expanded', String(open));
      more.querySelector('span').textContent = open ? STR.collapse : STR.expand;
    } }, h('span', { text: STR.expand }));
    const title = h('span', { class: 'rule-box-head' }, ruleHeadEl(rule, true), catTag(rule.cat), h('span', { class: 'cat-tag pg', text: STR.rulePage(rule.page) }));
    return collapse({ title, cls: 'rule-box', open: false }, text, more);
  }

  root.BMW = {
    cellEl, miniCellEl, floatMini, symbolChip, DotsInput, ChooseInput, cardEl, starsEl, btn, iconBtn, filterChip, chipRow, assistChip, segmented, switchEl,
    hooks, topBar, navBar, verdictEl, legendGlyph, revealPanel, answerDigits, progressBar,
    catTag, seqStripEl, extSymbolChip, extCardEl, SeqDotsInput, SeqChooseInput, extRevealPanel,
    wordStripEl, WordInput, ruleCardEl, ruleBoxEl, collapse,
  };
})(typeof self !== 'undefined' ? self : this);
