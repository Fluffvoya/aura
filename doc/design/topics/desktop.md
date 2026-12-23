# 桌面技术方案与数据迁移

[设计总览](../README.md) · [关联设计 · 01 移动端与网页界面](../01-mobile.md) · [参考文献](references.md)

第 73–77 节涵盖桌面技术栈、进程协议、推理接入、迁移与渲染。

> 桌面实现与实验记录供后续参考。首期只验收 Android 和 iOS，开发顺序见[实施与验收](../05-delivery.md)。

## 73 一套可以直接开工的技术栈

以 Windows 11 和 Arch Linux + niri 为首批目标。前台一个窗口，一个 Rust 宿主，两类 Python 工作进程和一个可选本地推理服务。以下版本是拟定的兼容基线，只有第 80 节列出的子集已实测。

|层|首选组件|代码入口与边界|
|---|---|---|
|桌面与前端|Tauri 2、Rust 2021 edition、React 19、TypeScript 5、Vite 6|src-tauri 管窗口和授权，React 仅展示视图|
|状态与列表|Zustand 5、TanStack Virtual 3|按游标加载，换人清理虚拟列表|
|桌面核心|Tokio 1、serde 1、rusqlite 0.32|独占写入连接、会话、投递、计时|
|认知进程|Python 3.12、Pydantic 2、NumPy 2、asyncio|状态计算、提案、校验，使用标准输入输出|
|语音|sherpa-onnx 2.0.4、Silero VAD|本地识别、说话人向量与合成|
|视觉|OpenCV 4、YuNet、SFace|短期轨迹与可选自愿登记|
|数据|SQLCipher 4、SQLite FTS5、NumPy 精确向量检索|每人独立库，按权限选库|
|语言与检索|llama.cpp、Qwen3-8B GGUF、BGE-M3|本地生成和检索，云适配器可替换|
|角色|Cubism SDK for Web、Three.js、@pixiv/three-vrm 3|统一动作总线，2D 与 3D 二选一激活|
|测试|pytest、Vitest、Playwright、Rust cargo test|虚拟时钟、历史回放、界面权限切换|

开发时运行源码，发布时按目标平台构建 sidecar [50]。PyInstaller 优先用目录模式，显式收集 ONNX 动态库和模型清单。Rust 直接启动获准二进制，WebView 不获得任意 shell 权限。前端和推理服务均不保存主库密钥。

## 74 仓库、进程与可追踪的接口

建议单仓库管理。先把随包 Python 状态机作为参考实现，正式版将会话验证、读取许可、输出复核和存储权限移入 Rust。对同一批夹具比较两端输出，避免重写时悄悄改变行为。

```
apps/desktop/src/       Timeline, ActorStage, PrivacyCurtain
apps/desktop/src-tauri/ session, grants, store, outbox, ipc
workers/mind/           memory, appraisal, social, goals, dreams
workers/perception/     vad, asr, speaker, gaze, diarization
packages/contracts/     frame.schema.json, fixtures, generated/
assets/                 manifest.json, avatars/, rooms/
eval/                   replay, identity, long_history, ui
```

### 进程协议

使用独占子进程标准流。UTF-8 JSON 每行一个包，单包先限 256 KiB，日志只写已脱敏的 stderr。音频另用受控的二进制流或共享内存环形缓冲，严格限制对象生命周期。首帧校验协议版本和可用能力。每一项请求都有 request_id、turn_id、scene_epoch、policy_rev 和取消键。

```
{"v":2,"op":"mind.propose","id":"r42","turn":"t7",
 "epoch":18,"policy_rev":6,"deadline_ms":1800,
 "input":{"text":"接着讲","view":"public","evidence":[]}}
```

接收端用 serde 和 Pydantic 拒绝未知字段。worker 返回候选，不得提交身份、会话和权限变更。超时先返回公共提示，迟到回复必须丢弃。进程崩溃后按最近快照及未消费事件恢复，重放时关闭一切真实投递。

> 不同的语音依赖和 PyTorch 训练环境分开。推荐运行时只有 CPU 语音进程、一个生成服务和按需重排。显存不足时优先保留界面和音频响应。

## 75 模型清单与本地推理接线

先用一套候选完成联调。下载时从发布方核对模型许可、结构、文件哈希和目标架构。清单记录源地址、revision、SHA-256、采样率、量化、输入维度、运行时版本和验收样本。模型权重不包含在工程包内。

|用途|首轮候选|部署方式|
|---|---|---|
|中文声纹|3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx|本地 CPU，16 kHz [45]|
|语音识别|sherpa-onnx-streaming-zipformer-small-bilingual-zh-en-2023-02-16|流式中英，含 tokens 与三段网络 [51]|
|首版语音合成|vits-melo-tts-zh_en|先打通音频与口型，再盲评音色 [52]|
|语言推理|Qwen/Qwen3-8B-GGUF 的 Q4_K_M|llama-server，本地 8k 起测 [53]|
|召回与精排|BAAI/bge-m3、bge-reranker-v2-m3|先离线建立向量，重排只看授权候选|

