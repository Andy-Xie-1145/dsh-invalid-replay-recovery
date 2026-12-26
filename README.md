# DSH Historical Reasoning Marker Recovery (0.1.1)

English | [简体中文](README.zh-CN.md)

Target environment: DeepSeek Harness 0.3 series (Web frontend). This is a standalone local plugin that does not modify DSH program files.

## Compatibility

- **Verified release:** DSH 0.3.0-rc.5, using Node.js v26.15.1 on Windows. The package currently pins this exact DSH release; other 0.3.x releases are intended targets, not verified supported releases.
- **DSH 0.2.x is intentionally unsupported.** There is no legacy compatibility layer or downgrade path.
- The automatic error recovery is scoped to OpenAI Responses, Codex Responses, and Azure OpenAI Responses. It does not assume that Chat Completions or unrelated adapters have native encrypted reasoning replay. The manual and model-switch cutoffs use native DSH session events and do not depend on a particular model name or gateway.
- The host resolver uses Node's standard module resolution and checks that the session-store module owns the actual Session instance. There are no hard-coded installation directories, model aliases, or project-specific credentials. Linux, macOS, packaged desktop hosts, and other profile configurations have not been tested; the Web frontend is the supported UI target.

## Installation

Verify your DSH version and actual profile name first. In DSH's plugin manager, add a local directory and select the extracted or cloned folder containing `package.json`.

With the official CLI, if your profile is named `web`, run:

```powershell
dsh plugin --profile web add "<plugin-directory>"
```

For a different profile, replace `web` with its actual name. Reload as directed by your version of DSH's plugin manager. To uninstall, for example: `dsh plugin --profile web remove dsh-invalid-replay-recovery`.

## Three triggers

1. **Automatic recovery:** When an OpenAI Responses, Codex Responses, or Azure OpenAI Responses request receives a case-insensitive `invalid_request_error`, or a gateway-wrapped error indicating encrypted content could not be verified or an item ID does not match, and the request contains reasoning markers that the current route could replay, the plugin clears a copy of the historical markers and retries at most once. It does not retry after any streaming output, if tool-call correlation cannot be preserved safely, or for authentication, rate-limit, or other inappropriate errors. Original messages are not deleted. A retry is a new upstream request and the provider may charge for it; free retries are not guaranteed.
2. **Manual cleanup:** The current conversation's input toolbar contains a "Clear historical reasoning markers" button. The first click opens confirmation and cancel options; cancel has no effect. Only when an authorized user confirms and the session is idle does the plugin record that session's cleanup cutoff. Historical markers before that cutoff will not be replayed in future requests, while newly generated markers continue to work normally.
3. **Model switches:** The plugin reads native DSH `model/selection` and `request/header` session events to record cutoffs when the main session's provider or model genuinely changes. Switching A → B → A does not restore old markers. Changing reasoning effort alone or making an auxiliary model call does not trigger cleanup.

The plugin does not delete conversations, ordinary messages, tool content, or tool associations. It does not decrypt, expose, or modify stored ciphertext. It cleans only an outgoing copy and removes provider-specific correlation suffixes consistently when necessary. Manual cutoffs are stored as small, ignorable session plugin records; uninstalling the plugin stops processing them. Automatic error recovery itself does not save a persistent cutoff. Requests without replayable markers are not retried unnecessarily. The plugin registers no additional model tools and does not alter permissions, approval settings, or provider configuration.

## Verification

Run the standalone tests from the plugin directory:

```powershell
node --test test.mjs cutoff-test.mjs client-test.mjs
```

The provided `native-test.mjs` and `native-session-test.mjs` also require actual 0.3.0-rc.5 project dependencies as the test entry point. See the beginning of each file for arguments. Their synthetic upstream does not make real paid requests. Example commands: `node native-test.mjs <absolute-path-to-DSH-host-entry>` and `node native-session-test.mjs <absolute-path-to-DSH-host-entry>` (quote paths containing spaces).

Version 0.1.1 fixes dependency resolution for local linked installations. It finds the real DSH host's session-store and accepts only the module that owns the current Session instance, without installing a second copy of the package.

Verified results: 25 standalone tests passed. Two integrations also passed, covering automatic recovery through real Cordis/LlmRuntime with a synthetic upstream, and native SessionStore/AgentModel events with manual record reconstruction. The old linked import's `ERR_MODULE_NOT_FOUND` was reproduced; the new production RPC registration path successfully writes and reads back the record. The real Session test used temporary array-backed storage, not a restart against a user's actual JSONL profile. The frontend was tested using the official module/slot contract and synthetic rendering; installation and clicks in the user's actual DSH Web GUI have not yet been tested. No existing user DSH installation was modified, and Windows Sandbox was not used.

The local plugin is plain JavaScript and requires no separate build. Before relying on it, use a separate test profile to confirm plugin discovery, button visibility, and the confirmation flow. Whether a real upstream accepts the cleaned request copy depends on the gateway/provider.

## License

[MITNC-1.0 (MIT + NO CLAUDE)](LICENSE), licensed under the [official text](https://github.com/the-shop/mitnc/blob/main/versions/MITNC-1.0/LICENSE). This is not an OSI-approved open-source license.
