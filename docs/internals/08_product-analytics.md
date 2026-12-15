# Privacy and diagnostics

Relay removes all telemetry: product analytics (`AnalyticsService` and its call sites), hashed
owner/device identity parameters, agent feedback delivery, browser client tracing, the server OTLP
trace proxy, relay tracing export, and OTLP exporters for traces, metrics, and logs.

Local logs, trace files, and resource diagnostics stay on-machine and never export over the network.
