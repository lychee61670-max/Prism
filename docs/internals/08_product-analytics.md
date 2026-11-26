# Privacy and diagnostics

Prism removes upstream product analytics, identity discovery, agent feedback submission, and
relay-specific telemetry exporters. `AnalyticsService` remains a no-op compatibility boundary for
provider and RPC integrations. Old telemetry opt-ins and embedded relay credentials must never
re-enable upstream delivery.

Local diagnostics and explicitly configured OpenTelemetry receivers are separate from product
analytics. Keep those paths working; do not disable general observability to suppress product
analytics. Mobile client source is retained for compatibility but is not a supported Prism surface.
