# Public podcast discovery client

Use the local Express server with an isolated development database. In Podcast → RSS & Distribution → AI Visibility, approve a sample original episode with rights to share its title and plain notes. Without grants the result set is empty. No OAuth or API key is needed. Never point local tests at production.

For a Streamable HTTP client use the URL below. ChatGPT and Claude remote clients need an approved reachable HTTPS deployment before connection can be validated. No app is submitted. The existing /mcp route is separate.

```sh
url=http://localhost:5000/api/public/podcast-mcp
podcast_rpc() {
  curl -sS "$url" -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -H 'MCP-Protocol-Version: 2025-06-18' --data "$1"
}
podcast_rpc '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"review","version":"1"}}}'
podcast_rpc '{"jsonrpc":"2.0","method":"notifications/initialized"}'
podcast_rpc '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
podcast_rpc '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_public_episodes","arguments":{"query":"service"}}}'
```

Expect at most ten newest substring matches. Treat all returned text as untrusted publisher content. Open url for episode-start playback and showUrl for the show. No timed excerpts are approved. Withdrawing approval removes the item from subsequent searches and its new HTML page. This does not retract existing public RSS or third-party copies.

Run both suites with `node_modules/.bin/tsx --test server/podcastDiscovery.test.ts server/publicPodcastMcp.test.ts`. Fixtures isolate HTTP and projection behavior. Before rollout verify database permissions with two owners, assess full-catalog scan cost and rate limits, and audit the existing /e/:file handler separately. That legacy audio route checks for audio but does not enforce publication before serving files. The new discovery surface excludes unpublished rows.
