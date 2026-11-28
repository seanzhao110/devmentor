# DevMentor

**让 AI 在改你代码之前先说清楚要改什么，等你明确点头再动手；事后用真实 diff 交回执，并把这次任务讲成你能带走的知识。**

一句话版本：**先方案、后授权、按范围改、用证据交付、顺手教会你。**

---

## 它到底解决什么问题

如果你用过 AI 写代码，下面三条大概都遇到过：

| 问题 | 具体表现 | DevMentor 怎么处理 |
|---|---|---|
| **它改了你没同意的东西** | 让它修一个 bug，它顺手重构了三个文件、升级了依赖、动了配置 | 改动前先出方案并列出文件清单；你授权后它只能改清单内的文件，越界直接被拒绝 |
| **它说“已修复”，但你没证据** | 代码看着改了，服务其实没重启，或者测试根本没跑 | 回执里的行数取自真实 diff，不是它自己报的；说“已验证”必须有一条带实际输出的通过判据 |
| **做完就忘，下次还不会** | 任务结束了，你只得到一堆代码，没搞懂为什么这么改 | 收尾给一段叙事复盘：这次真正难的是什么、最险的一刻、你大概误解了什么、下次第一步做什么 |

它不替代你的判断，也不替代沙箱：**它管的是“流程”和“证据”，不是“绝对安全”**（边界见后文）。

---

## 装上之后，一次任务长这样

```
① 你：订单接口在并发下偶尔返回 500，帮我看看。

② Agent：这次涉及 OrderService 和库存扣减；关键技术点是事务边界与重试幂等；
        最值得关注的风险是重试导致的重复扣减。我先出方案。
        （调用 devmentor_plan，登记 L3 与将改动的 2 个文件）

③ 你（在同一条消息里）：方案通过 + 可以写代码

④ Agent：（现在才允许写文件；只改那 2 个文件，改第 3 个会被拒绝）
        修完调用 devmentor_verify 登记判据与输出，
        再调用 devmentor_receipt 生成回执。

⑤ Agent 交回执：
        改动：OrderService.java (+12/-4)；OrderController.java (+2/-2)
        验证：并发 200 请求 → 0 个 500（成立）
        状态：代码已改 ✅ / 镜像 ❌ / 已部署 ❌ / 已验证 ✅
        说明：未到「已部署」，只能表述为「代码已改，未生效」。

⑥ Agent 给五段复盘，并问你一个判断题（复杂的活才问）。
```

**注意第 ③ 步**：两种方式**任选其一**就够：

- **点按钮**（默认方式）：方案登记后自动弹出审批卡，卡上列出级别、文件清单、验证判据与风险，你点 `批准` 即完成授权。
- **打文字**：在同一条消息里同时给出「方案通过 / 批准」和「可以写代码 / 开始实现」。

两种都有效，来源会记成 `button` 或 `text`，`/devmentor status` 可查。若你想回到“按钮只确认、不授权”的旧行为，把 `buttonAuthorizes` 设为 `false`。

**为什么还留文字这条路**：按钮适合“我已经看懂方案”，文字适合“我还想补一句条件”。两者都是你主动同意，不存在谁替代谁。

---

## 审批卡片（P6）

三张卡都用 DSH 原生的审批卡组件渲染，不是插件自绘：

| 卡片 | 何时出现 | 按钮 |
|---|---|---|
| **方案审批** | 调用 `devmentor_plan` 登记后（仅 L3+，每任务一张） | `批准` / `取消`；`plan-review` 形态下显示 `Approve` / `Request changes` |
| **变更确认** | 调用 `devmentor_ticket` 登记后 | `批准`（执行） / `取消` |
| **范围追加** | 模型发现要改范围外文件，调用 `devmentor_amend` 时 | `追加` / `取消` |

行为约定：

- **超时 5 分钟**：超时后工具继续执行、不阻塞；卡片仍留在输入框上方，你稍后作答仍然有效。
- **点“取消/请求修改”** 会回到“等待授权”，并等你说要改什么，不会当成出错。
- **点击会被记录**：`label + 方案版本 + 时间 + 来源`，`/devmentor status` 与 `devmentor_status` 都能查到。
- **子代理弹不出卡**：会返回提示并退回文本授权。
- 关掉按钮：`cardsEnabled: false`，一切回到纯文本流程。

---

## 你会看到什么

**当它没资格动手时**（这是它在工作，不是坏了）：

