# Security and privacy

Run this launcher only on a trusted computer. The extension listens on loopback and
uses a random token stored in its local data directory. The separate Chromium
debugging port (default 9333) gives clients control over the desktop UI. The
extension token does **not** protect this port. Do not forward or expose it.
Exit ZCode to stop debugging.

Starting the launcher installs a user plugin and registers a local MCP server.
Agents with access can create drafts and submit messages in local projects.
Use `--no-send` or MCP `send: false` to preview. Submitted prompts are processed
by ZCode and may be sent to the configured model provider. The task index is
opened read-only. The configuration backup may contain other services' secrets.

Keep bridge.json, config files, backups, prompts and personal paths out of issues.
For sensitive reports, use GitHub private vulnerability reporting when available.
