import type {Mind, Memory, Style} from '../../packages/contracts/mind.ts'

const remember=/^(?:请|帮我)?记住[：:，, ]*/
const refusal=/别记|不要记|不用记|别存|别保存|不要保存|别留下|不想让你记/
const sensitive=/密码|口令|密钥|验证码|身份证|银行卡|住址|地址|手机号|电话|邮箱|病历|诊断|抑郁|过敏|药物|api\s*key|token|https?:|@|\d{6}|sk-/i
const namePattern=/^(?:我叫|我的名字是|我的昵称是|你可以叫我|叫我|请叫我|以后叫我|以后就叫我|我改名叫)\s*([\p{L}\p{N}· -]{1,24})$/u
export const asksName=/我叫(?:什么|啥)|我的名字(?:是(?:什么|啥))?[呢吗？?。]*$|我是谁|我叫什么名字|记得我的名字/
export const asksPreference=/我(?:最)?喜欢(?:什么|啥)|我的偏好/
export function styleRequest(text:string):Style|undefined {
  const s=text.replace(/^(?:请|以后|你能不能|能不能)/,'').replace(/[吧啊呀好吗呢。！？!? ]+$/,'')
  if (/^(?:简短一点|说短点|说短一点|简短点|少说点|说简单点)$/.test(s)) return '简短'
  if (/^(?:先听我说|听我说|只听我说|别一直问我|别老问我|别追问了|少问点|陪我聊聊就好)$/.test(s)) return '倾听'
  if (/^(?:多问我一点|多问点|多问我几个问题|陪我一起分析|帮我梳理一下)$/.test(s)) return '探索'
}
export function invitationReply(text:string) {
  if (/^(?:这件事)?(?:以后)?(?:别再问了?|不要再问了?|别再提了?)(?:这件事)?了?[。！! ]*$/.test(text)) return 'never'
  if (/^(?:改天吧?|下次吧|先不聊了?|今天不想聊|现在不想聊)[。！! ]*$/.test(text)) return 'later'
}
export function privateMessage(text:string) {
  return refusal.test(text)||sensitive.test(text)
}
export function localConversation(text:string) {
  return privateMessage(text)||!!invitationReply(text)||remember.test(text)||/^(请)?(忘记|忘掉|删除)/.test(text)||
    !!styleRequest(text)||asksName.test(text)||asksPreference.test(text)||/记不记得|还记得|你记得/.test(text)
}

export function personalFact(m:Mind,text:string):Pick<Memory,'value'|'kind'>|undefined {
  if (m.pausedMemory || privateMessage(text) || text.length>160 ||
    /[?？“”「」"\n]|假如|如果|要是|比如|据说|会不会|是不是|能不能|什么|怎么|为什么|谁|哪[个里]|[吗么呢][。！!]*$/.test(text)) return
  const explicit=remember.test(text)
  const value=text.replace(remember,'').replace(/^(?:你好|嗨|其实|对了)[，,！! ]*/,'').replace(/[。！! ]+$/,'').trim()
  if (!value || /^(?:这句话|这个|我|了吗|一下|了)$/.test(value)) return
  const intro=value.match(/^我是(小[\p{Script=Han}]{1,2}|阿[\p{Script=Han}]|[A-Za-z]{2,20})$/u)
  if (intro && !/小学生|小朋友|小孩子|小孩|小白鼠/.test(value)) return {kind:'称呼',value:'我叫'+intro[1]}
  const name=value.replace(/^我叫做/,'我叫').replace(/(?:就好|就行)$/,'').split(/[，,。！!]/)[0].match(namePattern)?.[1]?.trim()
  if (name && !/^(?:你|他|她|它|啥|做|人|了)|(?:帮我|去|过来|一下|来着|就好|就行)/.test(name))
    return {kind:'称呼',value:'我叫'+name}
  if (/^(?:我(?:一直|最|很|特别|比较|更|真的|从小就|现在|现在不|不再|不)?(?:喜欢|爱吃|爱喝|偏好|讨厌|习惯)|我的爱好是).+/.test(value))
    return {kind:'偏好',value}
  if (explicit || /^(?:今天|昨天|上周|去年)?我(?:今天|昨天|上周|刚刚|刚|终于|已经|第一次|最近)?(?:毕业了|搬家了|入职了|考上了|拿到了|通过了|学会了|开始学|在学|在练习|养了|领养了|在准备|正在准备|完成了)/.test(value))
    return {kind:'经历',value}
}

export function preferenceTopic(value:string) {
  return value.match(/^我(?:最|很|特别|一直|现在|现在不|不再|不)?喜欢(.+?)(?:了)?$/)?.[1]
}