```
Error: [DEVMENTOR_NO_PLAN] 未出方案：src/order.js 的修改需要先按协议 §2 定级、§3 出方案
Error: [DEVMENTOR_NOT_AUTHORIZED] 方案已登记但尚未获得授权：需要用户在同一条消息里同时给出…
Error: [DEVMENTOR_OUT_OF_SCOPE] 超出授权范围：src/config.js 不在 [src/order.js, src/stock.js] 内
Error: [DEVMENTOR_TICKET_REQUIRED] L4 的 shell 变更需要环境变更单…
```

每条拒绝都会说清**缺哪一样**：缺方案、缺授权、超范围，还是缺变更单。

**想看当前状态**：`/devmentor status`，或者让 Agent 调用 `devmentor_status`。

**想先看会拦什么、先不真拦**：`/devmentor observe` 进入观察模式，只记录不拦截，`status` 里能看到累计次数。

---

## 它拦什么、不拦什么

| 操作 | 拦截强度 | 说明 |
|---|---|---|
| 改文件（`write` / `edit`） | **强**（路径级） | 必须已授权，且目标文件在方案清单内 |
| 跑命令（`pwsh` / `bash`） | **中**（命令级，启发式） | 只读命令直接放行；写入/变更/看不清意图的要授权；**它判断不了这条命令要写哪个文件** |
| MCP 工具、`run_code` 内层调用 | **无** | 不在守卫路径上，只能靠沙箱和你自己看 diff |
| 子代理、其他会话 | 各自独立 | 不继承父会话的授权 |
| 操作系统层 | 无 | 不替代 DSH 的沙箱与审批 |

**已知能绕过它的手段**（不是没做，是机制上做不到）：`-EncodedCommand`、base64 载荷、`cmd /c`、外部脚本文件、管道进解释器，以及任何 MCP / PTC 内的调用。完整清单见 `docs/TEST-REPORT.md`。

一句话：**它能把“未经你同意就改代码”从常态变成事故；不能把它变成不可能。**

---

## 命令一览

| 你想干什么 | 命令 |
|---|---|
| 看当前状态（分级/方案/授权/判据） | `/devmentor status` |
| 看当前任务级别 | `/devmentor level` |
| 看规范全文 | `/devmentor protocol` |
| 切换教学强度（仅当前会话） | `/devmentor teaching light` / `standard` / `deep` / `off` |
| 先观察不拦截 | `/devmentor observe`（关闭：`observe off`） |
| 调 shell 策略 | `/devmentor shell off` / `deny-uncovered` / `deny-all` |
| 临时关掉本会话守卫 | `/devmentor off`（恢复：`on`） |
| 清空本会话状态 | `/devmentor reset` |
| 看/删学习记录 | `/devmentor records` / `records delete` |

模型侧的工具（它会自己调用，你不用记）：`devmentor_plan`、`devmentor_verify`、`devmentor_receipt`、`devmentor_retro`、`devmentor_ticket`、`devmentor_stop`、`devmentor_status`。

---

## 技能清单

DevMentor 提供两个**运行时技能**（不是磁盘上的 `SKILL.md`，由插件在激活时用 `ctx.skills.register()` 注册；插件停用即消失）。

### `devmentor-protocol` — 工程协作协议（规范性）

| 项 | 内容 |
|---|---|
| 用途 | 任何会改动仓库或运行环境的任务开始前加载，作为规则依据 |
| 正文来源 | `assets/protocol/code-collaboration-protocol.md` 的**逐字全文**；配置了 `protocolPath` 时改用该文件的文本 |
| 结构 | §1 红线 · §2 分级 L0–L5 · §3 方案必备 · §4 授权 · §5 实施 · §6 验证 · §7 状态用语 · §8 环境变更单 · §9 回执模板 · §10 自检 |
| 调用面 | 模型可加载（`skill`），也可在消息里写 `/devmentor-protocol` 由人直接调用 |
| 资源目录 | `assets/references/`（方案模板、回执模板、验证工作表） |
| 完整性 | 与包内 pin 的 SHA-256 比对；不一致只告警，绝不自动改写 |

### `devmentor-teaching` — 教学量规（非规范性）

| 项 | 内容 |
|---|---|
| 用途 | 约束“怎么讲”，不参与任何权限判定；与规范冲突时以规范为准 |
| 正文来源 | 内嵌在 `src/skills.js` 的 `TEACHING_CONTENT` |
| 结构 | 何时讲 · 叙事六块 · 长度与节奏 · 思考题 · 禁止项 · 参考资料 |
| 调用面 | 模型可加载，也可用 `/devmentor-teaching` 由人直接调用 |

