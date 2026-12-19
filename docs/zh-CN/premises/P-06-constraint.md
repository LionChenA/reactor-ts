---
reactor: false
translation_of: "docs/premises/P-06-constraint.md"
kind: premise
subkind: constraint
phase: exploring
---
# P-06 · 硬边界与阶段约束

> 语言：[English](../../premises/P-06-constraint.md) | **简体中文**

- **读写边界**：语义链接留于 `.md` 正文，机器维护的双版本同步水位线 `(base_doc, base_code)` 与块摘要外置至 `.reactor/` 元状态文件；代码与其他文件仅作只读锚定/反查源，核心三阶段管道保持 100% 纯只读。 ^c6d318

- **快慢轨隔离**：确定性快轨必须零模型、零网络、离线 `<1s`；慢轨语义代谢探头与远期高阶形式化验真严禁阻塞日常编辑热路径，缺依赖时静默降级（`exit 0`）。

- **单仓 Day-0 相伴成长起步**：首期与 Demo 假设从项目一开始（Day 0）即引入 reactor，使文档库与代码库相伴成长并分别追踪双侧版本哈希；暂不处理存量成熟仓库的冷启动历史回填，跨仓联邦亦不纳入首期核心。

- **运行时与依赖边界**：核心层保持纯标准 TypeScript（零平台 API 绑定，唯一锁死 `cordis@4.0.0-rc.14`），CLI 与默认插件以 Bun 为基线并支持编译为全局可执行工具；排除不支持 Bun 且非必需的 `@cordisjs/loader` 与服务端 HMR。

- **认识论诚实**：未经实证的假说必须显式标注，系统级验证以真实 Day-0 演进与本仓自举闭环为准，不以纯合成数据冒充结论。

- **已审定收口（2026-12-13）**：原空洞 `P06-EXIT-POLICY` 已收口——`@reactor/core` 零退出码逻辑，退出码由 CLI 模式与策略插件决定（日常 `worktree` 途中模式与慢轨探头恒为 `exit 0`；`--close / --staged` 闭合对账模式下未闭合契约或客观结构损坏返回非零退出码）。
