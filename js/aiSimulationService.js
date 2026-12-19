/* =====================================================================
 * aiSimulationService.js — 真实 AI 聊天服务（前端适配层）
 * ---------------------------------------------------------------------
 * 与 MockSimulationService 保持同一契约：
 *   getGreeting(scenario) → 开场白
 *   sendMessage({ scenarioId, messages, signal, onDelta }) → Promise<{role, content}>
 *
 * 与 mock 的区别：
 *   - 不保存任何 Key；请求发往同源后端 /api/chat
 *   - 后端把 DeepSeek 的流式文字转发为 data: {"delta":"..."}
 *   - 如果后端给了 onDelta，聊天界面可实时显示文字；
 *     后端没有返回流时，UI 仍会使用打字机效果展示完整回复。
 * ===================================================================== */
(function (global) {
  'use strict';

  function makeError(message, properties) {
    var error = new Error(message);
    if (properties) {
      Object.keys(properties).forEach(function (key) { error[key] = properties[key]; });
    }
    return error;
  }

  function normalizeJsonReply(data) {
    if (!data || typeof data.content !== 'string' || !data.content.trim()) {
      throw makeError('AI 没有返回有效内容，请稍后再试。', { userFacing: true });
    }
    return {
      role: 'assistant',
      content: data.content.trim(),
      simulated: false,
      model: data.model || '',
    };
  }

  class AiSimulationService {
    constructor(options) {
      options = options || {};
      this.name = 'deepseek';
      this.isSimulated = false;
      this.displayName = options.displayName || 'DeepSeek';
      this.model = options.model || '';
      this.endpoint = options.endpoint || '/api/chat';
    }

    getGreeting(scenario) {
      if (global.SimulationService && typeof global.SimulationService.getGreeting === 'function') {
        return global.SimulationService.getGreeting(scenario);
      }
      return '你好，我们现在开始这次模拟对话。';
    }

    /* AI 教练：阶段判断 / 僵局提示 / AI来帮帮的示范回答 / 结束语 */
    async getCoach(request) {
      var req = request || {};
      if (!Array.isArray(req.messages)) throw new TypeError('getCoach 需要 messages 数组');
      var response;
      try {
        response = await global.fetch('/api/coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({
            scenarioId: req.scenarioId,
            messages: req.messages.map(function (message) {
              return { role: message.role, content: message.content };
            }),
          }),
          signal: req.signal,
        });
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        throw makeError('AI 教练暂时没接通，请稍后再试。', { userFacing: true, cause: error });
      }
      if (!response.ok) {
        var message = 'AI 教练暂时没想出来，请稍后再试。';
        try {
          var errorBody = await response.json();
          if (errorBody && typeof errorBody.error === 'string' && errorBody.error) message = errorBody.error;
        } catch (ignored) {}
        throw makeError(message, { status: response.status, userFacing: true });
      }
      try {
        return await response.json();
      } catch (error) {
        throw makeError('AI 教练返回内容无法解析，请稍后再试。', { userFacing: true, cause: error });
      }
    }

    async sendMessage(request) {
      var req = request || {};
      if (!Array.isArray(req.messages)) {
        throw new TypeError('sendMessage 需要 messages 数组');
      }
      var onDelta = typeof req.onDelta === 'function' ? req.onDelta : null;

      var response;
      try {
        response = await global.fetch(this.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'text/event-stream',
          },
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({
            scenarioId: req.scenarioId,
            messages: req.messages.map(function (message) {
              return { role: message.role, content: message.content };
            }),
            stream: true,
          }),
          signal: req.signal,
        });
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        throw makeError('无法连接 AI 服务，请确认已双击 start-ai.bat 启动本地服务。', {
          userFacing: true,
          cause: error,
        });
      }

      if (!response.ok) {
        var message = 'AI 请求失败，请稍后重试。';
        try {
          var errorBody = await response.json();
          if (errorBody && typeof errorBody.error === 'string' && errorBody.error) {
            message = errorBody.error;
          }
        } catch (ignored) { /* 后端异常时使用默认提示 */ }
        throw makeError(message, { status: response.status, userFacing: true });
      }

      var contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
        return normalizeJsonReply(await response.json());
      }
      if (!response.body || typeof response.body.getReader !== 'function') {
        throw makeError('当前浏览器不支持流式回复，请换用新版 Chrome 或 Edge。', { userFacing: true });
      }

      var reader = response.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var streamedText = '';
      var finalContent = '';
      var finished = false;

      function consumeBlock(block) {
        var dataLines = block.split('\n').filter(function (line) { return line.startsWith('data:'); })
          .map(function (line) { return line.slice(5).trimStart(); });
        if (!dataLines.length) return;
        var raw = dataLines.join('\n').trim();
        if (!raw || raw === '[DONE]') return;

        var event;
        try { event = JSON.parse(raw); } catch (ignored) { return; }
        if (event && typeof event.error === 'string' && event.error) {
          throw makeError(event.error, { userFacing: true });
        }
        if (event && typeof event.delta === 'string' && event.delta) {
          streamedText += event.delta;
          if (onDelta) {
            try { onDelta(event.delta); } catch (ignored) { /* UI 回调异常不应中断网络读取 */ }
          }
        }
        if (event && event.done) {
          finished = true;
          finalContent = typeof event.content === 'string' ? event.content : streamedText;
        }
      }

      try {
        while (!finished) {
          var read = await reader.read();
          if (read.done) break;
          buffer += decoder.decode(read.value, { stream: true });
          buffer = buffer.replace(/\r\n/g, '\n');
          var boundary;
          while (!finished && (boundary = buffer.indexOf('\n\n')) !== -1) {
            var block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            consumeBlock(block);
          }
        }
        buffer += decoder.decode();
        if (!finished && buffer.trim()) consumeBlock(buffer.replace(/\r\n/g, '\n'));
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        if (error && error.userFacing) throw error;
        throw makeError('AI 回复中断，请稍后再试。', { userFacing: true, cause: error });
      } finally {
        try { reader.releaseLock(); } catch (ignored) {}
      }

      var content = (finalContent || streamedText).trim();
      if (!content) {
        throw makeError('AI 没有返回有效内容，请稍后再试。', { userFacing: true });
      }
      return { role: 'assistant', content: content, simulated: false, model: this.model };
    }
  }

  function createService(options) {
    return new AiSimulationService(options);
  }

  global.AiSimulationService = {
    createService: createService,
    AiSimulationService: AiSimulationService,
  };
})(window);
