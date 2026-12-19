/* =====================================================================
 * spring.js — 轻量弹簧动画引擎
 * 基于阻尼弹簧物理模型，配合 requestAnimationFrame 驱动。
 * 用于卡牌的位移、旋转、缩放、透明度等所有过渡动画，
 * 以获得自然的弹性、惯性和缓冲效果。
 * ===================================================================== */
(function (global) {
  'use strict';

  /**
   * 一维弹簧。
   * 物理模型：加速度 = (-stiffness * (value - target) - damping * velocity) / mass
   */
  class Spring {
    constructor(value, opts) {
      opts = opts || {};
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.stiffness = opts.stiffness || 260;
      this.damping = opts.damping || 32;
      this.mass = opts.mass || 1;
      this.snap = (typeof opts.snap === 'number') ? opts.snap : 0.5; // 静止吸附阈值（可按属性调细）
      this.system = null; // 所属弹簧系统，用于 set 时自动唤醒循环
    }

    /** 设置目标值；instant=true 时立即吸附，不做动画 */
    set(target, instant) {
      if (instant) {
        this.value = target;
        this.target = target;
        this.velocity = 0;
      } else {
        this.target = target;
        if (this.system) this.system.wake();
      }
    }

    /** 前进一步（半隐式欧拉积分） */
    step(dt) {
      const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      const accel = force / this.mass;
      this.velocity += accel * dt;
      this.value += this.velocity * dt;
      // 静止吸附：位置差/速度达到视觉不可见程度即视为到位，避免尾段过久
      if (Math.abs(this.value - this.target) < this.snap && Math.abs(this.velocity) < 8) {
        this.value = this.target;
        this.velocity = 0;
      }
    }

    get resting() {
      return Math.abs(this.value - this.target) < this.snap && Math.abs(this.velocity) < 8;
    }
  }

  /**
   * 弹簧系统：统一调度所有弹簧，只维持一个 rAF 循环。
   * onFrame 每帧回调一次（用于把弹簧值写入 DOM）。
   * onSettle 当所有弹簧都静止时回调一次。
   */
  class SpringSystem {
    constructor() {
      this._springs = new Set();
      this._running = false;
      this._last = 0;
      this._tick = this._tick.bind(this);
      this.onFrame = null;
      this.onSettle = null;
    }

    add(s) {
      this._springs.add(s);
      s.system = this;
      this._ensureRunning();
    }

    remove(s) {
      this._springs.delete(s);
      s.system = null;
    }

    /** 手动唤醒循环（spring 目标变化时会被自动调用） */
    wake() {
      this._ensureRunning();
    }

    _ensureRunning() {
      if (!this._running) {
        this._running = true;
        this._last = performance.now();
        requestAnimationFrame(this._tick);
      }
    }

    _tick(now) {
      const dt = Math.min((now - this._last) / 1000, 1 / 30); // 限制最大步长，避免卡顿后跳变
      this._last = now;

      let anyActive = false;
      this._springs.forEach(function (s) {
        s.step(dt);
        if (!s.resting) anyActive = true;
      });

      if (this.onFrame) this.onFrame();

      if (anyActive) {
        requestAnimationFrame(this._tick);
      } else {
        this._running = false;
        if (this.onFrame) this.onFrame(); // 最后一帧确保到位
        if (this.onSettle) this.onSettle();
      }
    }
  }

  global.Spring = Spring;
  global.SpringSystem = SpringSystem;
})(window);