### 基础联调

将选定文件改名为下面的路径，在已安装 llama.cpp 的开发环境启动。仅在本机进行无敏感样例测试。多用户设备应加随机服务凭据并限制调用方，不让 WebView 直连推理端。

```
llama-server -m models/aura-q4.gguf -c 8192 --host 127.0.0.1 --port 8181
GET  /v1/models
POST /v1/chat/completions
```

从 models 读取实际模型 ID。模型级模板、停止词与分词器纳入版本。请求统一用 messages、max_tokens、stream，结构化输出做独立验证。先用非流式检查，再为可安全逐句校验的内容启用流式。失败后仅在同一隐私级别内重试一次。

> 8B 是候选，并未在你的 RTX 5060 上验证可用显存。分别记录纯 CPU、部分 GPU 卸载与同时运行 3D 角色时的首字、停播和峰值显存。可缩小模型，不能通过减少隐私检查换性能。

## 76 将旧记忆迁到多人系统

先复制加密快照并完成恢复测试。旧库只读，迁移程序以源 uid 和迁移版本幂等落地。旧消息标记为历史来源，未确认的讲话人保持 unknown。不要用新登记的声纹给缺少音频的旧文本重新认人。

### 表结构与索引

|表|关键字段|用途|
|---|---|---|
|profile|pid、key_ref、consent_rev、state|档案目录和撤销|
|attribution|event_uid、segment、pid、status、epoch、rev|每个说话片段的归属版本|
|observation|pid、context、attribute、source、delta、revoked|按证据重新聚合印象|
|audience_acl|scope、pid、right、expires、revision|共享分区的权限|
|session_lease|handle_hash、pid、expiry、epoch|短时身份句柄，重启失效|
|embedding_ref|pid、purpose、model_sha、object_ref、rev|识别模板与记忆索引严格分开|

### 迁移回滚协议

先迁一小份合成时间线，再跑完整旧库。核对事件条数、原文哈希、媒体完整性、用户可见历史和未完成约定。按人物重建 FTS、向量与情景图。未知来源不得进入个人偏好训练。相同名字不代表同一人物。

将未完成任务全部置于待复核，确定实际受益人和现有授权后再启用。新旧库之间使用单独的版本指针，旧端不能同时投递。若校验失败就回到旧库的本机只读模式。恢复后仍先同步最新撤销账。

> 随包 core/social.sql 是小型合成示例。docs/identity.sql 提供上述扩展表。baseline/docs/schema.sql 内的单人核心需要按每人一库的规则实例化，不能把公开接口直接连到示范库。

## 77 双形象与持续运行的实际接法

Tauri 窗口仅渲染一个 ActorStage。准备统一 ShapeRig，角色导入时按资产映射表生成通道能力描述。动作引擎把当前注意对象和表达状态转成每帧的控制值。

|语义|Live2D 绑定示例|VRM 绑定示例|
|---|---|---|
|头转动|ParamAngleX、ParamAngleY|neck、head 旋转分配|
|注视|ParamEyeBallX、ParamEyeBallY|lookAt.target 或眼骨|
|口型|ParamMouthOpenY 与自定义形状|expressionManager 对元音设权重|
|轻笑|ParamMouthForm 与眼周通道|happy 与资产特有形变|
|收起关注|视线回中、减少动作|释放 IK 目标、过渡回 idle|

Cubism Web 端使用许可允许的 Core 和 Framework，自行加载 model3.json、动作与物理资源 [54]。3D 用 GLTFLoader 注册 VRMLoaderPlugin，加载 vrm 后执行 update(delta) [55]。两个适配器以音频的播放时间为准。丢帧时跳过已过期动作，不能从头重放私密语音。

### 在两套系统上验收

Windows 11 先测 WebView2、麦克风设备变化、锁屏通知和桌面验证。Arch+niri 先测 WebKitGTK、PipeWire、桌面门户、密钥服务与权限提示。对屏幕读取、置顶、透明层等特性做运行时探测；缺失时回到普通窗口和主动选区，不要求切换桌面环境。

后台任务由唯一核心维护，关闭窗口时明确区分隐藏与退出。默认不注册自启动。用户选择常驻后才配置 Windows 登录启动或 systemd 用户服务，启动前保证旧实例已退出。系统休眠期间不能保证发出通知。

> 原型没有绑定真实角色资产。开发顺序建议为轨迹可视化、授权示例模型、个人定制模型。没有口型时间戳时先用能量包络，确保取消和静音正确。

