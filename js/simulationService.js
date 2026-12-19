/* =====================================================================
 * simulationService.js — 前端模拟回复服务（本阶段不连接任何真实 AI）
 * ---------------------------------------------------------------------
 * 与聊天 UI 完全分离。后续接入真实 AI 时，只需提供同形状的异步服务：
 *
 *   sendMessage({ scenarioId, messages, signal })
 *     → Promise<{ role: 'assistant', content: string, simulated?: boolean }>
 *
 *   messages: [{ role: 'user' | 'assistant', content: string }, ...]
 *   signal:   AbortSignal，页面关闭或取消生成时用于中断请求
 *   getGreeting(scenario) → string，进入场景时展示的角色开场白
 *
 * 真实接口实现可替换 page1.js 中 createMockService() 的创建位置，
 * SessionChat 无需了解回复来自本地脚本还是远程模型。
 * ===================================================================== */
(function (global) {
  'use strict';

  /* ---------- 开场白（按模拟角色区分） ---------- */
  var GREETINGS = {
    0: '你好，我是本次模拟中的公司人力资源负责人。关于工资发放和解除劳动合同的情况，我们可以坐下来谈一谈。\n\n你先说说，你方目前了解到的事实和具体诉求是什么？',
    1: '律师你好，我是这次合同纠纷的委托人。对方没有按约定履行，我现在有些拿不准该怎么处理。\n\n在正式采取行动前，你想先向我了解哪些情况？',
    2: '您好，我是商家的售后负责人。关于这台家电的质量问题和您提出的退换要求，我们需要先把情况核实清楚。\n\n您方便先说明一下购买时间、故障表现和目前的处理经过吗？',
    3: '你好，我是本次事故中对方一方的处理人。我们都希望把责任和赔偿问题妥善解决。\n\n你对事故经过和目前的损失有哪些说明？',
  };

  /* ---------- 模拟回复语料 ----------
   * 每个主题用关键词命中；未命中时使用 fallback。
   * 文案只用于演示交互，不代表真实 AI 输出或正式法律意见。
   */
  var REPLY_BANK = {
    0: {
      topics: [
        {
          keywords: ['工资', '欠薪', '拖欠', '薪资', '报酬', '发薪'],
          reply: '工资发放确实是我们需要先核对的部分。公司目前掌握的记录与您方主张可能存在差异，我建议先确认欠薪的起止月份、约定工资标准以及实际发放凭证。您方能否先说明具体金额是怎样计算出来的？',
        },
        {
          keywords: ['解除', '辞退', '开除', '裁员', '离职'],
          reply: '公司作出解除决定时，认为已经具备相应的事实依据。不过，解除是否合法、程序是否完备，还需要结合劳动合同、规章制度和通知材料综合判断。您方目前掌握了哪些书面材料？',
        },
        {
          keywords: ['证据', '合同', '录音', '工资条', '考勤', '流水', '材料'],
          reply: '这些材料对还原事实很重要。请先说明您方现有的劳动合同、工资流水、考勤记录和解除通知分别能证明什么，我们再逐项核对。仅凭口头陈述，公司这边暂时无法确认全部事实。',
        },
        {
          keywords: ['补偿', '赔偿', '仲裁', '诉求', '调解', '方案'],
          reply: '我理解您方希望补发工资并主张经济补偿。就模拟协商而言，我们可以先确认争议金额的计算依据，再讨论是否存在协商解决的空间。您方目前的具体方案是什么？',
        },
      ],
      fallback: '我明白你的关切。作为公司人力资源负责人，我需要先核实工资支付和解除劳动合同的基本事实。你能不能具体说明入职时间、工资拖欠的月份，以及公司通知解除的经过？',
    },
    1: {
      topics: [
        {
          keywords: ['合同', '协议', '条款', '约定'],
          reply: '合同里约定，对方应在交付后三十日内付清尾款，但目前只支付了首款。合同原件和付款记录我都保留着。您还需要看哪一条款？',
        },
        {
          keywords: ['违约', '履行', '交付', '货物', '质量', '验收'],
          reply: '对方先拖延交付，后来又以部分货物存在瑕疵为由拒绝支付尾款。我认为他们已经构成违约，但不确定能主张到哪一步。您怎么看？',
        },
        {
          keywords: ['损失', '赔偿', '违约金', '金额', '费用', '尾款'],
          reply: '目前能确定的损失包括逾期付款造成的资金占用，以及我们为处理此事支出的一部分费用。合同约定的违约金是按未付款项的每日万分之五计算，您需要我把金额整理出来吗？',
        },
        {
          keywords: ['证据', '材料', '聊天', '记录', '邮件', '凭证'],
          reply: '我现有合同原件、付款凭证、双方往来邮件和部分微信聊天记录。验收单似乎也还在，但我不确定这些材料是否足以证明对方违约。',
        },
      ],
      fallback: '好的，我尽量把情况说清楚。我们和对方签订的是货物采购合同，对方交付后还有一笔尾款未支付。您希望我先从合同签订、履行经过，还是沟通记录说起？',
    },
    2: {
      topics: [
        {
          keywords: ['退款', '退货', '退换', '赔偿', '退钱'],
          reply: '退货退款需要符合合同约定和三包规定。若商品确实存在影响使用的质量问题，我们会依照检测结论承担相应责任。您希望退货并全额退款，还是要求更换一台新机？',
        },
        {
          keywords: ['质量', '故障', '坏了', '不制冷', '无法使用', '问题', '异响'],
          reply: '您反映的故障我们已经记录。不过，这类问题也需要排除安装、使用不当等因素。按照流程，需要由品牌售后检测并出具结论，才能确定是维修、换货还是退货。',
        },
        {
          keywords: ['维修', '检测', '三包', '保修', '发票'],
          reply: '我们愿意先安排授权服务网点做检测。若在保修期内且属于性能故障，会按三包规定处理。检测前请您保留购机发票、保修卡和故障表现的照片或视频。',
        },
        {
          keywords: ['协商', '投诉', '消协', '法律', '赔偿', '退一赔三'],
          reply: '我理解您希望尽快解决。作为商家，我们愿意在检测结论的基础上协商。若双方对责任和处理方式仍有分歧，也可以通过消费者协会调解等途径解决。',
        },
      ],
      fallback: '我理解您的不满。作为商家售后负责人，我需要先确认购买时间、商品型号、具体故障以及您提出退换要求的经过。您能再补充一下这些信息吗？',
    },
    3: {
      topics: [
        {
          keywords: ['责任', '闯红灯', '变道', '追尾', '全责', '过错', '认定'],
          reply: '当时双方对路口的通行状态说法并不一致。责任划分需要结合信号灯记录、行车记录仪和交警部门的事故认定，不能只凭任何一方的描述。您手上有事故认定书吗？',
        },
        {
          keywords: ['赔偿', '损失', '维修', '费用', '金额', '车损', '拖车'],
          reply: '目前可见的损失包括车辆维修费、拖车费，以及维修期间的合理交通替代费用。具体金额要以维修清单和正式票据为依据。您方现在的费用明细是多少？',
        },
        {
          keywords: ['保险', '理赔', '交强险', '商业险', '报案'],
          reply: '我方车辆已经投保交强险和商业第三者责任险。合理的损失可以按责任比例进入理赔流程，但超出保险范围或缺乏依据的部分，需要另行协商。您是否已经报案？',
        },
        {
          keywords: ['证据', '照片', '视频', '记录', '认定书', '材料'],
          reply: '事故现场照片、行车记录仪视频、维修报价单和交警事故认定书都很关键。请先说明您已保存哪些材料，以及是否已经向保险公司报案。',
        },
      ],
      fallback: '我们都希望把事故处理清楚。按照模拟设定，需要先核实事故经过、交警的责任认定以及现有损失凭证。您方便先说说事故发生的时间、地点和车辆受损情况吗？',
    },
    4: {
      topics: [
        { keywords: ['押金', '退押金', '扣钱', '退款'], reply: '押金要按退租时的房屋状态来算。你说我扣了 2,800 元，那你有没有当时的交接记录？墙面和地板的损耗，你觉得是我使用不当还是自然老化？' },
        { keywords: ['墙', '地板', '家具', '损坏', '损耗', '污渍'], reply: '我退房时看到的墙面污渍、地板划痕，这些修理都要花钱。你要说是正常损耗，那咱们得对着照片和入住时的状态一条条看。' },
        { keywords: ['押金条', '合同', '收据', '记录', '证据', '照片'], reply: '合同和押金条我这边也有一份。你要看扣费明细，我可以把当时的照片和维修报价拿出来，你也把你的凭证准备好。' },
      ],
      fallback: '关于押金，咱们先把账算清楚。你说的 2,800 元里，哪些是我认为的房屋损坏，哪些你觉得是正常损耗？',
    },
    5: {
      topics: [
        { keywords: ['继承', '遗产', '分家产', '份额'], reply: '老家的房子和存款是爸妈留下的，不是我一个人的。不过这些年是谁在照顾老人、谁出钱出力，也得算一算。你手里有遗嘱吗？' },
        { keywords: ['遗嘱', '公证'], reply: '爸妈生前没跟我提过什么遗嘱。要是你手里有新的遗嘱或公证材料，拿出来大家看。没有的话，就按法定继承来谈。' },
        { keywords: ['房产', '房子', '存款', '账户'], reply: '名下能查到的就是老房子和银行里的存款。具体有多少还要查，先别急着说要分多少——你先说你想要什么？' },
      ],
      fallback: '爸妈的事还没说清楚，你先别急着谈钱。父母的遗产有哪些、有没有遗嘱，你了解多少？',
    },
    6: {
      topics: [
        { keywords: ['插画', '作品', '原创', '版权', '著作权'], reply: '这幅插画是我们市场部收到的外包稿，供应商说他们有授权。你说你是原作者，能提供源文件、发布时间或者登记记录吗？' },
        { keywords: ['授权', '合同', '供应商'], reply: '我们和供应商签的是素材授权合同，但具体条款我还得回去核对，看里面有没有约定可以商用。你把你的权属证明发我看看？' },
        { keywords: ['赔偿', '侵权', '停用', '下架'], reply: '如果确实没有授权，我们可以先讨论把相关内容下架。至于赔偿，要看实际使用范围和我们是否知情，你希望怎么解决？' },
      ],
      fallback: '我们是按供应商提供的素材用的，是否侵权还需要核实。你说说看，你的作品是什么时候、在哪里发布的？',
    },
    7: {
      topics: [
        { keywords: ['人脸', '刷脸', '信息', '隐私'], reply: '刷脸门禁是为了小区安全和出入方便，物业也是按统一部署做的。您不放心的话，具体是担心信息放在哪、会不会泄露吗？' },
        { keywords: ['不录', '替代', '门禁卡', '刷卡', '同意'], reply: '目前系统默认是刷脸进出门。不录人脸的话，您希望用门禁卡还是登记等其他方式？我需要向公司请示能否开通。' },
        { keywords: ['删除', '撤回'], reply: '如果您要撤回同意、删除已采集的信息，可以提出书面申请。我先了解一下：您之前有没有签过人脸信息采集的同意书？' },
      ],
      fallback: '门禁升级是为了大多数业主方便，但每家的诉求不一样。您先把您担心的问题说一说：是不同意采集，还是觉得必须提供替代方式？',
    },
    8: {
      topics: [
        { keywords: ['假货', '正品', '假一赔三', '仿品', '山寨'], reply: '我们家的鞋都是原厂渠道的货，不是假货。您说不是正品，有品牌方的书面鉴定吗？没有的话，我们不能按假货处理。' },
        { keywords: ['开胶', '质量', '鞋标', '防伪', '瑕疵', '照片'], reply: '您说的鞋底开胶、鞋标模糊，可能是运输或批次差异。您把鞋子的照片、鞋盒和吊牌拍清楚发我，我这边先做个登记。' },
        { keywords: ['退货', '退款', '退钱', '换货', '订单', '七天'], reply: '订单我看得到。按公司规定，影响二次销售的商品不能退，我们可以给您补 200 元或换一双。您要是一定要退，我再向店长申请。' },
      ],
      fallback: '您好，您是反映这双运动鞋的问题吧？先告诉我订单号，还有鞋子有没有穿过、吊牌和鞋盒还在不在？',
    },
    9: {
      topics: [
        { keywords: ['押金', '退钱', '退款', '680', '收据'], reply: '押金是服装和资料的费用，收据上也写了个人原因不退。您看这样，等下一批有合适的岗位，我第一时间给您安排，行吗？' },
        { keywords: ['兼职', '工作', '安排', '班次', '没安排', '上岗'], reply: '岗位那边最近排得比较满，您再等等。我们肯定给您安排，着急的话也可以先做别的岗位。' },
        { keywords: ['投诉', '12315', '市场监管', '劳动监察', '举报', '报警'], reply: '您先别急，公司又不是不退。这样吧，我帮您把情况跟主管反映一下，您把付款记录和收据发我，我留个底。' },
      ],
      fallback: '同学你好，你是来问兼职押金的事吧？当时是什么时候交的，收据还在吗？我帮你查一下。',
    },
  };

  var GENERIC_FALLBACK = '我在听。请把相关事实、时间经过和你目前掌握的材料再说具体一些，我们可以围绕这些信息继续这次模拟。';

  function abortError() {
    try {
      return new DOMException('Aborted', 'AbortError');
    } catch (err) {
      var fallback = new Error('Aborted');
      fallback.name = 'AbortError';
      return fallback;
    }
  }

  function wait(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) {
        reject(abortError());
        return;
      }

      var timer = null;
      function cleanup() {
        if (signal) signal.removeEventListener('abort', onAbort);
      }
      function finish() {
        cleanup();
        resolve();
      }
      function onAbort() {
        clearTimeout(timer);
        cleanup();
        reject(abortError());
      }

      timer = setTimeout(finish, Math.max(0, ms));
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function getGreeting(scenario) {
    if (!scenario) return GENERIC_FALLBACK;
    /* 十场景数据里每场自带 greeting（按该场 AI 角色口吻写的开场白） */
    if (typeof scenario.greeting === 'string' && scenario.greeting.trim()) {
      return scenario.greeting;
    }
    return GREETINGS[scenario.id] || GENERIC_FALLBACK;
  }

  function latestUserText(messages) {
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i] && messages[i].role === 'user') {
        return String(messages[i].content || '');
      }
    }
    return '';
  }

  /**
   * 仅根据本地关键词和预置语料组织模拟回复，不发起网络请求。
   */
  function buildMockReply(scenarioId, messages) {
    var bank = REPLY_BANK[scenarioId];
    if (!bank) return GENERIC_FALLBACK;

    var text = latestUserText(messages || []).toLowerCase();
    for (var i = 0; i < bank.topics.length; i++) {
      var topic = bank.topics[i];
      for (var k = 0; k < topic.keywords.length; k++) {
        if (text.indexOf(topic.keywords[k]) !== -1) return topic.reply;
      }
    }
    return bank.fallback;
  }

  /**
   * 本地模拟服务：以异步 Promise 返回回复，并在等待期间响应 AbortSignal。
   * 未来接入真实接口时保持 sendMessage / getGreeting 的契约即可替换。
   */
  class MockSimulationService {
    constructor(options) {
      options = options || {};
      this.name = 'mock';
      this.displayName = '本地模拟';
      this.isSimulated = true;
      this.baseDelayMs = typeof options.delayMs === 'number' ? Math.max(0, options.delayMs) : 820;
      this.maxLengthDelayMs = typeof options.lengthDelayMaxMs === 'number'
        ? Math.max(0, options.lengthDelayMaxMs)
        : 320;
    }

    getGreeting(scenario) {
      return getGreeting(scenario);
    }

    /* 离线版 AI 教练：只给通用示范回答，不做真正的阶段判断（结束语等由真实 AI 提供） */
    getCoach(request) {
      var req = request || {};
      var messages = Array.isArray(req.messages) ? req.messages : [];
      var userTurns = 0;
      var lastText = '';
      for (var i = 0; i < messages.length; i++) {
        if (messages[i] && messages[i].role === 'user') {
          userTurns++;
          lastText = String(messages[i].content || '');
        }
      }
      var suggestions = {
        8: '我在你们店买的运动鞋鞋底开胶、鞋标模糊，和页面写的“官方正品、假一赔三”不符。我有订单、照片和品牌官方的回复，我要求退货退款。',
        9: '我交的 680 元是“服装培训押金”，你们说好日结 200 元、无任何费用，却一直没安排工作。我有付款记录和收据，我要求全额退还押金。',
      };
      var suggestion = suggestions[Number(req.scenarioId)] || '你好，我想先把我的情况和诉求说清楚，请问您这边是怎么看的？';
      var hint = userTurns >= 4 ? '可以试着把关键事实、凭证和你的具体诉求说得更清楚一些。' : '';
      return wait(300, req.signal).then(function () {
        return { stage: hint ? 'stuck' : 'ongoing', hint: hint, suggestion: suggestion, outcome: '', closing: '' };
      });
    }

    sendMessage(request) {
      var self = this;
      var req = request || {};
      var scenarioId = Number(req.scenarioId);
      var messages = Array.isArray(req.messages) ? req.messages : null;

      if (!Number.isFinite(scenarioId) || !messages) {
        return Promise.reject(new TypeError('sendMessage 需要 scenarioId 与 messages 数组'));
      }

      var lastText = latestUserText(messages);
      var delay = this.baseDelayMs + Math.min(this.maxLengthDelayMs, lastText.length * 4);

      return wait(delay, req.signal).then(function () {
        return {
          role: 'assistant',
          content: buildMockReply(scenarioId, messages),
          simulated: true,
          provider: self.name,
        };
      });
    }
  }

  function createMockService(options) {
    return new MockSimulationService(options);
  }

  global.SimulationService = {
    createMockService: createMockService,
    getGreeting: getGreeting,
    buildMockReply: buildMockReply,
    MockSimulationService: MockSimulationService,
  };
})(window);
