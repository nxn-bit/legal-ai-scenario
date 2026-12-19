const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'scenarios.draft.js'), 'utf8'), sandbox, {
  filename: 'scenarios.draft.js',
});
const scenarios = sandbox.window.SCENARIOS;

const legalPoints = [
  '欠薪事实与金额、解除理由和程序、举证责任、经济补偿 / 赔偿、劳动仲裁。',
  '合同条款、交付验收、质量异议期限、逾期违约金、证据固定。',
  '产品质量故障、两次维修记录、“三包”责任、退换货协商。',
  '事故经过与责任、损失范围、证据（照片 / 行车记录 / 认定书）、保险定损。',
  '押金性质、正常损耗与人为损坏、维修费用凭证、协商留痕。',
  '法定继承顺序、子女平等继承、赡养贡献与多分、房产与存款分割。',
  '作品权属证据、擅自商用、停止侵害、署名与赔偿 / 许可费。',
  '敏感个人信息、必要原则、单独同意、替代验证方式、删除权。',
  '违停事实与处罚依据、陈述申辩、行政复议 / 诉讼救济。',
  '出借银行卡的刑事风险、如实陈述、证据保存、辩护与法律援助。',
];

const overview = [
  '| # | 场景 · 领域 | 你 → AI | 核心冲突 |',
  '|---|---|---|---|',
  ...scenarios.map((s) => {
    const conflict = {
      0: '欠薪 + 单方辞退 → 与 HR 当面交涉，谈补发与补偿',
      1: '买方以质量、逾期为由拒付尾款 → 律师向委托人做首次咨询',
      2: '洗衣机两次修不好，商家只肯继续修 → 主张退换或退款',
      3: '变道剐蹭各执一词，对方只肯赔一点 → 以证据谈责任和赔偿',
      4: '房东要扣 2,800 元押金 → 分清损耗与损坏，谈返还',
      5: '兄长以“出嫁女不分家产”独占遗产 → 确认资格，谈分割',
      6: '原创插画被擅自商用 → 固定权属证据，谈停用和赔偿',
      7: '不录人脸就进不了门 → 谈必要性、同意、替代方式和删除',
      8: '送医临时停车被电子眼抓拍 → 陈述申辩，核对依据与程序',
      9: '出借银行卡被冻结、民警约谈 → 向律师咨询风险与应对',
    }[s.id];
    return `| ${s.number} | ${s.title} · ${s.category} | ${s.userRole} → ${s.aiRole} | ${conflict} |`;
  }),
].join('\n');

const scenarioSections = scenarios.map((s, i) => {
  const greeting = s.greeting
    .split('\n')
    .map((line) => (line ? '> ' + line : '>'))
    .join('\n');
  return [
    `### ${s.number} · ${s.title} / ${s.titleZh}`,
    '',
    `**分类**：${s.category}　　**id**：${s.id}　　**number**：'${s.number}'`,
    '',
    '| 展示字段 | 定稿文案 |',
    '|---|---|',
    `| 你扮演（userRole） | ${s.userRole} |`,
    `| AI 扮演（aiRole） | ${s.aiRole} |`,
    `| 卡面短句（tagline） | ${s.tagline} |`,
    `| 案情概览（background） | ${s.background} |`,
    `| 模拟目标（objective） | ${s.objective} |`,
    '',
    '**AI 开场白（greeting）**',
    '',
    greeting,
    '',
    '**AI 角色提示词（aiPrompt）**',
    '',
    '```text',
    s.aiPrompt,
    '```',
    '',
    `**本场法律看点**：${legalPoints[i]}`,
    '',
  ].join('\n');
}).join('\n---\n\n');

const template = fs.readFileSync(path.join(__dirname, 'doc-template.md'), 'utf8');
const output = template
  .replace('{{OVERVIEW}}', overview)
  .replace('{{SCENARIOS}}', scenarioSections.trimEnd());

fs.writeFileSync(path.join(root, '十场景总稿.md'), output, 'utf8');
console.log('written 十场景总稿.md', output.length, 'chars');