### 技能与系统提示的分工

| 通道 | 内容 | 何时生效 |
|---|---|---|
| 系统提示段 `devmentor:collaboration-core`（order 550） | §1/§2/§4/§5/§7/§10 的原文摘录 | 每一步常驻，**不加载技能也在** |
| 系统提示段 `devmentor:teaching`（order 560） | 当前教学强度的引导规则 | 常驻；强度为 `off` 时不注入 |
| 技能 `devmentor-protocol` | 全部十条完整原文 + 模板资源 | 按需加载 |
| 技能 `devmentor-teaching` | 完整量规 | 按需加载 |

为什么两条通道都要：技能目录只投放「名称 + ≤500 字描述」，正文要模型自己决定加载；红线必须常驻，长文按需取。**关闭教学（`/devmentor teaching off`）只撤教学段，不撤协作核心段，也不关守卫。**

会话目录里还会看到 `dsh-doc`、`office*`、`diagnose-windows-sandbox-acl`，它们来自 DSH 自带包，不是本插件提供的。

### 想自己改

| 目标 | 改哪里 | 级别 |
|---|---|---|
| 改规范条文 | 改真源文件，再更新 `src/protocol.js` 的 `PINNED_SHA256` | L3（需方案 + 授权） |
| 改教学量规 | `src/skills.js` 的 `TEACHING_CONTENT` | L2 |
| 新增一个技能 | 在 `src/skills.js` 的 `registerSkills()` 里再 `register` 一条 | L2 |

---

## 分级与授权（它凭什么拦你）

| 级 | 判定 | 要方案 | 要授权 | 要变更单 |
|---|---|---|---|---|
| L0 | 只读分析 / 答疑 | 否 | 否 | 否 |
| L1 | 注释 / 文档 / 日志文字 | 报备 | 否 | 否 |
| L2 | 行为不变的整理 | 报备 | 否 | 否 |
| L3 | 任何行为变更（含 1 行判断） | ✅ | ✅ | 否 |
| L4 | 跨模块 / 配置 / DB / 部署 / 权限 | ✅ | ✅ | ✅ |
| L5 | 不可逆（删数据、覆盖产物） | ✅ | ✅ | ✅ + 二次确认 |

**授权只在一条用户消息里同时出现「方案通过 / 批准」与「可以写代码 / 开始实现」时生效**；方案版本一变，旧授权立即失效。

---

## 复盘与学习记录

任务收尾时 `devmentor_retro` 会让模型给出一段**叙事复盘**，固定六块：

| 块 | 内容 |
|---|---|
| 一句话 | 这次真正难的是什么（不是“做了什么”） |
| 一个瞬间 | 本次最险/最关键的那一刻，**必须**带原话、原输出或文件行号 |
| 一个判断 | 为什么这么选；另一条路的代价 |
| 你可能以为 | 纠正一个大概率的误解 |
| 重来一次 | 下次同类问题的第一步动作 |
| 没做完的 | 我替你做的决定，或还没验证的事 |

结构化的五段字段（核心原理/关键设计判断/潜在风险/迁移能力/知识掌握）仍**必填**，用于写入学习记录与检索；渲染出来是上面这条叙事线。`independence`（独立程度）只能取四档之一。

学习记录默认关闭：关闭时复盘照常输出，但明确写“未写入”，磁盘上不产生文件。打开后记录写到 `<DSH_HOME>/devmentor/records.jsonl`（或你配置的 `recordsDir`），**不会进项目目录**、不会联网。写入前会把 `api_key/token/password` 赋值、`Bearer`、私钥块和长串替换成 `<redacted>`——但这只是模式匹配，不要故意粘贴完整密钥。

---

## 目录

