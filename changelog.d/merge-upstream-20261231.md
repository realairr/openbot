### Changed

- This version includes OpenBot 0.98.0. The additions of this fork stay, for example the Chats and Subagents sections, lean mode, "used" instead of "left" in the usage limits and no folding of long messages.
- The usage card shows the Mistral week and month limits that Mistral Vibe reports. When Vibe reports none, OpenBot reads the monthly percentage from chat.mistral.ai, as before.
- If you use a joined server, update the two computers. An older version of this fork does not see the Cursor fast setting or the larger agent list of this version.

### Added

- Tell an agent to use a provider until its limit resets. The agent can now read how much of each limit is left and when it resets, for providers such as Claude, Codex, Mistral and OpenRouter, and it can give work to a model of that provider.
