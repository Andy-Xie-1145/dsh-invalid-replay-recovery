# DSH 历史推理标记清理（0.2.0）

[English](README.md) | 简体中文

目标运行环境：DeepSeek Harness 0.4.0-rc.2（Web 前端）。官方 npm 尚未发布不带后缀的 0.4.0，因此不提前声明正式版兼容；0.3.0-rc.5 请使用 v0.1.1。独立本地插件，不修改 DSH 的程序文件。

## 安装

先确认自己的 DSH 版本和实际 profile。通过 DSH 的插件管理添加本地目录，选择解压或克隆后包含 package.json 的文件夹。

如果使用官方 CLI、且实际 profile 名为 web，可运行：

```powershell
dsh plugin --profile web add "<插件目录>"
```

其他 profile 应替换 web 为自己实际使用的名称。按该版本插件管理界面提示重新加载。卸载示例：`dsh plugin --profile web remove dsh-invalid-replay-recovery`。

## 三种触发方式

1. **自动修复**：OpenAI Responses / Codex Responses / Azure OpenAI Responses 请求出现不区分大小写的 `invalid_request_error`，或被网关包裹的 encrypted content 无法验证、item_id 不匹配错误，且请求存在当前路由可重放的推理标记时，清理本次重试历史副本，然后最多重试一次。若已输出任何流式内容、涉及无法安全保持工具关联、认证/限流错误或其他状态不合适，不自动重试。不是原消息删除。重试是新的上游请求，供应商可能计费，不能保证免费。
2. **手动清理**：在当前会话顶部标题栏右侧的工具区，有一个低存在感的“清理历史推理标记”按钮，平时文字弱化，悬停时才较明显。第一次点击会在按钮下方打开浮动确认层，提供确认和取消；取消无操作。只有当前会话的授权用户确认、会话空闲时，才记录该会话的清理分界。之前的历史标记不再用于后续请求，新产生的标记继续正常使用。
3. **模型切换**：读取 DSH 原生 `model/selection` 和 `request/header` 会话事件，按真实主会话的 provider/model 改变记录分界。A→B→A 不恢复旧标记。仅修改推理强度或辅助模型调用不会触发清理。

本插件不删除对话、普通消息、工具内容和工具关联，不解密、输出或修改已保存的密文；仅对发送副本实施清理，必要时统一移除供应商专属关联后缀。手动分界作为小型、可忽略的 session plugin record 保留；卸载后插件不再处理它。自动错误重试本身不写持久分界。若当前请求没有可重放标记，则不做无意义重试。不新增模型工具，不改变权限、审批或供应商设置。

## 验证

普通独立测试（在目录内运行）：

```powershell
node --test test.mjs cutoff-test.mjs client-test.mjs
```

另外提供 native-test.mjs 和 native-session-test.mjs：需要本机有真实 0.4.0-rc.2 的项目依赖作为测试入口。具体参数见各文件开头；合成上游不触发真实付费请求。运行示例：`node native-test.mjs <DSH主程序入口绝对路径>`、`node native-session-test.mjs <DSH主程序入口绝对路径>`（路径含空格请加引号）。0.2.0 跟随 0.4.0 新的 agent/request-finish waterfall，通过 config.provider 识别模型请求，防止耗尽恢复预算后旧 retry hook 失效导致额外收费请求。0.1.1 修复本地链接安装时的依赖解析：自动寻找真实 DSH Host 的 session-store，且只接受拥有当前 Session 实例的模块，不额外安装同包的第二份实例。0.2.0 实测：25 项普通测试通过；真实 0.4.0-rc.2 Cordis/LlmRuntime（包括 Agent 使用的 preparedCall 入口）、新 request-finish waterfall 的有序短路、真实 SessionStore/AgentModel 会话事件与手动记录重建均通过。独立临时 DSH_HOME 使用官方 CLI 安装后版本门槛和组合配置通过，真实 Web 启动后配对 HTTP 200、加载清单含插件 client.js、RPC 对无效测试会话拒绝写入。未调用任何付费模型。已实际复现旧版链接导入 ERR_MODULE_NOT_FOUND；新版通过生产 RPC 注册路径写入并读回。真实会话用 array-backed 临时存储，不等同真实用户 JSONL 重启复验；前端用官方模块/slot 契约加合成渲染测试验证，尚未安装到用户实际 DSH Web GUI 点击验收。没有修改用户现有 DSH 或运行 Windows Sandbox。

本地插件使用纯 JavaScript，无需另行构建。正式使用前，建议在独立测试 profile 确认插件发现、按钮显示及确认流程；真实上游是否接受清理副本取决于网关/供应商。

## License

[MITNC-1.0 (MIT + NO CLAUDE)](LICENSE)，根据 [官方原文](https://github.com/the-shop/mitnc/blob/main/versions/MITNC-1.0/LICENSE) 授权；不是 OSI 开源许可证。
