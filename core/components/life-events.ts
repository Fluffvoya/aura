type EventRule={
  start:RegExp
  update:RegExp[]
  done:RegExp
  topic:RegExp
  details:Record<string,RegExp>
}

// Require a complete first-person or subjectless statement to change a timeline.
// Search terms below are deliberately broader and never establish a fact.
const rules:Record<string,EventRule>={
  找工作:{
    start:/^(?:正?在|正?在准备|准备|开始|打算|决定)(?:找(?:新)?工作|求职|投简历)(?:了)?$/,
    update:[
      /^投(?:递)?了(?:[一二两三四五六七八九十几百\d]+家(?:公司|企业)?(?:的)?(?:简历)?|(?:[一二两三四五六七八九十几百\d]+份)?简历)了?$/,
      /^(?:简历(?:改好|写好|投出|投完|通过筛选)|(?:改好|写好|投完)了?简历)了?$/,
      /^(?:收到|接到|拿到|获得)了?(?:[一二两三四五六七八九十几\d]+(?:个|份|封))?(?:面试(?:通知|邀请|机会)|offer|录用通知)了?$/i,
      /^(?:通过了?|完成了?|参加了?)(?:一面|二面|三面|终面|求职面试)了?$/,
      /^(?:一面|二面|三面|终面|求职面试)(?:通过了|过了|结束了|没过|被刷了)$/
    ],
    done:/^(?:找到了?新?工作了?|入职了|接受了?offer了?|求职结束了|不再找工作了)$/i,
    topic:/找(?:到了?)?新?工作|求职|应聘|入职|简历|面试(?:通知|邀请|机会)|录用通知|\boffer\b|投(?:递)?了?[一二两三四五六七八九十几百\d]+家(?:公司|企业)/i,
    details:{
      简历:/简历|投递|投了?[一二两三四五六七八九十几百\d]+家/,
      面试:/面试|[一二三终]面(?:了|通过|没过|过了|结束|被刷|时|$)/,
      录用:/offer|录用通知/i,入职:/入职|找到了?新?工作/
    }
  },
  搬家:{
    start:/^(?:正?在(?:准备)?|准备|打算|决定|计划|要|要开始|开始准备|下周要|下个月要)搬家了?$/,
    update:[
      /^(?:(?:找|订|约|联系)(?:好|到)?了?搬家公司|搬家公司(?:找|订|约|联系)好)了?$/,
      /^(?:开始打包|打包(?:好|完)(?:了?(?:行李|东西))?|(?:行李|东西)打包(?:好|完))了?$/,
      /^(?:拿到(?:了)?新家(?:的)?钥匙|搬家(?:改期|延期))了?$/
    ],
    done:/^(?:搬完了|搬家了|搬完家了|搬家完成了|搬进(?:了)?新家了?|搬好家了|不搬家了)$/,
    topic:/搬家|搬完家|搬好家|搬进了?新家|新家的?钥匙/,
    details:{搬家公司:/搬家公司/,打包:/打包/,新家:/新家/}
  },
  养宠物:{
    start:/^(?:开始养|(?:领养|收养|养)了)(?:一只)?(?:小?猫咪?|小?狗狗?|宠物|兔子|仓鼠)了?$/,
    update:[
      /^(?:带(?:我家)?(?:小?猫咪?|小?狗狗?|宠物|兔子|仓鼠)(?:去)?(?:打(?:了)?疫苗|做(?:了)?体检|驱虫|洗澡)|(?:小?猫咪?|小?狗狗?|宠物|兔子|仓鼠)(?:打完疫苗|适应新家|学会握手))了?$/,
      /^(?:买了(?:猫粮|狗粮|猫砂)|把(?:小?猫|小?狗|宠物)接回家了)$/
    ],
    done:/^(?:不再养宠物了|养宠物结束了)$/,
    topic:/养(?:了)?(?:一只)?(?:小?猫|小?狗|宠物|兔子|仓鼠)|猫粮|狗粮|猫砂|带(?:我家)?(?:小?猫|小?狗|宠物|兔子|仓鼠)/,
    details:{疫苗:/疫苗/,体检:/体检/,驱虫:/驱虫/,用品:/猫粮|狗粮|猫砂/}
  },
  健身:{
    start:/^(?:正?在|开始|准备|打算|决定|计划|坚持)(?:去)?健身了?$/,
    update:[
      /^(?:去(?:了)?健身房|健身打卡|完成了?健身计划的?第[一二三四五六七八九十\d]+天)了?$/,
      /^(?:练了(?:腿|背|胸|肩|腹肌)|完成了(?:力量训练|有氧训练)|健身(?:坚持)?了?[一二两三四五六七八九十\d]+(?:天|周|个月))了?$/
    ],
    done:/^(?:健身计划(?:完成|结束)了|完成了健身计划|不再健身了)$/,
    topic:/健身|练了?[腿背胸肩]|力量训练|有氧训练/,
    details:{健身房:/健身房/,训练:/训练|练了?[腿背胸肩]|腹肌/,打卡:/打卡|坚持/}
  }
}
const entries=Object.entries(rules)
// The generic term "pet" and mentions of multiple species do not identify one animal.
export function petSpecies(text:string):string|undefined {
  const matches=new Set(text.match(/猫|狗|兔子|仓鼠/g))
  return matches.size===1?[...matches][0]:undefined
}
function statement(text:string) {
  return text.trim().replace(/[。!！ ]+$/,'')
    .replace(/^我?(?:最近|这几天|这段时间|目前|现在|今天|昨天|前天|上周|这周|刚才)/,'')
    .replace(/^我?(?:终于|已经|刚刚|刚)?/,'')
}
export function lifeGoal(text:string):string|undefined {
  const value=statement(text)
  return entries.find(([,rule])=>rule.start.test(value))?.[0]
}

export function lifeProgress(text:string,key:string):'update'|'done'|'pause'|'resume'|undefined {
  const rule=entries.find(([name])=>key===name)?.[1]
  if (!rule) return
  const value=statement(text)
  const topic=key==='找工作'?'(?:找工作|求职)':key
  if (new RegExp('^(?:(?:先|暂时)?(?:暂停|停下|搁置|停止)了?'+topic+'|'+topic+'(?:先|暂时)?(?:暂停|停下|搁置)|暂时不'+topic+')了?$').test(value)) return 'pause'
  if (new RegExp('^(?:(?:又开始|重新开始|恢复|继续)了?'+topic+'|'+topic+'(?:恢复|继续|重新开始))了?$').test(value)) return 'resume'
  if (rule.done.test(value) || new RegExp('^'+topic+'(?:结束|完成|取消|放弃)了$').test(value)) return 'done'
  if (rule.update.some(pattern=>pattern.test(value))) return 'update'
}
export function lifeCues(text:string):string[] {
  return entries.filter(([,rule])=>rule.topic.test(text)).map(([name])=>name)
}
export function lifeDetails(text:string):string[] {
  return entries.flatMap(([,rule])=>Object.entries(rule.details)
    .filter(([,pattern])=>pattern.test(text)).map(([name])=>name))
}
