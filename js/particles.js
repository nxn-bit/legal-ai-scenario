/* =====================================================================
 * particles.js — Deep Ocean · Bioluminescent Floating Particles
 * 深海呼吸微粒：Canvas 2D，单 rAF，向上漂浮 + 轻微摆动 + 独立呼吸。
 * 位于 .light-field 背景层，pointer-events:none，不影响任何交互。
 * ===================================================================== */
(function () {
  'use strict';

  var canvas = document.getElementById('lfParticles');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var TAU = Math.PI * 2;

  var W = 0, H = 0, dpr = 1;
  var particles = [];
  var rafId = 0;
  var running = false;
  var reduced = !!(mqReduce && mqReduce.matches);

  /* 用于“绕开”的区域：标题文字 / 三句气泡 / 底部提示 / 卡片主体 */
  var keepOut = [];
  var cardRect = null;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function smooth(t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }

  function measure() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    keepOut = [];
    var els = document.querySelectorAll('.hero .line, .steps .step, .deck-meta, .deck-progress');
    for (var i = 0; i < els.length; i++) {
      var r = els[i].getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        keepOut.push({ l: r.left - 4, t: r.top - 4, r: r.right + 4, b: r.bottom + 4, m: 0.12 });
      }
    }

    /* 最前面的卡片（或展开的详情）：粒子在其后方会被压暗，保持内容干净 */
    var deck = document.getElementById('deck');
    cardRect = null;
    if (deck) {
      var best = null, bestZ = -1;
      for (var j = 0; j < deck.children.length; j++) {
        var el = deck.children[j];
        if (!el.classList || !el.classList.contains('card')) continue;
        var z = parseInt(el.style.zIndex, 10);
        if (!isNaN(z) && z > bestZ) { bestZ = z; best = el; }
      }
      if (!best) best = deck.querySelector('.card');
      if (best) {
        var cr = best.getBoundingClientRect();
        if (cr.width > 1) cardRect = { l: cr.left, t: cr.top, r: cr.right, b: cr.bottom };
      }
    }
  }

  /* layer 0 远景微尘 / 1 普通漂浮 / 2 微弱发光 */
  function makeParticle(layer) {
    var p = { layer: layer };

    if (layer === 0) {          /* 远景微尘：1~2px，最暗，最慢 */
      p.r = rand(0.5, 1.0);
      p.baseA = rand(0.10, 0.22);
      p.cycle = rand(22, 28);
    } else if (layer === 1) {   /* 普通漂浮粒子：2~3px */
      p.r = rand(1.0, 1.5);
      p.baseA = rand(0.26, 0.46);
      p.cycle = rand(16, 24);
    } else {                    /* 弱发光粒子：3~4px，少量 */
      p.r = rand(1.5, 2.0);
      p.baseA = rand(0.55, 0.80);
      p.cycle = rand(14, 20);
    }

    /* 空间分布：右侧 80%，左侧 10%，中央带 10%（最密一档） */
    var u = Math.random();
    if (u < 0.80) p.x = rand(W * 0.63, W);
    else if (u < 0.90) p.x = rand(W * 0.03, W * 0.36);
    else p.x = rand(W * 0.36, W * 0.63);

    p.phase = Math.random();                    /* 生命周期的初始相位 */
    p.swayAmp = rand(5, 20);                    /* 横向摆动幅度 px */
    p.swaySpeed = rand(0.14, 0.34);             /* rad/s */
    p.swayPhase = rand(0, TAU);
    p.sway2Amp = rand(1.5, 5);
    p.sway2Speed = rand(0.05, 0.12);
    p.breathPeriod = rand(3, 6);                /* 呼吸周期 3~6s */
    p.breathPhase = rand(0, TAU);
    p.fadeSec = rand(3, 5);                     /* 淡入/淡出时间 */

    return p;
  }

  function build() {
    particles.length = 0;
    var narrow = W < 760;
    var total = narrow ? 48 : 120;
    var nGlow = Math.round(total * 0.10);
    var nFar = Math.round(total * 0.50);
    var nNormal = total - nGlow - nFar;

    for (var i = 0; i < nFar; i++) particles.push(makeParticle(0));
    for (var j = 0; j < nNormal; j++) particles.push(makeParticle(1));
    for (var k = 0; k < nGlow; k++) particles.push(makeParticle(2));
    /* 打散顺序，避免同层粒子看起来成组 */
    for (var m = particles.length - 1; m > 0; m--) {
      var n = Math.floor(Math.random() * (m + 1));
      var tmp = particles[m]; particles[m] = particles[n]; particles[n] = tmp;
    }
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var prog = ((t + p.phase * p.cycle) % p.cycle) / p.cycle;   /* 0..1 自下而上 */
      var y = (H + 26) - prog * (H + 52);
      var x = p.x
        + Math.sin(t * p.swaySpeed + p.swayPhase) * p.swayAmp
        + Math.sin(t * p.sway2Speed + p.swayPhase * 2) * p.sway2Amp;

      /* 底部淡入、顶部淡出（3~5s） */
      var fi = p.fadeSec / p.cycle;
      var env = 1;
      if (prog < fi) env = smooth(prog / fi);
      else if (prog > 1 - fi) env = 1 - smooth((prog - (1 - fi)) / fi);

      /* 独立呼吸：周期 3~6s，相位各不相同 */
      var breath = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * TAU / p.breathPeriod + p.breathPhase));

      var a = p.baseA * env * breath;

      /* 绕开文字 / 气泡 / 卡片主体：靠近这些区域时大幅压暗 */
      if (cardRect && x > cardRect.l && x < cardRect.r && y > cardRect.t && y < cardRect.b) a *= 0.18;
      for (var q = 0; q < keepOut.length; q++) {
        var ko = keepOut[q];
        if (x > ko.l && x < ko.r && y > ko.t && y < ko.b) { a *= ko.m; break; }
      }

      if (a <= 0.002) continue;

      if (p.layer === 2) {
        /* 微弱发光粒子：很小范围的柔和光晕 + 蓝白亮核 */
        var hr = p.r * 5;
        var halo = ctx.createRadialGradient(x, y, 0, x, y, hr);
        halo.addColorStop(0, 'rgba(140, 168, 255, ' + (a * 0.30).toFixed(3) + ')');
        halo.addColorStop(0.45, 'rgba(99, 115, 226, ' + (a * 0.12).toFixed(3) + ')');
        halo.addColorStop(1, 'rgba(99, 115, 226, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(x, y, hr, 0, TAU); ctx.fill();

        ctx.fillStyle = 'rgba(170, 184, 255, ' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill();
      } else if (p.layer === 1) {
        ctx.fillStyle = 'rgba(125, 145, 240, ' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(99, 115, 226, ' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill();
      }
    }
  }

  function frame(now) {
    if (!running) return;
    draw(now / 1000);
    rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduced) return;
    running = true;
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function resize() {
    stop();
    measure();
    build();
    if (reduced) draw(0);
    else start();
  }

  measure();
  build();

  if (reduced) draw(0);
  else start();

  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 160);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else if (!reduced) start();
  });

  if (mqReduce && mqReduce.addEventListener) {
    mqReduce.addEventListener('change', function () {
      reduced = mqReduce.matches;
      if (reduced) { stop(); draw(0); }
      else start();
    });
  }

  /* 卡片展开 / 收起 / 切换后，重新量一次卡片矩形（粒子避让区域） */
  var deck = document.getElementById('deck');
  if (deck) {
    deck.addEventListener('transitionend', function () { measure(); }, true);
  }
})();