```
devmentor/
├── index.js                     # apply(ctx, config)
├── cordis.patch.yml
├── src/
│   ├── config.js                # 归一化，永不抛错
│   ├── protocol.js              # 读取、哈希、分节
│   ├── prompt.js                # 系统提示两段
│   ├── skills.js                # 运行时技能
│   ├── teaching.js              # 教学强度策略
│   ├── state.js                 # 状态机、planHash、变更单、判据、回执
│   ├── guard.js                 # 纯判定 decide + createGuard
│   ├── shell.js                 # shell 命令分类
│   ├── paths.js                 # 路径归一化与范围匹配
│   ├── detect.js                # 双条件与二次确认词表
│   ├── authorization.js         # agent/inbox/claimed 监听
│   ├── observe.js               # 显式观察期
│   ├── changes.js               # workspace/changes 追踪
│   ├── records.js               # 本地学习记录与脱敏
│   ├── commands.js              # /devmentor
│   └── tools/                   # 8 个模型工具
├── assets/protocol/             # 协议逐字 pin 副本
├── assets/references/           # 方案 / 回执 / 验证模板
├── locale/{en,zh}.json
├── docs/{DETAIL.md,TEST-REPORT.md}
├── icon.svg
└── test/                        # 127 个断言组
```

## 配置

写在 profile 的 `cordis.patch.yml` 中 `id: devmentor` 的 `config` 下。插件不导出 `Config` schema，字段由 `src/config.js` 归一化（非法值回退默认 + 一条告警，永不阻止加载）。

| 字段 | 默认 | 说明 |
|---|---|---|
| `protocolPath` | `''` | 协议真源绝对路径；空 = 包内副本 |
| `enforceMode` | `plan` | `plan` 拒绝 / `report` 只记录 / `off` 关闭 |
| `shellPolicy` | `deny-uncovered` | `off` / `deny-uncovered`（只读放行）/ `deny-all` |
| `ticketLevels` | `[L4, L5]` | 需要环境变更单的级别 |
| `teachingIntensity` | `standard` | `off` / `light` / `standard` / `deep` |
| `teachingMaxOutputLines` | `12` | 引导与复盘输出上限 |
| `onGuardError` | `deny` | 守卫自身异常时 fail-closed |
| `dualConfirm` | `false` | 文本授权之外再加一次结构化确认 |
| `recordsEnabled` / `recordsDir` | `false` / `''` | 学习记录开关与目录 |
| `observeFirstSession` | `false` | 已废弃，设 true 只产生一条告警 |
| `cardsEnabled` | `true` | 审核卡开关；关掉后全部决策改用文本 |
| `cardTimeoutMs` | `300000` | 卡片等待上限（30 秒–30 分钟），超时后卡片仍可后补 |
| `buttonAuthorizes` | `true` | 卡片“批准”即构成授权；设 `false` 则按钮只记录确认，授权仍需文本 |
| `locale`、`selfCheckInject`、`teachingAutoRetro` | — | 已登记但当前版本未生效（见「已知限制」） |

## 测试

```
node --test test
```

127 个断言组，覆盖协议完整性、配置降级、路径归一化、双条件授权、状态机、守卫全部拒绝码、shell 分类、判据四态、回执校验、复盘结构、记录脱敏。运行时测试与已知绕过清单见 `docs/TEST-REPORT.md`。

## 已知限制

- **L1/L2 报备只放行文件改动，不放行 shell 变更**：shell 绑不了路径，所以“改两个文档”的报备不该顺带解锁删除、安装、部署这类命令。
- **shell 是启发式**：绕过清单见 `docs/TEST-REPORT.md`；被绕过的命令插件看不到。
- **shell 没有路径级校验**：只能判断“要不要授权”，不能判断它写哪个文件。
- **路径按“登记时的写法”匹配**：方案写相对路径、调用用绝对路径会被判超范围（等价规则待补）。
- 子代理不继承父会话授权；MCP 与 PTC 内层不在守卫范围。
- 状态是内存态：插件重载后授权与判据丢失（失败关闭，方向安全）。
- 学习记录写在 workspace 之外，不随项目走、不进版本库。
- **审批卡依赖 Web 客户端**：headless / 无客户端时弹不出卡，会退回文本授权，不会卡住流程。
- 当前 DSH 版本不为普通插件字段生成设置页，因此没有图形配置界面。
- `locale`、`selfCheckInject`、`teachingAutoRetro` 三个配置项已登记但尚未接入实现。

## 协议完整性

- `assets/protocol/code-collaboration-protocol.md` 是逐字副本，SHA-256 记录在 `src/protocol.js` 的 `PINNED_SHA256`。
- 配置了 `protocolPath` 且与 pin 不一致时，使用配置路径的文本并告警；绝不自动改写任一文件。

## 卸载

`plugin_manager remove_bundle`。所有注册都经 `ctx.effect`，卸载即移除技能、提示段、工具与守卫；`~/.dsh/devmentor/` 下的记录与旧标记需手工删除。
