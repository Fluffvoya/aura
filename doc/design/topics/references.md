# 参考文献

[设计总览](../README.md) · [关联设计 · 05 实施与验收](../05-delivery.md)

第 81–85 节涵盖记忆、情绪、存储、行为评估与身份感知资料。

## 81 记忆系统与语言模型

- [01] [Cowan · The magical number 4 in short-term memory](https://pubmed.ncbi.nlm.nih.gov/11515286/) · 有限焦点与组块，避免把容量硬编码为人的固定上限
- [02] [Kumaran 等 · Complementary Learning Systems Theory Updated](https://pubmed.ncbi.nlm.nih.gov/27315762/) · 快速记录个别经历，慢速抽取跨场景结构
- [03] [Brodt 等 · Sleep and systems memory consolidation](https://pubmed.ncbi.nlm.nih.gov/37023710/) · 回放与巩固，启发空闲维护
- [04] [Squire · Memory systems of the brain](https://pubmed.ncbi.nlm.nih.gov/15464402/) · 记忆系统的功能划分
- [05] [Cue-focused processes in prospective memory retrieval](https://pubmed.ncbi.nlm.nih.gov/15099129/) · 条件线索与前瞻记忆
- [06] [Packer 等 · MemGPT](https://arxiv.org/abs/2310.08560) · 有限窗口下分层管理外部记忆
- [07] [Wu 等 · LongMemEval](https://arxiv.org/abs/2410.10813) · 抽取、时序、跨段、更新和拒答评估
- [08] [Liu 等 · Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/) · 证据在输入中所处位置会影响读取
- [09] [Maharana 等 · Evaluating Very Long-Term Conversational Memory](https://aclanthology.org/2024.acl-long.747/) · 长对话、多轮事件与多模态记忆评估
- [10] [Rasmussen 等 · Zep temporal knowledge graph](https://arxiv.org/abs/2501.13956) · 知识随时间变化，工程架构预印本
- [11] [Cormack 等 · Reciprocal Rank Fusion](https://cormack.uwaterloo.ca/cormack/cormacksigir09-rrf.pdf#page=1) · 异构检索的排名融合

## 82 人格、情绪与神经调节

- [12] [Anderson & Schooler · Reflections of the Environment in Memory](https://www.psychologicalscience.org/journals/psychological-science/j.1467-9280.1991.tb00174.x/) · 使用经历、间隔与提取概率的建模启发
- [13] [Human memory reconsolidation · A critical review](https://pubmed.ncbi.nlm.nih.gov/29792441/) · 解释更新与人类再巩固机制的研究边界
- [14] [Fleeson & Jayawickreme · Whole Trait Theory](https://pubmed.ncbi.nlm.nih.gov/26097268/) · 长期特质和情境中的行为分布
- [15] [Marsella & Gratch · EMA](https://www.ccs.neu.edu/~marsella/publications/pdf/MarsellaCSR09.pdf#page=1) · 事件解释、情绪评估与动态反应
- [16] [Gross · Antecedent- and response-focused emotion regulation](https://pubmed.ncbi.nlm.nih.gov/9457784/) · 理解和反应阶段的情绪调节
- [17] [Schultz · Dopamine reward prediction error coding](https://pubmed.ncbi.nlm.nih.gov/27069377/) · 结果相对预期的偏差
- [18] [Aston-Jones & Cohen · An integrative theory of LC–NE function](https://pubmed.ncbi.nlm.nih.gov/16022602/) · 注意增益与行动选择的理论启发
- [19] [Hypothalamo-Pituitary-Adrenal Axis · Feedback Control](https://pubmed.ncbi.nlm.nih.gov/26140713/) · 压力轴级联与负反馈
- [20] [Bartz 等 · Social effects of oxytocin in humans](https://pubmed.ncbi.nlm.nih.gov/21696997/) · 社会线索的作用依赖情境和个体
- [21] [Adrenomedullary, adrenocortical and sympathoneural responses](https://pubmed.ncbi.nlm.nih.gov/18999898/) · 区分多种压力响应通道
- [22] [Borbély 等 · The two-process model of sleep regulation](https://pubmed.ncbi.nlm.nih.gov/26762182/) · 睡眠压力与昼夜时钟的区分

## 83 稳态、存储与渲染

- [23] [Seth · Interoceptive inference, emotion, and the embodied self](https://pubmed.ncbi.nlm.nih.gov/24126130/) · 将内部感觉纳入情绪解释的理论
- [24] [Keramati & Gutkin · Homeostatic reinforcement learning](https://elifesciences.org/articles/04811) · 偏离稳态与行动价值的计算建模
- [25] [SQLite · FTS5 Extension](https://www.sqlite.org/fts5.html) · 中文子串检索与短词限制
- [26] [SQLite · Online Backup API](https://sqlite.org/backup.html) · 一致性备份与快照
- [27] [OWASP · AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html) · 工具权限、输入隔离和副作用约束
- [28] [OWASP · Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) · 加密存储与密钥分离
- [29] [Zetetic · SQLCipher Design](https://www.zetetic.net/sqlcipher/design/) · 数据库加密实现的边界
- [30] [llama.cpp · HTTP server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md?plain=1) · 本地推理适配器的接口参考
- [31] [BAAI · BGE-M3 model card](https://huggingface.co/BAAI/bge-m3/blob/main/README.md) · 多语言检索模型候选与维度参考
- [32] [Live2D · Cubism SDK Parameter Operation](https://docs.live2d.com/en/cubism-sdk-manual/parameters/) · 二维形象的参数控制
- [33] [VRM Consortium · VRM 1.0 Expressions](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md) · 表情、口型、注视与眨眼混合

## 84 学习、行为与长期评估

- [34] [k2-fsa · sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) · 本地语音识别、语音合成与活动检测候选
- [35] [OP-Bench · Over-Personalization](https://arxiv.org/abs/2601.13722) · 评测不合时宜的记忆使用，预印本
- [36] [Rankin 等 · Habituation revisited](https://pubmed.ncbi.nlm.nih.gov/18854219/) · 重复刺激与反应变化
- [37] [Johnson 等 · Source monitoring](https://pubmed.ncbi.nlm.nih.gov/8346328/) · 区分观察、转述、想象和自己生成的内容
- [38] [M3ED · Multi-modal Multi-scene Multi-label Emotional Dialogue](https://aclanthology.org/2022.acl-long.391/) · 中文多模态情绪语料与场景偏差
- [39] [Guo 等 · On Calibration of Modern Neural Networks](https://proceedings.mlr.press/v70/guo17a) · 分类概率与温度校准
- [40] [FaceFormer · Speech-Driven 3D Facial Animation](https://arxiv.org/abs/2112.05329) · 语音驱动人脸运动的研究参考
- [41] [Park 等 · Generative Agents](https://arxiv.org/abs/2304.03442) · 观察、反思与行动规划的组合
- [42] [Sensor-Based Identification of Opportune Moments](https://ieeexplore.ieee.org/abstract/document/6750478) · 通知时机的可打断性研究
- [43] [BEAM · Beyond a Million Tokens](https://arxiv.org/abs/2510.27246) · 大规模历史的基准设计，预印本
- [44] [Light, melatonin and the sleep-wake cycle](https://pubmed.ncbi.nlm.nih.gov/7803368/) · 夜间信号和节律的启发

## 85 身份感知与运行时组件

- [45] [sherpa-onnx · Speaker identification](https://k2-fsa.github.io/sherpa/onnx/java-api/maven-speaker-identification.html) · 中文 3D-Speaker 模型与音频向量示例
- [46] [OpenCV · FaceRecognizerSF](https://docs.opencv.org/4.13.0/da/d09/classcv_1_1FaceRecognizerSF.html) · 人脸对齐与特征比对接口
- [47] [pyannote.audio · Speaker diarization](https://github.com/pyannote/pyannote-audio) · 说话人分离与重叠语音研究工具
- [48] [NIST SP 800-63B-4 · Authentication](https://pages.nist.gov/800-63-4/sp800-63b.html) · 认证中的生物特征限制与替代机制
- [49] [Microsoft · IUserConsentVerifierInterop](https://learn.microsoft.com/windows/win32/api/userconsentverifierinterop/nf-userconsentverifierinterop-iuserconsentverifierinterop-requestverificationforwindowasync) · Windows 桌面窗口调用系统验证
- [50] [Tauri 2 · Embedding External Binaries](https://v2.tauri.app/develop/sidecar/) · 桌面应用管理附属进程与授权
- [51] [sherpa-onnx · Zipformer transducer](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html) · 中英双语流式语音识别候选
- [52] [sherpa-onnx · VITS](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/vits.html) · 本地语音合成与模型文件清单
- [53] [Qwen · Qwen3-8B-GGUF](https://huggingface.co/Qwen/Qwen3-8B-GGUF) · 本地量化模型选型与运行示例
- [54] [Live2D · Cubism Core](https://docs.live2d.com/en/cubism-sdk-manual/cubism-core/) · Web 端核心组件及分发边界
- [55] [@pixiv/three-vrm · VRMLoaderPlugin](https://github.com/pixiv/three-vrm/blob/dev/guides/migration-guide-1.0.md) · glTF 载入插件与 VRM 角色接口
