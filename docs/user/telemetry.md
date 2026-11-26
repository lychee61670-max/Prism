# Privacy and diagnostics

Prism does not send product usage events, hashed account or installation identities, automatic
crash reports, or agent feedback to the upstream T3 Code developer, PostHog, or Axiom. Legacy
telemetry flags and embedded relay tracing credentials cannot turn those exporters back on.

Local logs, resource monitoring, and diagnostics remain available for troubleshooting. If you
configure your own OpenTelemetry receiver, diagnostics go to that receiver. Review the logs before
sharing them, as diagnostic traces may contain paths and error details.

This does not stop requests needed for a feature you use, such as a model provider, account login,
updates, or desktop/web remote connections. Phone and tablet remote clients are not supported.

## Export diagnostics to your own receiver

To send traces, metrics, or logs to an OpenTelemetry receiver, open
**Settings > Maintenance > Diagnostics**, select an environment, and enter each signal's OTLP HTTP
endpoint under **OpenTelemetry export** (for example `http://localhost:4318/v1/traces`). Save, then
restart that environment's server. The receiver must be reachable from the server's machine.
**Test** sends an empty export from the server to check an endpoint before or after you save it;
saved endpoints are checked when the section opens. Checks send authentication headers only to
the signal's currently running endpoint and do not follow redirects. To check a new endpoint
that requires authentication, save it and restart the server first.

`T3CODE_OTLP_*_URL` and standard `OTEL_EXPORTER_OTLP_*` environment variables override the saved
settings. An overridden signal shows **Set by environment** and names the variable that set it, and its
**Test** checks the running endpoint instead of the field. For endpoints saved here or set with `T3CODE_OTLP_*_URL`, set `T3CODE_OTLP_HEADERS` for
receivers that need authentication and `T3CODE_OTLP_PROTOCOL=http/protobuf` for receivers that do
not accept JSON. An endpoint set with `OTEL_EXPORTER_OTLP_*` takes its headers and protocol from
`OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_EXPORTER_OTLP_PROTOCOL` instead.
