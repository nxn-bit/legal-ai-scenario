/* =====================================================================
 * cardDeck.js — 3D 堆叠卡牌核心交互
 * 负责：堆叠槽位管理、拖动、倾斜、弧线甩到牌堆后方、回弹、
 *       点击/拖动区分、详情展开（窄长→宽扁）、尺寸自适应。
 * 依赖：spring.js（Spring / SpringSystem）
 * ===================================================================== */
(function (global) {
  'use strict';

  var Spring = global.Spring;
  var SpringSystem = global.SpringSystem;

  /* 槽位基准（以 360×500 卡片为基准，实际会按舞台尺寸等比缩放）
     扑克牌牌堆：只让主卡 + 第二张 + 第三张 3 层可见（同尺寸、零旋转、不缩小）：
     第二张 (+18, +5)、第三张 (+34, +10)，透明度 .80 / .60。
     后方的 y 偏移让卡片向下探出，但 clip 会把底部多出来的 5 / 10px 裁掉，
     使上下边缘与主卡齐平，只在右侧露出窄窄的玻璃边（18px、16px）。
     第 4～10 张（其余场景）藏到牌堆最里层：opacity 0 → 不可见；
     拖动切换时它们会依次轮换到前景，仍然是同一个牌堆。 */
  var SLOT_BASE = [
    { x: 0,  y: 0,  rotate: 0, scale: 1, opacity: 1.0,  z: 40, clip: 0 },
    { x: 18, y: 5,  rotate: 0, scale: 1, opacity: 0.80, z: 30, clip: 5 },
    { x: 34, y: 10, rotate: 0, scale: 1, opacity: 0.60, z: 20, clip: 10 },
  ];
  for (var _slot = 3; _slot < 10; _slot++) {
    SLOT_BASE.push({ x: 34, y: 10, rotate: 0, scale: 1, opacity: 0, z: 10, clip: 10, hidden: true });
  }

  var DRAG_DIST = 100;   // 拖动切换阈值(px)
  var DRAG_VEL = 0.55;   // 甩动速度阈值(px/ms)
  var CLICK_DIST = 8;    // 判定为点击的最大位移(px)
  var CLICK_TIME = 500;  // 判定为点击的最长按压时间(ms)

  /* 场景抽象线性图标（左半边“图片”区） */
  var ICONS = {
    0: '<path d="M24 9v6"/><path d="M12 15h24"/><path d="M12 15l-5 17h10z"/><path d="M36 15l5 17H31z"/><path d="M24 22v14"/><path d="M16 40h16"/>',
    1: '<rect x="13" y="7" width="22" height="34" rx="3"/><path d="M19 15h10M19 22h10M19 29h6"/>',
    2: '<path d="M24 8l14 5v11c0 9-6 15-14 19-8-4-14-10-14-19V13z"/><path d="M18 23l4 4 8-8"/>',
    3: '<circle cx="24" cy="24" r="16"/><path d="M24 24l8-8M24 24l-8 8M24 24l9 5"/>',
    4: '<path d="M7 23 24 9l17 14"/><path d="M12 21v18h24V21"/><path d="M20 39V29h8v10"/>',
    5: '<circle cx="24" cy="15" r="5"/><path d="M13 40c0-7 5-12 11-12s11 5 11 12"/><circle cx="10" cy="23" r="3.5"/><circle cx="38" cy="23" r="3.5"/>',
    6: '<rect x="7" y="10" width="34" height="28" rx="3"/><circle cx="16" cy="18" r="2.5"/><path d="M8 33l10-9 8 7 6-5 9 8"/>',
    7: '<path d="M8 16V8h8M32 8h8v8M40 32v8h-8M16 40H8v-8"/><circle cx="24" cy="24" r="7"/><path d="M21 25c2 2 4 2 6 0"/>',
    8: '<path d="M9 16h30l2 24H7z"/><path d="M17 18v-3a7 7 0 0 1 14 0v3"/><path d="M17 28h14"/>',
    9: '<rect x="9" y="16" width="30" height="21" rx="4"/><path d="M19 16v-3a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v3"/><path d="M9 25h30"/><circle cx="24" cy="28" r="4"/>',
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cardHTML(sc, total) {
    var icon = ICONS[sc.id] || ICONS[0];
    var totalText = String(total || 10).padStart(2, '0');
    return '' +
      '<div class="card-front">' +
        '<div class="card-top">' +
          '<span class="card-number">' + esc(sc.number) + '</span>' +
          '<span class="chip">' + esc(sc.category) + '</span>' +
        '</div>' +
        '<div class="card-mid">' +
          '<h2 class="card-title">' + esc(sc.title) + '</h2>' +
          '<h3 class="card-title-zh">' + esc(sc.titleZh) + '</h3>' +
          '<p class="card-tagline">' + esc(sc.tagline) + '</p>' +
        '</div>' +
        '<div class="card-bottom">' +
          '<span class="card-explore">点击查看 <span class="arrow">&rarr;</span></span>' +
          '<span class="card-index">' + esc(sc.number) + ' / ' + totalText + '</span>' +
        '</div>' +
        '<div class="card-watermark">' + esc(sc.number) + '</div>' +
        '<div class="card-glow"></div>' +
      '</div>' +
      '<div class="card-detail">' +
        '<div class="detail-left">' +
          '<div class="detail-art">' +
            '<span class="art-num">' + esc(sc.number) + '</span>' +
            '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>' +
            '<span class="art-ring"></span>' +
          '</div>' +
        '</div>' +
        '<div class="detail-right">' +
          '<div class="detail-head">' +
            '<h2 class="card-title">' + esc(sc.title) + '</h2>' +
            '<h3 class="card-title-zh">' + esc(sc.titleZh) + '</h3>' +
            '<div class="detail-category">' + esc(sc.category) + '</div>' +
          '</div>' +
          '<div class="detail-section">' +
            '<h4>案情概览</h4>' +
            '<p>' + esc(sc.background) + '</p>' +
          '</div>' +
          '<div class="detail-roles">' +
            '<div class="detail-cell">' +
              '<h4>你的角色</h4>' +
              '<p>' + esc(sc.userRole) + '</p>' +
            '</div>' +
            '<div class="detail-cell">' +
              '<h4>AI 角色</h4>' +
              '<p>' + esc(sc.aiRole) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="detail-section detail-objective">' +
            '<h4>模拟目标</h4>' +
            '<p>' + esc(sc.objective) + '</p>' +
          '</div>' +
          '<div class="detail-actions">' +
            '<button type="button" class="btn btn-ghost" data-action="back">返回</button>' +
            '<button type="button" class="btn btn-primary" data-action="start">进入场景</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<span class="card-spec" aria-hidden="true"></span>';
  }

  class CardDeck {
    constructor(container, scenarios) {
      this.container = container;
      this.scenarios = scenarios;
      this.system = new SpringSystem();
      this.cards = [];
      this.expanded = false;
      this.dragging = false;
      this.slots = SLOT_BASE;
      this.cardW = 360;
      this.cardH = 500;
      this.stageW = 360;
      this.stageH = 500;

      this.onProgress = null;
      this.onStart = null;

      this._pointerId = null;
      this._startX = 0;
      this._startY = 0;
      this._startTime = 0;
      this._lastMoveX = 0;
      this._lastMoveTime = 0;
      this._velocityX = 0;
      this._velocityY = 0;
      this._dragScale = 1;
      this.pageEl = container.closest ? container.closest('.page') : null;

      this._build();
      this._updateStage();
      this.system.onFrame = this._render.bind(this);
      this._bind();
      this._enter();
    }

    /* ---------- 构建 DOM ---------- */
    _build() {
      var self = this;
      this.scenarios.forEach(function (sc, i) {
        var el = document.createElement('div');
        el.className = 'card glass';
        el.innerHTML = cardHTML(sc, self.scenarios.length);
        self.container.appendChild(el);

        var card = {
          el: el,
          scenario: sc,
          slot: i,
          flying: false,
          springs: {
            x: new Spring(0),
            y: new Spring(0),
            rotate: new Spring(0),
            scale: new Spring(0.9),
            opacity: new Spring(0),
            blur: new Spring(0),
          },
        };
        Object.keys(card.springs).forEach(function (k) {
          self.system.add(card.springs[k]);
        });
        self.cards.push(card);
      });
    }

    /* ---------- 舞台尺寸 & 卡片自适应 ---------- */
    _updateStage() {
      var w = this.container.clientWidth;
      var h = this.container.clientHeight;
      if (w > 0) this.stageW = w;
      if (h > 0) this.stageH = h;

      // 卡片高度按舞台高度自适应，保持 360:500 的竖版比例
      // 系数 0.76 保证「卡片 + 最深层堆叠偏移」不超出舞台
      var cardH = clamp(this.stageH * 0.76, 200, 500);
      var cardW = cardH * 0.72;
      this.cardH = cardH;
      this.cardW = cardW;

      // 详情（横版）：高度尽量填满舞台，宽度受舞台宽限制
      var detailH = clamp(this.stageH * 0.94, 280, 440);
      var detailW = Math.min(detailH * 1.64, this.stageW * 0.94);

      var root = document.documentElement;
      if (root && root.style) {
        root.style.setProperty('--card-w', cardW.toFixed(1) + 'px');
        root.style.setProperty('--card-h', cardH.toFixed(1) + 'px');
        root.style.setProperty('--detail-w', detailW.toFixed(1) + 'px');
        root.style.setProperty('--detail-h', detailH.toFixed(1) + 'px');
      }

      // 槽位偏移按卡片尺寸等比缩放
      var kx = cardW / 360;
      var ky = cardH / 500;
      this.slots = SLOT_BASE.map(function (s) {
        return {
          x: s.x * kx,
          y: s.y * ky,
          rotate: s.rotate,
          scale: s.scale,
          opacity: s.opacity,
          z: s.z,
          clip: s.clip * ky,
          hidden: !!s.hidden,
        };
      });
    }

    /* ---------- 入场动画 ---------- */
    _enter() {
      var self = this;
      var slots = this.slots;
      var ENTER_K = 150;      /* 入场专用弹簧（默认 260 / 32 / 1）—— 再慢一档 */
      var ENTER_D = 26;
      var ENTER_M = 1.15;
      var ENTER_START = 250;  /* 入场开始前的停顿 */
      var ENTER_STEP = 170;   /* 每张卡错开的时间 */
      var ENTER_BLUR = 3;     /* 雾化聚焦：初始模糊 px（10 → 5 → 3，再弱一些） */
      var ENTER_SCALE = 0.9;  /* 雾化聚焦：初始缩放 */

      this.cards.forEach(function (card, i) {
        var s = slots[i];
        card.el.style.zIndex = s.z;
        card.springs.x.set(0, true);
        card.springs.y.set(0, true);
        card.springs.rotate.set(0, true);
        card.springs.scale.set(ENTER_SCALE, true);
        card.springs.opacity.set(0, true);
        card.springs.blur.set(ENTER_BLUR, true);
        ['x', 'y', 'rotate', 'scale', 'opacity', 'blur'].forEach(function (k) {
          card.springs[k].stiffness = ENTER_K;
          card.springs[k].damping = ENTER_D;
          card.springs[k].mass = ENTER_M;
        });
        card.springs.scale.snap = 0.01; /* 让 0.9→1 的缩放慢慢收拢，而不是一步吸附 */
        setTimeout(function () {
          if (card.flying || self.expanded) return;
          var cur = !card.flying && card.slot === i ? slots[i] : null;
          if (!cur) return;
          self._entering = true;
          card.springs.x.set(cur.x);
          card.springs.y.set(cur.y);
          card.springs.rotate.set(cur.rotate);
          card.springs.scale.set(cur.scale);
          card.springs.opacity.set(cur.opacity);
          card.springs.blur.set(0);
        }, ENTER_START + i * ENTER_STEP);
      });

      /* 入场全部静止后，把弹簧参数恢复默认，避免影响之后的拖动/切换 */
      this.system.onSettle = function () {
        if (!self._entering) return;
        self._entering = false;
        self.cards.forEach(function (card) {
          ['x', 'y', 'rotate', 'scale', 'opacity', 'blur'].forEach(function (k) {
            card.springs[k].stiffness = 260;
            card.springs[k].damping = 32;
            card.springs[k].mass = 1;
          });
          card.springs.scale.snap = 0.5;
        });
      };

      this._emitProgress();
    }

    /* ---------- 每帧渲染 ---------- */
    _render() {
      for (var i = 0; i < this.cards.length; i++) {
        var c = this.cards[i];
        var x = c.springs.x.value;
        var y = c.springs.y.value;
        var r = c.springs.rotate.value;
        var s = c.springs.scale.value;
        // left/top:50% + translate(-50%,-50%) 让卡片中心落在舞台中心，
        // 再叠加槽位偏移；卡片尺寸变化（展开）时也会自动保持居中
        c.el.style.transform =
          'translate(-50%,-50%) translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)' +
          ' rotate(' + r.toFixed(2) + 'deg)' +
          ' scale(' + s.toFixed(3) + ')';
        c.el.style.opacity = String(c.springs.opacity.value);
        var blur = c.springs.blur ? c.springs.blur.value : 0;
        c.el.style.filter = blur > 0.05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
        /* 后方卡片：裁掉底部与 y 偏移同高的那一条，避免出现向下的阶梯，只露右缘 */
        var cp = '';
        if (c.slot > 0 && this.slots[c.slot] && this.slots[c.slot].clip > 0.05) {
          cp = 'inset(0px 0px ' + this.slots[c.slot].clip.toFixed(1) + 'px 0px)';
        }
        if (c._clipPath !== cp) {
          c.el.style.clipPath = cp;
          c._clipPath = cp;
        }
        /* 排队中的隐藏卡不参与渲染（backdrop-filter 很重，10 张同时画会把 GPU 压崩） */
        var hid = !!(this.slots[c.slot] && this.slots[c.slot].hidden);
        if (c._hidden !== hid) {
          c.el.style.visibility = hid ? 'hidden' : '';
          c._hidden = hid;
        }
      }
    }

    /* ---------- 按当前顺序重新分配槽位 ---------- */
    _reassignSlots() {
      var slots = this.slots;
      for (var i = 0; i < this.cards.length; i++) {
        var card = this.cards[i];
        if (card.flying) continue;
        var s = slots[i];
        card.slot = i;
        card.el.style.zIndex = s.z;
        card.springs.x.set(s.x);
        card.springs.y.set(s.y);
        card.springs.rotate.set(s.rotate);
        card.springs.scale.set(s.scale);
        card.springs.opacity.set(s.opacity);
      }
      this._emitProgress();
    }

    /* ---------- 事件绑定 ---------- */
    _bind() {
      var self = this;
      this.container.addEventListener('pointerdown', function (e) { self._onDown(e); });
      this.container.addEventListener('pointermove', function (e) { self._onMove(e); });
      this.container.addEventListener('pointerup', function (e) { self._onUp(e); });
      this.container.addEventListener('pointercancel', function (e) { self._onUp(e); });
      this.container.addEventListener('click', function (e) { self._onClick(e); });
      window.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && self.expanded) self._collapseDetail();
      });
      window.addEventListener('resize', function () {
        self._updateStage();
        self._reflow();
      });
      window.addEventListener('load', function () {
        self._updateStage();
        self._reflow();
      });
    }

    /* 尺寸变化后，若未在拖动/切换，则重新对齐到槽位 */
    _reflow() {
      if (!this.expanded && !this.dragging && !this.cards.some(function (c) { return c.flying; })) {
        this._reassignSlots();
      }
      this._render();
    }

    _onDown(e) {
      if (this.expanded) return;
      if (this.dragging) return;
      if (!e.isPrimary) return;
      var front = this.cards[0];
      if (!front || front.flying) return;

      this.dragging = true;
      this._pointerId = e.pointerId;
      this._startX = e.clientX;
      this._startY = e.clientY;
      this._startTime = performance.now();
      this._lastMoveX = e.clientX;
      this._lastMoveTime = this._startTime;
      this._velocityX = 0;
      this._velocityY = 0;

      // 整页按 --page-scale 缩放时，把屏幕像素换算回设计稿像素
      this._dragScale = this._pageScale();

      front.el.classList.add('dragging');
      try { this.container.setPointerCapture(e.pointerId); } catch (err) {}
    }

    _onMove(e) {
      if (!this.dragging || e.pointerId !== this._pointerId) return;

      var s = this._dragScale || 1;
      var now = performance.now();
      var dt = now - this._lastMoveTime;
      if (dt > 0) {
        this._velocityX = (e.clientX - this._lastMoveX) / dt / s;
        this._velocityY = (e.clientY - this._lastMoveY) / dt / s;
      }
      this._lastMoveX = e.clientX;
      this._lastMoveTime = now;

      var dx = (e.clientX - this._startX) / s;
      var dy = (e.clientY - this._startY) / s;

      var front = this.cards[0];
      front.springs.x.value = dx;
      front.springs.x.target = dx;
      front.springs.x.velocity = 0;
      front.springs.y.value = dy;
      front.springs.y.target = dy;
      front.springs.y.velocity = 0;
      front.springs.rotate.value = clamp(dx * 0.09, -24, 24);
      front.springs.rotate.target = front.springs.rotate.value;
      front.springs.rotate.velocity = 0;

      var force = clamp(Math.abs(dx) / 320, 0, 1);
      var slots = this.slots;
      for (var i = 1; i < this.cards.length; i++) {
        var c = this.cards[i];
        var base = slots[i];
        c.springs.scale.value = base.scale - force * 0.03;
        c.springs.opacity.value = base.opacity - force * 0.10;
      }

      this._render();
    }

    _onUp(e) {
      if (!this.dragging || e.pointerId !== this._pointerId) return;
      this.dragging = false;
      this._pointerId = null;
      this.cards[0].el.classList.remove('dragging');

      var s = this._dragScale || 1;
      var dx = (e.clientX - this._startX) / s;
      var dy = (e.clientY - this._startY) / s;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var dt = performance.now() - this._startTime;

      if (dist < CLICK_DIST && dt < CLICK_TIME) {
        this._expandDetail();
        return;
      }

      var shouldSwitch = Math.abs(dx) > DRAG_DIST || Math.abs(this._velocityX) > DRAG_VEL;
      if (shouldSwitch) {
        this._switchCard(dx > 0 ? 1 : -1);
      } else {
        this._snapBack();
      }
    }

    _onClick(e) {
      var btn = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!btn) return;
      var action = btn.getAttribute('data-action');
      if (action === 'back') {
        this._collapseDetail();
      } else if (action === 'start') {
        var id = this.cards[0] ? this.cards[0].scenario.id : null;
        if (this.onStart) this.onStart(id);
      }
    }

    /* ---------- 回弹 ---------- */
    _snapBack() {
      var front = this.cards[0];
      front.springs.x.velocity = this._velocityX * 1000;
      front.springs.y.velocity = this._velocityY * 1000;
      var s = this.slots[0];
      front.springs.x.set(s.x);
      front.springs.y.set(s.y);
      front.springs.rotate.set(s.rotate);
      var slots = this.slots;
      for (var i = 1; i < this.cards.length; i++) {
        var base = slots[i];
        var c = this.cards[i];
        c.springs.scale.set(base.scale);
        c.springs.opacity.set(base.opacity);
      }
    }

    /* ---------- 沿弧线甩到牌堆后方 ---------- */
    _switchCard(direction) {
      var self = this;
      var front = this.cards[0];
      front.flying = true;

      this.cards.push(this.cards.shift());
      this._reassignSlots();

      var idx = this.cards.indexOf(front);
      if (idx < 0) idx = this.cards.length - 1;
      var s = this.slots[idx];

      this._animateArc(front, {
        toX: s.x,
        toY: s.y,
        toR: s.rotate,
        toS: s.scale,
        toO: s.opacity,
        swing: direction * Math.max(180, this.stageW * 0.26),
        duration: 560,
        onDone: function () {
          front.flying = false;
          front.el.style.zIndex = s.z;
          front.slot = idx;
          self._render();   /* 立刻按新槽位更新底部裁切 */
          self._emitProgress();
        },
      });
    }

    /* 沿二次贝塞尔弧线把卡片移动到目标槽位 */
    _animateArc(card, opts) {
      var self = this;
      var sp = card.springs;
      var fromX = sp.x.value;
      var fromY = sp.y.value;
      var fromR = sp.rotate.value;
      var fromS = sp.scale.value;
      var fromO = sp.opacity.value;

      var cpX = fromX + opts.swing;
      var cpY = fromY - Math.max(50, this.cardH * 0.16);
      var t0 = performance.now();
      var duration = opts.duration || 560;

      function ease(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      }

      function frame(now) {
        var t = Math.min((now - t0) / duration, 1);
        var e = ease(t);
        var x = (1 - e) * (1 - e) * fromX + 2 * (1 - e) * e * cpX + e * e * opts.toX;
        var y = (1 - e) * (1 - e) * fromY + 2 * (1 - e) * e * cpY + e * e * opts.toY;
        var r = fromR + (opts.toR - fromR) * e;
        var s = fromS + (opts.toS - fromS) * e;
        var o = fromO + (opts.toO - fromO) * e;

        sp.x.value = x; sp.x.target = x; sp.x.velocity = 0;
        sp.y.value = y; sp.y.target = y; sp.y.velocity = 0;
        sp.rotate.value = r; sp.rotate.target = r; sp.rotate.velocity = 0;
        sp.scale.value = s; sp.scale.target = s; sp.scale.velocity = 0;
        sp.opacity.value = o; sp.opacity.target = o; sp.opacity.velocity = 0;

        self._render();

        if (t < 1) {
          requestAnimationFrame(frame);
        } else if (opts.onDone) {
          opts.onDone();
        }
      }
      requestAnimationFrame(frame);
    }

    /* ---------- 详情展开（窄长 → 宽扁） ---------- */
    _expandDetail() {
      if (this.expanded) return;
      this.expanded = true;

      var front = this.cards[0];
      front.el.style.zIndex = 100;
      front.springs.x.set(0);
      front.springs.y.set(0);
      front.springs.rotate.set(0);
      front.springs.scale.set(1);

      var slots = this.slots;
      for (var i = 1; i < this.cards.length; i++) {
        var c = this.cards[i];
        c.springs.scale.set(0.86);
        c.springs.opacity.set(0);
        c.springs.y.set(slots[i].y + 44);
      }

      front.el.classList.add('is-expanded');
      if (this.pageEl) this.pageEl.setAttribute('data-state', 'open');
    }

    /* ---------- 详情返回 ---------- */
    _collapseDetail() {
      if (!this.expanded) return;
      this.expanded = false;
      this.cards[0].el.classList.remove('is-expanded');
      if (this.pageEl) this.pageEl.setAttribute('data-state', 'closed');
      this._reassignSlots();
    }

    /* 当前整页缩放系数（设计稿像素 -> 屏幕像素） */
    _pageScale() {
      var w = this.container.clientWidth || 1;
      var rect = this.container.getBoundingClientRect();
      return rect.width > 0 ? rect.width / w : 1;
    }

    _emitProgress() {
      if (!this.onProgress) return;
      var front = this.cards[0];
      var idx = this.scenarios.indexOf(front.scenario);
      this.onProgress(idx, this.scenarios.length, front.scenario.number);
    }

    /* ---------- 深链接入口：把指定场景直接置于牌堆前景 ---------- */
    focusScenario(id) {
      var idx = -1;
      for (var i = 0; i < this.cards.length; i++) {
        if (String(this.cards[i].scenario.id) === String(id)) {
          idx = i;
          break;
        }
      }
      if (idx < 0) return null;

      var target = this.cards.splice(idx, 1)[0];
      this.cards.unshift(target);

      for (var j = 0; j < this.cards.length; j++) {
        var card = this.cards[j];
        var slot = this.slots[j];
        card.slot = j;
        card.flying = false;
        card.el.style.zIndex = slot.z;
        card.springs.x.set(slot.x, true);
        card.springs.y.set(slot.y, true);
        card.springs.rotate.set(slot.rotate, true);
        card.springs.scale.set(slot.scale, true);
        card.springs.opacity.set(slot.opacity, true);
        card.springs.blur.set(0, true); /* 深链重排会跳过入场定时器，这里要手动清掉雾化模糊 */
      }
      this._render();
      this._emitProgress();
      return target;
    }

    get currentScenario() {
      return this.cards[0] ? this.cards[0].scenario : null;
    }

    get currentCardEl() {
      return this.cards[0] ? this.cards[0].el : null;
    }
  }

  global.CardDeck = CardDeck;
})(window);
