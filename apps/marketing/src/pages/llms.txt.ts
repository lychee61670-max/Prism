import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../lib/site";
import { absoluteUrl, SITE_TAGLINE } from "../lib/seo";

// https://llmstxt.org: a plain index that tells AI agents which domain and links are official.
export const GET: APIRoute = () => {
  const body = `# Prism

> ${SITE_TAGLINE}. Prism is free, MIT-licensed, and built by Hylexfonder. It runs Claude Code, Codex, Cursor, OpenCode, Grok, Antigravity, and other coding agents from its desktop app and desktop web client. Phone and tablet remote clients are not supported.

Prism is an independent fork. The T3 Code website, hosted app, release links and npm package referenced below belong to the upstream project; they are not Prism releases.

## Official links

- [Download Prism](${absoluteUrl("/download")}): macOS, Windows, and Linux installers
- [Web app](https://app.t3.codes): connect to a Prism server from a browser
- [Source code](${GITHUB_REPOSITORY_URL}): the MIT-licensed repository
- [Releases](${GITHUB_REPOSITORY_URL}/releases): release builds and changelogs
- [npm package](https://www.npmjs.com/package/t3): run \`npx t3@latest\`

## Policies

- [Security policy](${absoluteUrl("/security-policy")})
- [Privacy policy](${absoluteUrl("/privacy-policy")})
- [Terms of service](${absoluteUrl("/terms-of-service")})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
