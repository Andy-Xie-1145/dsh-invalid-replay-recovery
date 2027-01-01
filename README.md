# DSH Historical Reasoning Marker Recovery (0.2.0)

English | [简体中文](README.zh-CN.md)

Target environment: DeepSeek Harness 0.4.0-rc.2 (Web frontend). The official npm release of DSH 0.4.0 without a suffix has not been published yet, so compatibility with the final 0.4.0 release is not declared in advance; use v0.1.1 for DSH 0.3.0-rc.5. This standalone local plugin does not modify DSH program files.

## Installation

Verify your DSH version and actual profile name first. In DSH's plugin manager, add a local directory and select the extracted or cloned folder containing `package.json`.

With the official CLI, if your profile is named `web`, run:

```powershell
dsh plugin --profile web add "<plugin-directory>"
```

For a different profile, replace `web` with its actual name. Reload as directed by your version of DSH's plugin manager. To uninstall, for example: `dsh plugin --profile web remove dsh-invalid-replay-recovery`.

## Three triggers

1. **Automatic recovery:** When an OpenAI Responses, Codex Responses, or Azure OpenAI Responses request receives a case-insensitive `invalid_request_error`, or a gateway-wrapped error indicating encrypted content could not be verified or an item ID does not match, and the request contains reasoning markers that the current route could replay, the plugin clears a copy of the historical markers and retries at most once. It does not retry after any streaming output, if tool-call correlation cannot be preserved safely, or for authentication, rate-limit, or other inappropriate errors. Original messages are not deleted. A retry is a new upstream request and the provider may charge for it; free retries are not guaranteed.
2. **Manual cleanup:** A low-emphasis "Clear historical reasoning markers" action sits in the right-side utility area of the current conversation's top title bar. Its text stays muted until hovered, when it becomes more noticeable. The first click opens a floating confirmation panel below the button with Confirm and Cancel options; cancel has no effect. Only when an authorized user confirms and the session is idle does the plugin record that session's cleanup cutoff. Historical markers before that cutoff will not be replayed in future requests, while newly generated markers continue to work normally.
3. **Model switches:** The plugin reads native DSH `model/selection` and `request/header` session events to record cutoffs when the main session's provider or model genuinely changes. Switching A → B → A does not restore old markers. Changing reasoning effort alone or making an auxiliary model call does not trigger cleanup.

The plugin does not delete conversations, ordinary messages, tool content, or tool associations. It does not decrypt, expose, or modify stored ciphertext. It cleans only an outgoing copy and removes provider-specific correlation suffixes consistently when necessary. Manual cutoffs are stored as small, ignorable session plugin records; uninstalling the plugin stops processing them. Automatic error recovery itself does not save a persistent cutoff. Requests without replayable markers are not retried unnecessarily. The plugin registers no additional model tools and does not alter permissions, approval settings, or provider configuration.

## Verification

Run the standalone tests from the plugin directory:

```powershell
node --test test.mjs cutoff-test.mjs client-test.mjs
```

The provided `native-test.mjs` and `native-session-test.mjs` also require actual 0.4.0-rc.2 project dependencies as the test entry point. See the beginning of each file for arguments; their synthetic upstream does not make real paid requests. Example commands: `node native-test.mjs <absolute-path-to-DSH-host-entry>` and `node native-session-test.mjs <absolute-path-to-DSH-host-entry>` (quote paths containing spaces).

Version 0.2.0 follows DSH 0.4's new `agent/request-finish` waterfall and identifies model requests through `config.provider`, preventing an exhausted recovery budget from falling through to the old retry hook and causing extra billable requests. Version 0.1.1 fixes dependency resolution for local linked installations: it finds the real DSH host's session-store and accepts only the module that owns the current Session instance, without installing a second copy of the package.

0.2.0 verification: 25 standalone tests passed; real DSH 0.4.0-rc.2 Cordis/LlmRuntime (including the `preparedCall` entry used by Agents), ordered short-circuiting of the new `request-finish` waterfall, and real SessionStore/AgentModel session events and manual record reconstruction all passed. An isolated temporary DSH_HOME installed through the official CLI passed the version gate and composition checks; after a real Web startup the paired HTTP returned 200, the loaded manifest included the plugin's `client.js`, and RPC rejected writes for an invalid test session. No paid model was called. The old linked import's `ERR_MODULE_NOT_FOUND` was reproduced; the new production RPC registration path successfully writes and reads back the record. Real session tests used temporary array-backed storage, not a restart against a user's actual JSONL profile. The frontend was tested using the official module/slot contract and synthetic rendering; it has not yet been clicked and accepted in the user's actual DSH Web GUI. No existing user DSH installation was modified, and Windows Sandbox was not used.

The local plugin is plain JavaScript and requires no separate build. Before relying on it, use a separate test profile to confirm plugin discovery, button visibility, and the confirmation flow. Whether a real upstream accepts the cleaned request copy depends on the gateway/provider.

## License

[MITNC-1.0 (MIT + NO CLAUDE)](LICENSE), licensed under the [official text](https://github.com/the-shop/mitnc/blob/main/versions/MITNC-1.0/LICENSE). This is not an OSI-approved open-source license.
