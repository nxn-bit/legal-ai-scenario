/* =====================================================================
 * sessionChat.js — 沉浸式聊天窗口（UI 交互层）
 * ---------------------------------------------------------------------
 * 职责：
 *   - 场景详情卡片 → 居中玻璃聊天窗的展开 / 收起生命周期
 *   - 消息列表、发送状态、输入框自适应、自动滚动、打字机展示
 *   - 调用独立的 SimulationService 异步接口，不直接生成模拟内容
 * 不负责：场景数据（scenarios.js）、模拟语料（simulationService.js）、
 *         原卡牌堆叠逻辑（cardDeck.js）。
 * ===================================================================== */
(function (global) {
  'use strict';

  var OPEN_DURATION_MS = 780;
  var FINAL_RADIUS = '28px';
  var START_RADIUS = '22px';
  var ASSISTANT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 4v3"/><path d="M6 7h12"/><path d="M6 7l-2.5 7h5z"/><path d="M18 7l2.5 7h-5z"/><path d="M12 11v6"/><path d="M8 19h8"/></svg>';
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function makeEl(tag, className) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    return el;
  }

  function isAbortError(error) {
    return !!error && error.name === 'AbortError';
  }

  function setInert(el, inert) {
    if (!el) return;
    if ('inert' in el) el.inert = inert;
    if (inert) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }

  function abortError() {
    try {
      return new DOMException('Aborted', 'AbortError');
    } catch (err) {
      var fallback = new Error('Aborted');
      fallback.name = 'AbortError';
      return fallback;
    }
  }

  class SessionChat {
    constructor(options) {
      options = options || {};

      this.layer = document.getElementById('sessionLayer');
      this.windowEl = document.getElementById('sessionWindow');
      if (!this.layer || !this.windowEl) {
        throw new Error('SessionChat 缺少会话窗口的 DOM 结构');
      }

      this.shell = document.querySelector('.shell');
      this.page = document.querySelector('.page');
      this.siteHeader = document.querySelector('.site-header');
      this.hero = document.querySelector('.hero');
      this.meta = document.querySelector('.deck-meta');

      this.backButton = document.getElementById('sessionBack');
      this.numberEl = document.getElementById('sessionNumber');
      this.categoryEl = document.getElementById('sessionCategory');
      this.titleEl = document.getElementById('sessionTitle');
      this.titleEnEl = document.getElementById('sessionTitleEn');
      this.stateLabel = document.getElementById('sessionStateLabel');
      this.statusEl = document.getElementById('sessionState');

      this.messagesEl = document.getElementById('sessionMessages');
      this.threadEl = document.getElementById('sessionThread');
      this.form = document.getElementById('sessionComposer');
      this.input = document.getElementById('sessionInput');
      this.sendButton = document.getElementById('sessionSend');
      this.hintEl = document.getElementById('composerHint');
      this.modeLabel = document.getElementById('composerModeLabel');
      this.tipEl = document.getElementById('sessionTip');
      this.helpButton = document.getElementById('sessionHelp');

      this.service = options.service || (global.SimulationService
        ? global.SimulationService.createMockService()
        : null);
      if (!this.service || typeof this.service.sendMessage !== 'function') {
        throw new Error('SessionChat 需要一个实现 sendMessage(request) 的会话服务');
      }

      this.state = 'closed';
      this.scenario = null;
      this.sourceEl = null;
      this.returnFocusEl = null;
      this.geometry = null;

      this.messages = [];
      this.messageSeq = 0;
      this.isGenerating = false;
      this.abortController = null;
      this.runId = 0;
      this.transitionToken = 0;

      this._refitRaf = null;
      this._pendingRefit = false;
      this._idleHint = 'Enter 发送 · Shift + Enter 换行';
      this._pageTitle = document.title;

      /* AI 教练 / 收尾状态 */
      this.ended = false;
      this.outcome = '';
      this._coachSeq = 0;
      this._lastCoach = null;
      this._tipTimer = 0;
      this._helping = false;

      this.motionQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.coarsePointerQuery = global.matchMedia ? global.matchMedia('(pointer: coarse)') : null;

      this._syncServiceMeta();
      setInert(this.windowEl, true);
      this.layer.setAttribute('aria-hidden', 'true');
      this._bind();
    }

    /* =================================================================
     * 事件绑定
     * =============================================================== */
    _bind() {
      var self = this;

      this.form.addEventListener('submit', function (event) {
        event.preventDefault();
        self._send();
      });

      this.input.addEventListener('input', function () {
        self._autoGrow();
        self._updateComposer();
      });

      this.input.addEventListener('keydown', function (event) {
        // Enter 发送；Shift + Enter 走 textarea 原生换行。
        // isComposing / 229：中文输入法选词时的 Enter 不能误触发送。
        if (event.key !== 'Enter' || event.shiftKey) return;
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (self.state === 'open' && !self.isGenerating) self._send();
      });

      this.backButton.addEventListener('click', function () {
        self.close();
      });

      if (this.helpButton) {
        this.helpButton.addEventListener('click', function () {
          self._helpMe();
        });
      }

      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || self.state === 'closed') return;
        // 阻止事件继续冒泡到卡牌堆的全局 Esc 处理，以免聊天收起时
        // 同时把下方的场景详情也折叠掉。
        event.stopPropagation();
        if (self.state === 'open') {
          event.preventDefault();
          self.close();
        }
      });

      var onViewportChange = function () { self._queueRefit(); };
      global.addEventListener('resize', onViewportChange);
      if (global.visualViewport) {
        global.visualViewport.addEventListener('resize', onViewportChange);
      }
    }

    /* =================================================================
     * 打开 / 关闭：从原卡片中心展开、向原卡片收起
     * =============================================================== */
    open(scenario, sourceEl) {
      if (this.state !== 'closed' || !scenario || !sourceEl) return false;

      this.transitionToken++;
      this._pendingRefit = false;
      this.scenario = scenario;
      this.sourceEl = sourceEl;

      // 记录触发按钮，作为返回卡牌详情后的键盘焦点落点。
      var active = document.activeElement;
      if (active && active.closest && active.closest('[data-action="start"]') && sourceEl.contains(active)) {
        this.returnFocusEl = active;
      } else if (sourceEl.classList.contains('is-expanded')) {
        this.returnFocusEl = sourceEl.querySelector('[data-action="start"]');
      } else {
        this.returnFocusEl = null;
      }

      this._populateScenario(scenario);
      this._resetConversation();
      this.state = 'opening';

      this.layer.classList.remove('is-collapsing', 'is-ready');
      // 在隐藏状态下先写入原卡片几何，并暂时关闭过渡，保证浏览器记录到
      // 的起点就是卡片本身（而不是 .session-window 的默认尺寸）。
      this.layer.classList.add('is-resizing');

      this._prepareOpeningGeometry();
      void this.windowEl.offsetWidth;

      this.layer.classList.remove('is-resizing');
      void this.windowEl.offsetWidth;

      this.layer.setAttribute('aria-hidden', 'false');
      this.layer.classList.add('is-active');

      this.shell.classList.add('is-session-open');
      setInert(this.page, true);
      setInert(this.siteHeader, true);
      setInert(this.windowEl, true);
      sourceEl.style.visibility = 'hidden';

      // 与 .hero 的推移动画在同一次样式更新中启动：
      // width / height 使用同一条 780ms 缓动，中心由 left/top 与 translate 锁定。
      this.windowEl.style.width = this.geometry.targetW + 'px';
      this.windowEl.style.height = this.geometry.targetH + 'px';
      this.windowEl.style.borderRadius = FINAL_RADIUS;

      var token = this.transitionToken;
      var self = this;

      this._waitForGeometry(this._durationMs()).then(function () {
        if (self.transitionToken !== token || self.state !== 'opening') return;

        self.state = 'open';
        self.layer.classList.add('is-ready');
        setInert(self.windowEl, false);
        self._autoGrow();

        if (self._pendingRefit) {
          self._pendingRefit = false;
          self._fitOpenWindow();
        }

        // 桌面端直接聚焦输入框；触屏设备只让窗口接管焦点，避免自动顶起键盘。
        if (self.coarsePointerQuery && self.coarsePointerQuery.matches) {
          self.windowEl.focus({ preventScroll: true });
        } else {
          self.input.focus({ preventScroll: true });
        }
      });

      return true;
    }

    close() {
      if (this.state !== 'open') return false;

      this.state = 'closing';
      this.transitionToken++;
      this._cancelGeneration();
      this.isGenerating = false;
      setInert(this.windowEl, true);

      this.layer.classList.remove('is-ready');
      this.layer.classList.remove('is-resizing');
      this.layer.classList.add('is-collapsing');

      // 根据当前视口重新取原卡片位置，窗口仍以原卡片中心为锚点收拢。
      var g = this._measure();
      this.geometry = g;
      this.windowEl.style.left = g.cx + 'px';
      this.windowEl.style.top = g.cy + 'px';
      this.windowEl.style.width = g.sourceW + 'px';
      this.windowEl.style.height = g.sourceH + 'px';
      this.windowEl.style.borderRadius = START_RADIUS;

      this.shell.classList.remove('is-session-open');

      var token = this.transitionToken;
      var self = this;
      this._waitForGeometry(this._durationMs()).then(function () {
        if (self.transitionToken !== token || self.state !== 'closing') return;

        self.layer.classList.remove('is-active', 'is-collapsing', 'is-resizing');
        self.layer.setAttribute('aria-hidden', 'true');
        self.shell.style.removeProperty('--hero-push');

        if (self.sourceEl) self.sourceEl.style.visibility = '';
        setInert(self.page, false);
        setInert(self.siteHeader, false);
        document.title = self._pageTitle;

        self._cancelGeneration();
        self.isGenerating = false;
        self.windowEl.dataset.busy = 'false';
        self.form.setAttribute('aria-busy', 'false');
        self.stateLabel.textContent = self._idleStateLabel();
        self.hintEl.textContent = self._idleHint;

        var focusTarget = self.returnFocusEl;
        self.scenario = null;
        self.sourceEl = null;
        self.returnFocusEl = null;
        self.state = 'closed';

        if (focusTarget && document.contains(focusTarget)) {
          try { focusTarget.focus({ preventScroll: true }); } catch (err) {}
        }
      });

      return true;
    }

    _populateScenario(scenario) {
      this.numberEl.textContent = '场景 ' + scenario.number;
      this.categoryEl.textContent = scenario.category;
      this.titleEl.textContent = scenario.title;
      this.titleEnEl.textContent = scenario.titleZh;
      this.input.placeholder = '说说你的想法…';
      this.input.setAttribute('aria-label', '以' + scenario.userRole + '的身份输入消息');
      document.title = scenario.title + ' · 场景模拟 — Legal AI';
    }

    _serviceIsReal() {
      return !!(this.service && this.service.isSimulated === false);
    }

    _serviceName() {
      if (this.service && this.service.displayName) return this.service.displayName;
      return this._serviceIsReal() ? 'AI' : '本地模拟';
    }

    _idleStateLabel() {
      if (this.ended) return this.outcome === 'success' ? '模拟完成' : '模拟结束';
      return this._serviceIsReal() ? 'AI 已连接' : '本地模拟';
    }

    _syncServiceMeta() {
      var real = this._serviceIsReal();
      var name = this._serviceName();
      if (this.modeLabel) {
        this.modeLabel.textContent = real ? name + ' 实时回复' : '前端模拟回复';
      }
      if (this.statusEl) {
        this.statusEl.title = real
          ? '已连接 ' + name + '，回复由 AI 实时生成，仅供学习参考'
          : '当前为前端本地模拟，未连接真实 AI';
      }
      this.stateLabel.textContent = this._idleStateLabel();
    }

    /* =================================================================
     * 几何：中心固定、宽高分别自适应
     * =============================================================== */
    _durationMs() {
      return this.motionQuery && this.motionQuery.matches ? 1 : OPEN_DURATION_MS;
    }

    _viewport() {
      var vv = global.visualViewport;
      var width = document.documentElement.clientWidth || global.innerWidth;
      var height = global.innerHeight;
      var top = 0;
      if (vv && vv.height) {
        height = Math.min(height, vv.height);
        top = Math.max(0, vv.offsetTop || 0);
      }
      return { width: width, height: height, top: top, bottom: top + height };
    }

    _measure() {
      var rect = this.sourceEl.getBoundingClientRect();
      var vp = this._viewport();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      var compact = vp.width <= 720 || vp.height <= 520;

      // 四周留白：桌面保留背景空间，小屏只留很窄的安全边。
      var gapX = compact ? 10 : clamp(vp.width * 0.035, 24, 52);
      // 桌面端底部至少保留一段呼吸空间；因窗口中心锁定在原卡片中心，
      // 下方留白通常小于上方，这里用略大一点的基准让四周都留有背景。
      var gapY = compact ? 8 : clamp(vp.height * 0.04, 24, 44);

      var maxW = Math.max(120, vp.width - gapX * 2);
      var preferredW = compact
        ? maxW
        : Math.min(Math.max(1200, vp.width * 0.76), 1360, maxW);
      var preferredH = Math.min(compact ? 720 : 760, vp.height - gapY * 2);

      // 最终窗口中心必须与原卡片中心一致；按上、下可用空间取较小值。
      var roomH = Math.min(
        2 * (cy - (vp.top + gapY)),
        2 * ((vp.bottom - gapY) - cy)
      );

      var targetH = Math.min(preferredH, roomH);

      // 极端矮窗口的兜底：尽量压缩上下留白，保证窗口不溢出可视区。
      if (targetH < rect.height + 2) {
        var tightGap = 3;
        var tightRoom = Math.min(
          2 * (cy - (vp.top + tightGap)),
          2 * ((vp.bottom - tightGap) - cy)
        );
        targetH = Math.max(120, Math.min(preferredH, tightRoom));
      }

      return {
        cx: cx,
        cy: cy,
        sourceW: Math.max(1, Math.round(rect.width)),
        sourceH: Math.max(1, Math.round(rect.height)),
        targetW: Math.max(120, Math.round(Math.min(preferredW, maxW))),
        targetH: Math.max(120, Math.round(targetH)),
        viewportW: vp.width,
        viewportH: vp.height,
      };
    }

    _prepareOpeningGeometry() {
      var g = this._measure();
      this.geometry = g;

      // 原页面标题区是一个绝对定位层，不能拿整个 .hero 盒子的底边作为
      // 被推走的距离。这里取实际可见文案（标题各行；引导语在淡入时一并计入）
      // 的最大底边，确保动画结束时文字整体越过视口上方。
      // --hero-push 写在 .hero 上会被父级 .page 的 --page-scale 缩放，
      // 所以先换算回设计稿坐标，避免大屏/小屏上的位移比例失真。
      var maxBottom = 0;
      var lines = this.hero.querySelectorAll('.line');
      for (var i = 0; i < lines.length; i++) {
        var lineStyle = global.getComputedStyle(lines[i]);
        if (parseFloat(lineStyle.opacity) < 0.05) continue;
        maxBottom = Math.max(maxBottom, lines[i].getBoundingClientRect().bottom);
      }
      var steps = this.hero.querySelector('.steps');
      if (steps && parseFloat(global.getComputedStyle(steps).opacity) > 0.05) {
        var stepEls = steps.querySelectorAll('.step');
        for (var j = 0; j < stepEls.length; j++) {
          maxBottom = Math.max(maxBottom, stepEls[j].getBoundingClientRect().bottom);
        }
      }

      var heroRect = this.hero.getBoundingClientRect();
      var heroLayoutWidth = this.hero.offsetWidth || heroRect.width || 1;
      var pageScale = heroRect.width / heroLayoutWidth || 1;
      var push = Math.ceil((maxBottom + 28) / pageScale);
      this.shell.style.setProperty('--hero-push', '-' + push + 'px');

      this.windowEl.style.left = g.cx + 'px';
      this.windowEl.style.top = g.cy + 'px';
      this.windowEl.style.width = g.sourceW + 'px';
      this.windowEl.style.height = g.sourceH + 'px';
      this.windowEl.style.borderRadius = START_RADIUS;
    }

    _waitForGeometry(ms) {
      var self = this;
      return new Promise(function (resolve) {
        var done = false;
        var timer = null;

        function finish() {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          self.windowEl.removeEventListener('transitionend', onEnd);
          resolve();
        }

        function onEnd(event) {
          if (event.target !== self.windowEl) return;
          if (event.propertyName === 'width' || event.propertyName === 'height') finish();
        }

        self.windowEl.addEventListener('transitionend', onEnd);
        timer = setTimeout(finish, ms + 120);
      });
    }

    _queueRefit() {
      if (this.state === 'opening') {
        this._pendingRefit = true;
        return;
      }
      if (this.state !== 'open') return;
      var self = this;
      if (this._refitRaf) return;
      this._refitRaf = requestAnimationFrame(function () {
        self._refitRaf = null;
        self._fitOpenWindow();
      });
    }

    _fitOpenWindow() {
      if (this.state !== 'open' || !this.sourceEl) return;
      var g = this._measure();
      this.geometry = g;
      this.layer.classList.add('is-resizing');
      this.windowEl.style.left = g.cx + 'px';
      this.windowEl.style.top = g.cy + 'px';
      this.windowEl.style.width = g.targetW + 'px';
      this.windowEl.style.height = g.targetH + 'px';
      this._autoGrow();
      var self = this;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (self.state === 'open') self.layer.classList.remove('is-resizing');
        });
      });
    }

    /* =================================================================
     * 消息渲染
     * =============================================================== */
    _resetConversation() {
      this._cancelGeneration();
      this.isGenerating = false;
      this.messages = [];
      this.messageSeq = 0;

      /* 新一轮模拟：清掉上一轮的结束 / 提示 / 教练状态 */
      this.ended = false;
      this.outcome = '';
      this._lastCoach = null;
      this._helping = false;
      this._coachSeq++;
      this._hideTip();
      if (this.helpButton) this.helpButton.classList.remove('is-busy');
      this.windowEl.classList.remove('is-ended');
      this.input.disabled = false;
      this.input.placeholder = '说说你的想法…';

      var old = this.threadEl.querySelectorAll('.message');
      for (var i = 0; i < old.length; i++) old[i].remove();

      var greeting = this.service.getGreeting(this.scenario);
      this._appendMessage('assistant', greeting, { opening: true });
      this.messages.push({ role: 'assistant', content: greeting });

      this.input.value = '';
      this._setGenerating(false);
      // 窗口尚未完成布局，此时不测量 scrollHeight；回到 CSS 的单行高度，
      // 待展开完成后再由 _autoGrow() 根据最终宽度精确计算。
      this.input.style.height = '';
      this.input.style.overflowY = 'hidden';
      this._updateComposer();
      this.messagesEl.scrollTop = 0;
    }

    _createMessage(role) {
      var article = makeEl('article', 'message message--' + role);
      var id = 'session-message-' + (++this.messageSeq);
      article.dataset.messageId = id;

      var avatar = makeEl('div', 'message-avatar');
      avatar.setAttribute('aria-hidden', 'true');
      if (role === 'assistant') avatar.innerHTML = ASSISTANT_ICON;
      else avatar.textContent = '你';

      var body = makeEl('div', 'message-body');
      var meta = makeEl('div', 'message-meta');
      meta.textContent = role === 'assistant'
        ? '模拟对方 · ' + this.scenario.aiRole
        : '你 · ' + this.scenario.userRole;

      var bubble = makeEl('div', 'message-bubble');
      bubble.setAttribute('dir', 'auto');

      body.append(meta, bubble);
      article.append(avatar, body);
      this.threadEl.append(article);

      return { article: article, body: body, bubble: bubble };
    }

    _appendMessage(role, text, opts) {
      opts = opts || {};
      var view = this._createMessage(role);
      if (opts.opening) view.article.dataset.opening = 'true';
      view.bubble.textContent = String(text == null ? '' : text);
      return view;
    }

    _appendPending() {
      var view = this._createMessage('assistant');
      view.article.classList.add('is-pending');

      var bubble = view.bubble;
      bubble.classList.add('message-bubble--thinking');
      bubble.setAttribute('role', 'status');
      bubble.setAttribute('aria-label', '模拟对方正在组织回复');

      var dots = makeEl('span', 'thinking-dots');
      dots.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 3; i++) dots.append(makeEl('i'));

      var label = makeEl('span', 'thinking-label');
      label.textContent = '正在组织回应…';

      bubble.append(dots, label);
      this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
      return view;
    }

    _send() {
      if (this.state !== 'open' || this.isGenerating || this.ended) return;

      var text = this.input.value.trim();
      if (!text) return;

      var runId = ++this.runId;
      var controller = new AbortController();
      this.abortController = controller;

      this.input.value = '';
      this._autoGrow();
      this._updateComposer();

      this._appendMessage('user', text);
      this.messages.push({ role: 'user', content: text });
      this._scrollToLatest(true);

      var pendingView = this._appendPending();
      this._setGenerating(true);

      var requestMessages = this.messages.map(function (message) {
        return { role: message.role, content: message.content };
      });
      var self = this;
      var streamed = false;
      var onDelta = function (delta) {
        if (runId !== self.runId || controller.signal.aborted) return;
        if (typeof delta !== 'string' || !delta) return;
        if (!streamed) {
          streamed = true;
          self._prepareReplyBubble(pendingView);
        }
        pendingView.bubble.append(document.createTextNode(delta));
        self.messagesEl.scrollTop = self.messagesEl.scrollHeight;
      };

      Promise.resolve()
        .then(function () {
          return self.service.sendMessage({
            scenarioId: self.scenario.id,
            messages: requestMessages,
            signal: controller.signal,
            onDelta: onDelta,
          });
        })
        .then(function (reply) {
          if (runId !== self.runId || controller.signal.aborted) return;
          var content = reply && typeof reply.content === 'string' ? reply.content : '';
          if (!content) throw new Error('会话服务返回了空内容');

          if (streamed) {
            // 真实 AI 已通过 onDelta 逐步显示，这里用最终文本做一次对齐。
            pendingView.bubble.textContent = content;
            self._finishReplyBubble(pendingView);
            self.messages.push({ role: 'assistant', content: content });
            self.messagesEl.scrollTop = self.messagesEl.scrollHeight;
            self._requestCoach(runId);
            return;
          }

          return self._revealReply(pendingView, content, controller.signal).then(function () {
            if (runId !== self.runId) return;
            self.messages.push({ role: 'assistant', content: content });
            self._requestCoach(runId);
          });
        })
        .catch(function (error) {
          if (runId !== self.runId || isAbortError(error)) return;
          self._showReplyError(pendingView, error);
        })
        .then(function () {
          if (runId !== self.runId) return;
          self.abortController = null;
          self._setGenerating(false);
          self._scrollToLatest(false);
        });
    }

    _revealReply(view, text, signal) {
      var self = this;
      var bubble = view.bubble;
      var chars = Array.from(text);

      this._prepareReplyBubble(view);

      if (!chars.length) bubble.textContent = '（本次模拟没有生成内容）';

      return chars.reduce(function (chain, ch, index) {
        return chain.then(function () {
          if (signal.aborted) throw abortError();
          if (index === 0) self.messagesEl.scrollTop = self.messagesEl.scrollHeight;
          bubble.append(document.createTextNode(ch));
          self.messagesEl.scrollTop = self.messagesEl.scrollHeight;
          return self._delay(self._typingDelay(ch), signal);
        });
      }, Promise.resolve()).then(function () {
        if (signal.aborted) throw abortError();
        self._finishReplyBubble(view);
        self.messagesEl.scrollTop = self.messagesEl.scrollHeight;
      });
    }

    _prepareReplyBubble(view) {
      var bubble = view.bubble;
      bubble.classList.remove('message-bubble--thinking');
      bubble.removeAttribute('role');
      bubble.removeAttribute('aria-label');
      bubble.removeAttribute('aria-busy');
      bubble.textContent = '';
      bubble.classList.add('is-typing');
      view.article.classList.remove('is-pending');
      view.article.setAttribute('aria-busy', 'true');
      bubble.setAttribute('aria-busy', 'true');
    }

    _finishReplyBubble(view) {
      view.bubble.classList.remove('is-typing');
      view.bubble.removeAttribute('aria-busy');
      view.article.removeAttribute('aria-busy');
      view.article.classList.remove('is-pending', 'message--error');
    }

    _typingDelay(ch) {
      if (ch === '\n') return 70;
      if ('。！？!?'.indexOf(ch) !== -1) return 118;
      if ('，、；：,;:'.indexOf(ch) !== -1) return 36;
      if ('…—'.indexOf(ch) !== -1) return 64;
      return 14;
    }

    _delay(ms, signal) {
      return new Promise(function (resolve, reject) {
        if (signal && signal.aborted) {
          reject(abortError());
          return;
        }

        var timer = null;
        function cleanup() {
          if (signal) signal.removeEventListener('abort', onAbort);
        }
        function onAbort() {
          clearTimeout(timer);
          cleanup();
          reject(abortError());
        }

        timer = setTimeout(function () {
          cleanup();
          resolve();
        }, ms);
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
      });
    }

    _showReplyError(view, error) {
      var bubble = view.bubble;
      view.article.classList.remove('is-pending');
      view.article.classList.add('message--error');
      view.article.removeAttribute('aria-busy');
      bubble.classList.remove('message-bubble--thinking', 'is-typing');
      bubble.removeAttribute('role');
      bubble.removeAttribute('aria-label');
      bubble.removeAttribute('aria-busy');
      var fallback = this._serviceIsReal()
        ? 'AI 回复暂时没有生成成功，请稍后再试。'
        : '模拟回复暂时没有生成成功，请稍后再试。';
      bubble.textContent = error && error.userFacing && error.message ? error.message : fallback;
      this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    }

    /* =================================================================
     * AI 教练：阶段判断 / 僵局提示 / AI来帮帮 / 结束语
     * =============================================================== */
    _requestCoach(runId) {
      if (this.ended || !this.service || typeof this.service.getCoach !== 'function') return;
      var self = this;
      var seq = ++this._coachSeq;
      var snapshot = this.messages.map(function (m) {
        return { role: m.role, content: m.content };
      });
      Promise.resolve()
        .then(function () {
          return self.service.getCoach({ scenarioId: self.scenario.id, messages: snapshot });
        })
        .then(function (result) {
          if (runId !== self.runId || seq !== self._coachSeq || self.ended) return;
          if (!result || typeof result !== 'object') return;
          self._lastCoach = result;
          if (result.stage === 'stuck' && result.hint) self._showTip(result.hint);
          if (result.stage === 'success' || result.stage === 'incomplete') {
            var userTurns = self.messages.filter(function (m) { return m.role === 'user'; }).length;
            if (userTurns >= 3) self._finishSession(result.stage, result.closing);
          }
        })
        .catch(function () { /* 教练调用失败不影响正常对话 */ });
    }

    _showTip(text) {
      if (!this.tipEl) return;
      var str = String(text == null ? '' : text).trim();
      if (!str) return;
      this.tipEl.textContent = '提示 · ' + str;
      this.tipEl.classList.add('is-visible');
      var self = this;
      clearTimeout(this._tipTimer);
      this._tipTimer = setTimeout(function () { self._hideTip(); }, 9000);
    }

    _hideTip() {
      clearTimeout(this._tipTimer);
      if (this.tipEl) this.tipEl.classList.remove('is-visible');
    }

    _finishSession(stage, closing) {
      if (this.ended) return;
      this.ended = true;
      this.outcome = stage === 'success' ? 'success' : 'incomplete';
      this.windowEl.classList.add('is-ended');
      this.input.disabled = true;
      this.input.placeholder = '本场模拟已结束 · 可返回场景详情再练一次';
      this.stateLabel.textContent = this._idleStateLabel();
      this.hintEl.textContent = stage === 'success'
        ? '做得不错！可返回场景详情，重新开始其他场景'
        : '本轮模拟结束 · 可返回场景详情再练一次';
      var text = typeof closing === 'string' ? closing.trim() : '';
      if (text) {
        var view = this._appendMessage('assistant', text);
        view.article.classList.add('message--closing');
        this.messages.push({ role: 'assistant', content: text });
        this._scrollToLatest(true);
      }
      this._updateComposer();
    }

    _helpMe() {
      if (this.state !== 'open' || this.isGenerating || this.ended || this._helping) return;
      if (!this.service || typeof this.service.getCoach !== 'function') return;
      var self = this;
      var baseRun = this.runId;
      this._helping = true;
      this._coachSeq++;
      this._hideTip();
      this._updateComposer();
      var snapshot = this.messages.map(function (m) {
        return { role: m.role, content: m.content };
      });
      Promise.resolve()
        .then(function () {
          return self.service.getCoach({ scenarioId: self.scenario.id, messages: snapshot });
        })
        .then(function (result) {
          if (baseRun !== self.runId || self.state !== 'open') return;
          self._helping = false;
          self._lastCoach = result || null;
          if (result && result.stage === 'stuck' && result.hint) self._showTip(result.hint);
          var suggestion = result && typeof result.suggestion === 'string' ? result.suggestion.trim() : '';
          if (!suggestion) {
            self._updateComposer();
            self._showTip('这一刻没有合适的示范回答，试着把想法说得再具体一些。');
            return;
          }
          self.input.value = suggestion;
          self._autoGrow();
          self._updateComposer();
          self._send();
        })
        .catch(function () {
          if (baseRun !== self.runId) return;
          self._helping = false;
          self._updateComposer();
          self._showTip('AI来帮帮暂时没接通，请稍后再试。');
        });
    }

    _cancelGeneration() {
      this.runId++;
      if (this.abortController) {
        try { this.abortController.abort(); } catch (err) {}
        this.abortController = null;
      }
    }

    /* =================================================================
     * 输入区状态
     * =============================================================== */
    _setGenerating(active) {
      var real = this._serviceIsReal();
      this.isGenerating = !!active;
      this.windowEl.dataset.busy = active ? 'true' : 'false';
      this.form.setAttribute('aria-busy', active ? 'true' : 'false');
      this.stateLabel.textContent = active ? '正在生成…' : this._idleStateLabel();
      this.hintEl.textContent = active
        ? (real ? 'AI 正在回复，请稍候…' : '正在生成模拟回复，请稍候…')
        : this._idleHint;
      var busyLabel = real ? 'AI 正在回复' : '正在生成模拟回复';
      this.sendButton.setAttribute('aria-label', active ? busyLabel : '发送消息');
      this.sendButton.title = active ? busyLabel : '发送消息';
      this._updateComposer();
    }

    _updateComposer() {
      var hasText = this.input.value.trim().length > 0;
      this.sendButton.disabled = this.isGenerating || this.ended || !hasText;
      if (this.helpButton) {
        this.helpButton.disabled = this.isGenerating || this.ended || this._helping;
        this.helpButton.setAttribute('aria-busy', this._helping ? 'true' : 'false');
      }
    }

    _autoGrow() {
      var input = this.input;
      input.style.height = 'auto';
      var computed = global.getComputedStyle(input);
      var maxHeight = parseFloat(computed.maxHeight) || 132;
      var wanted = Math.max(28, input.scrollHeight);
      var nextHeight = Math.min(wanted, maxHeight);
      input.style.height = nextHeight + 'px';
      input.style.overflowY = wanted > maxHeight + 1 ? 'auto' : 'hidden';
    }

    _scrollToLatest(smooth) {
      var self = this;
      requestAnimationFrame(function () {
        var top = self.messagesEl.scrollHeight;
        var reduce = self.motionQuery && self.motionQuery.matches;
        if (smooth && !reduce) {
          self.messagesEl.scrollTo({ top: top, behavior: 'smooth' });
        } else {
          self.messagesEl.scrollTop = top;
        }
      });
    }
  }

  global.SessionChat = SessionChat;
})(window);
