/* 静态打开页面（file:// 或普通静态服务器）时的默认配置：
 * 没有后端就继续使用本地模拟回复。
 * 用 node server.js 启动时，后端会动态返回本文件，告诉前端“已启用真实 AI”。 */
window.__AI_SERVER__ = { enabled: false, configured: false };
