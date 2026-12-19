/* =====================================================================
 * lightfield.js — Deep Ocean · 三层鼠标光影
 *   1) 鼠标跟随环境光（lerp 0.08，慢，有惯性）
 *   2) 局部聚光（lerp 0.16，稍快）
 *   3) 中央玻璃卡片边缘高光（随指针位置 & 距离，离开后渐隐）
 * 只有一个 rAF 循环；不再变化时自动停止；触屏 / reduced-motion 不启用。
 * ===================================================================== */
(function () {
  'use strict';

  var cursorEl = document.getElementById('lfCursor');
  var spotEl = document.getElementById('lfSpot');
  if (!cursorEl || !spotEl) return;

  if (window.matchMedia) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
  }

  var tx = window.innerWidth / 2, ty = window.innerHeight / 2; // 指针目标点
  var ax = tx, ay = ty;      // 第一层：环境光当前位置
  var sx = tx, sy = ty;      // 第二层：局部聚光当前位置
  var aOp = 0, aOpT = 0;     // 环境光透明度
  var sOp = 0, sOpT = 0;     // 聚光透明度
  var rafId = 0;
  var started = false;

  /* ---- 第三层：卡片边缘高光状态 ---- */
  var specEl = null, specA = -1, specX = 50, specY = 50;

  function frontCard() {
    var deck = document.getElementById('deck');
    if (!deck) return null;
    var best = null, bestZ = -1;
    for (var i = 0; i < deck.children.length; i++) {
      var el = deck.children[i];
      if (!el.classList || !el.classList.contains('card')) continue;
      var z = parseInt(el.style.zIndex, 10);
      if (!isNaN(z) && z > bestZ) { bestZ = z; best = el; }
    }
    return best || deck.querySelector('.card');
  }

  function setSpecEl(el) {
    if (specEl === el) return;
    if (specEl) specEl.style.setProperty('--spec', '0');
    specEl = el;
    specA = -1;
    specX = 50;
    specY = 50;
  }

  /* 每帧调用；返回 true 表示高光还在变化（需要继续 rAF） */
  function updateSpec() {
    var el = frontCard();
    setSpecEl(el);
    if (!el) return false;

    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;

    var u = (tx - r.left) / r.width;
    var v = (ty - r.top) / r.height;
    var inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    var px, py;

    if (inside) {
      /* 把高光点投影到最近的一条边 —— 让高光主要出现在卡片边缘 */
      var dl = u, dr = 1 - u, dt = v, db = 1 - v;
      var m = Math.min(dl, dr, dt, db);
      if (m === dl) { px = 0; py = v * 100; }
      else if (m === dr) { px = 100; py = v * 100; }
      else if (m === dt) { px = u * 100; py = 0; }
      else { px = u * 100; py = 100; }
    } else {
      px = Math.max(0, Math.min(1, u)) * 100;
      py = Math.max(0, Math.min(1, v)) * 100;
    }

    var ox = Math.max(r.left - tx, 0, tx - r.right);
    var oy = Math.max(r.top - ty, 0, ty - r.bottom);
    var dist = Math.sqrt(ox * ox + oy * oy);
    var a = inside ? 1 : Math.max(0, 1 - dist / 240);

    var changed = Math.abs(a - specA) > 0.004 ||
                  Math.abs(px - specX) > 0.15 ||
                  Math.abs(py - specY) > 0.15;
    specA = a;
    specX = px;
    specY = py;

    el.style.setProperty('--hx', px.toFixed(1) + '%');
    el.style.setProperty('--hy', py.toFixed(1) + '%');
    el.style.setProperty('--spec', a.toFixed(3));
    return changed;
  }

  function tick() {
    rafId = 0;
    var busy = false;

    /* 第一层：慢一点的环境光，有惯性 */
    var dx = tx - ax, dy = ty - ay;
    if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
      ax += dx * 0.08;
      ay += dy * 0.08;
      busy = true;
    } else { ax = tx; ay = ty; }

    /* 第二层：稍快一点的局部聚光 */
    var ex = tx - sx, ey = ty - sy;
    if (Math.abs(ex) > 0.08 || Math.abs(ey) > 0.08) {
      sx += ex * 0.16;
      sy += ey * 0.16;
      busy = true;
    } else { sx = tx; sy = ty; }

    if (Math.abs(aOpT - aOp) > 0.004) { aOp += (aOpT - aOp) * 0.08; busy = true; } else aOp = aOpT;
    if (Math.abs(sOpT - sOp) > 0.004) { sOp += (sOpT - sOp) * 0.10; busy = true; } else sOp = sOpT;

    cursorEl.style.transform = 'translate3d(' + ax.toFixed(1) + 'px,' + ay.toFixed(1) + 'px,0)';
    spotEl.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0)';
    cursorEl.style.opacity = aOp.toFixed(3);
    spotEl.style.opacity = sOp.toFixed(3);

    if (updateSpec()) busy = true;

    if (busy) rafId = requestAnimationFrame(tick);
  }

  function kick() { if (!rafId) rafId = requestAnimationFrame(tick); }

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    tx = e.clientX;
    ty = e.clientY;
    if (!started) {
      started = true;
      ax = sx = tx;
      ay = sy = ty;
    }
    aOpT = 1;
    sOpT = 1;
    kick();
  }, { passive: true });

  function hide() { aOpT = 0; sOpT = 0; kick(); }
  document.addEventListener('mouseleave', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('resize', kick);

  /* 卡片展开 / 切换等过渡结束后，让高光位置重新贴合新的矩形 */
  var deck = document.getElementById('deck');
  if (deck) {
    deck.addEventListener('transitionend', kick, true);
    deck.addEventListener('animationend', kick, true);
  }
})();
