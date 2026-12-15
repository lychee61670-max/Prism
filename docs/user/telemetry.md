# Privacy and diagnostics

Relay does not send telemetry, product usage events, hashed account or installation identities,
automatic crash reports, agent feedback, or OpenTelemetry exports to any remote endpoint.

Local logs, resource monitoring, and diagnostics stay on your machine for troubleshooting. Review
local logs before sharing them, as diagnostic traces may contain paths and error details.

This does not stop requests needed for a feature you use, such as a model provider, MCP servers,
account login, updates, or remote connections.
