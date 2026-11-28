# DevMentor 测试报告（P1–P5）

环境：DeepSeek Harness `0.2.2-rc.5`（Electron Desktop，profile `desktop`），Cordis `4.1.0`。
单测命令：`node --test test`（在 `devmentor/` 下执行）。运行时断言通过会话内的工具调用与 `plugin_manager` / `cordis_inspect_query` 完成。

## 1 汇总

| 阶段 | 单测 | 运行时验证 | 结论 |
|---|---|---|---|
| P1 骨架与技能 | 21 通过 | 技能目录出现、`skill()` 加载全文、停用即消失 | 通过 |
| P2 守卫与授权 | 77 通过 | 未授权 `edit` 被拒（`DEVMENTOR_NO_PLAN`）；双条件授权后放行 7 个文件 | 通过 |
| P2.1 观察期修正 | 77 通过 | 重载后默认 `plan`、无自动 report；显式开关语义单测 + 一次性断言 | 通过 |
| P3 验证与回执 | 94 通过 | 无判据拒绝 `verified`、缺证据拒绝 `成立`、回执四态与降级标注 | 通过 |
| P4 复盘与记录 | 110 通过 | 五段缺一即拒；`recordsEnabled=false` 不落盘（`records.jsonl` 不存在） | 通过 |
| P5 shell 守卫 | 126 项中 125 通过、**1 项失败**（见 §4） | 尚未重载验证 | **未完成** |

## 2 P5 分类器抽样（单测）

| 命令 | 期望 | 实测 |
|---|---|---|
| `Get-Content app.log` / `ls -la` / `git status` / `git diff HEAD~1` | 只读 | 只读 |
| `node --test test` / `npm test` / `docker ps` / `docker logs api` | 只读 | 只读 |
| `Remove-Item -Recurse .dist` / `Set-Content` / `echo hi > out.txt` | 写入 | 写入 |
| `git commit` / `git checkout -- src` / `npm install` / `pnpm add` | 写入 | 写入 |
| `docker run` / `docker rm` / `mysql -e "drop table t"` / `taskkill` | 写入 | 写入 |
| `powershell -EncodedCommand …` / `cmd /c del x` / `Invoke-Expression` | 无法判定 | 无法判定 |
| `Get-Content a.log; Remove-Item b.log` | 写入（最坏段决定） | 写入 |
| `Get-Content a.log \| cmd /c more` | 无法判定 | 无法判定 |

守卫行为抽样：未授权只读 → 放行；未授权写入 → `DEVMENTOR_NO_PLAN`；已登记未授权 → `DEVMENTOR_NOT_AUTHORIZED`；已授权写入 → 放行；L4 无变更单 → `DEVMENTOR_TICKET_REQUIRED`；`shellPolicy: off` → 全放行（write/edit 仍拦）；`deny-all` → 只读也要授权；report 模式 → 只记录。

## 3 已知绕过（插件看不到或分不出来的）

1. `-EncodedCommand`、base64 解码执行、`Invoke-Expression`：分类器已尽量拒绝，但编码后的载荷在文本层不可读。
2. `cmd /c`、外部脚本文件（`pwsh -File x.ps1`）：只看到调用，看不到脚本内容。
3. 管道进解释器（`… | pwsh`）：已按“无法判定”处理，但任意解释器组合无法穷举。
4. MCP 工具、PTC `run_code` 内层调用：不在 `tools.guard` 的路径上。
5. 参数文件/环境变量间接传递命令：分类器只看命令字符串。
6. shell **没有路径级校验**：无法判断命令会写哪个文件，也无法与方案登记的 `files[]` 比对。

## 4 当前失败项

- 用例：`test/guard.test.mjs` → `non-mutation tools always pass`。
- 现象：该用例把 `pwsh` 列为“非 mutation 工具”，断言空参数调用应放行；P5 后 `pwsh` 属于 shell 守卫范围，空命令按 `DEVMENTOR_BAD_TARGET` 拒绝（fail-closed）。
- 判定：**用例已过时，不是实现缺陷**；但该文件不在 P5 方案登记的改动清单内，因此本轮未修改。
- 处理建议：授权把 `pwsh` 从该断言列表移除，并补一条“空命令被拒”的断言（1 行级改动）。

## 5 未覆盖

- `recordsEnabled: true` 的真实写入路径（需改 profile 配置，属 L4）。
- `/devmentor` 各子命令的实际执行（需用户在输入框操作）。
- 真实 diff 回执端到端（需在插件已加载后修改文件并生成回执）。
- 插件重载/应用重启后的状态恢复（设计上授权不保留，失败关闭）。
