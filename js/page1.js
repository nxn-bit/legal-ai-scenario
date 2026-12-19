/* =====================================================================
 * page1.js — 页面一装配：卡牌堆、进度指示、沉浸式聊天入口、深链接
 * ===================================================================== */
(function (global) {
  'use strict';

  /* 整页 1600×900 设计稿坐标系按窗口等比缩放（--page-scale） */
  function fitPage() {
    var wrap = document.querySelector('.page-wrap');
    if (!wrap) return;
    var s = Math.min(wrap.clientWidth / 1600, wrap.clientHeight / 844);
    document.documentElement.style.setProperty('--page-scale', String(s));
    centerDeck();
  }

  /* 让整组场景卡牌严格垂直居中：视口上下留白相等。
   * 卡牌由 transform 居中在「舞台中心 - 20 设计像素」处，
   * 因此按实际缩放把自然中心到视口中线的差值换算回设计稿像素，
   * 再用 --card-lift 微调。聊天窗锚定原卡片中心，也就自动上下等距。 */
  function centerDeck() {
    var stage = document.querySelector('.deck-stage');
    var page = document.querySelector('.page');
    if (!stage || !page) return;

    var pageRect = page.getBoundingClientRect();
    var scale = page.offsetWidth > 0 ? pageRect.width / page.offsetWidth : 1;
    if (!isFinite(scale) || scale <= 0) scale = 1;

    var stageRect = stage.getBoundingClientRect();
    var naturalCenter = stageRect.top + stageRect.height / 2 - 20 * scale;

    var vv = global.visualViewport;
    var viewTop = 0;
    var viewHeight = global.innerHeight;
    if (vv && vv.height) {
      viewTop = Math.max(0, vv.offsetTop || 0);
      viewHeight = Math.min(viewHeight, vv.height);
    }
    var viewportCenter = viewTop + viewHeight / 2;
    var lift = (naturalCenter - viewportCenter) / scale;

    stage.style.setProperty('--card-lift', lift.toFixed(2) + 'px');
  }

  /* 「扮演一个角色」的纵向位置：对齐卡片中线（卡片 top: calc(50% - 20px)） */
  function syncStepPos() {
    var ds = document.querySelector('.deck-stage');
    if (!ds) return;
    var y = ds.offsetTop + ds.offsetHeight / 2 - 20;
    document.documentElement.style.setProperty('--step2-top', y + 'px');
  }

  function init() {
    var deckEl = document.getElementById('deck');
    if (!deckEl || !global.SCENARIOS || !global.CardDeck) return;

    var progressFill = document.querySelector('.deck-progress .bar i');
    var progressLabel = document.querySelector('.deck-progress .label');

    var params = new URLSearchParams(global.location.search);
    var requested = params.get('id') !== null ? global.getScenarioById(params.get('id')) : null;
    var autoOpen = !!requested && params.get('open') === 'simulation';

    var deck = new global.CardDeck(deckEl, global.SCENARIOS);

    deck.onProgress = function (index, total, number) {
      if (progressFill) {
        progressFill.style.transform = 'scaleX(' + ((index + 1) / total) + ')';
      }
      if (progressLabel) {
        progressLabel.textContent = number + ' / ' + String(total).padStart(2, '0');
      }
    };

    var session = null;
    if (global.SessionChat && global.SimulationService) {
      try {
        var aiInfo = global.__AI_SERVER__;
        var service = null;
        // 由本地后端动态下发的 ai-config.js 决定是否启用真实 AI。
        // 静态打开页面、或后端尚未配置 Key 时，自动回退到本地模拟回复。
        if (aiInfo && aiInfo.enabled && aiInfo.configured &&
            global.AiSimulationService && typeof global.AiSimulationService.createService === 'function') {
          service = global.AiSimulationService.createService({
            displayName: aiInfo.displayName || 'DeepSeek',
            model: aiInfo.model || '',
          });
        }
        if (!service) service = global.SimulationService.createMockService();
        session = new global.SessionChat({ service: service });
        global.scenarioSession = session;
      } catch (err) {
        if (global.console && console.error) console.error(err);
        session = null;
      }
    }

    if (session) {
      // 「进入场景」不跳页：原详情卡片直接作为展开起点，同一页面进入聊天。
      deck.onStart = function (id) {
        var scenario = global.getScenarioById(id);
        if (scenario && deck.currentCardEl) {
          session.open(scenario, deck.currentCardEl);
        }
      };

      // 兼容旧入口 / 刷新：?id=0&open=simulation 直接展开对应场景的聊天窗口。
      if (requested && autoOpen) {
        deck.focusScenario(requested.id);
        requestAnimationFrame(function () {
          if (deck.currentCardEl) session.open(requested, deck.currentCardEl);
        });
      }
    } else {
      // 脚本未完整加载时的降级入口，保持原有跳转可用。
      deck.onStart = function (id) {
        global.location.href = 'ai-scenario-simulation.html?id=' + id;
      };
    }

    fitPage();
    syncStepPos();
    global.addEventListener('resize', function () {
      fitPage();
      syncStepPos();
    });
    global.addEventListener('load', function () {
      fitPage();
      syncStepPos();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
