# Military Voices AI discovery

## Audit and release boundaries
At 4a6b2110 PodcastHosting already includes RSS & Distribution. Coordinate with open draft #2 before merging. Keep its feed, settings and directory operations intact. server/site.ts serves bot cards and a six-hour sitemap for bio sites. Those pages and Ask My Show can use feed imports and processed transcripts. Neither processing nor retrieval is a public reuse grant. Do not republish their chunks, inferred people, chapters or timestamps. Hosting uses .ai for stable feeds/audio and www.militaryvoices.io for pages. Podcast downloads and app hits cannot establish AI search referrals. Existing connector/mcp.ts serves authenticated accounts including Discovery. Never inherit its permissions.

## Public pages and creator controls
In Podcast → RSS & Distribution → AI Visibility, show eligibility, explicit per-episode public search and MCP rights consent, withdrawal and a source link. Default off. Require a live hosted recording, titled active show, public RSS publication and plain creator notes. Exclude imported shows, external audio and redirects. Bind consent to owner and content. Recheck on every anonymous request. Edits require fresh consent. Revocation removes first-party results immediately, although third-party caches can persist. Review old bio-site exposure separately.
Serve identical accessible HTML to browsers and crawlers, with canonical series and episode links, PodcastEpisode and PodcastSeries JSON-LD and a fresh sitemap. Retain existing robots exclusions and training policy. Never claim external indexing. Use episode-start playback until approved timed text and rendered audio offsets can be verified. Later add independently approved people, chapters, excerpts and measured referral events.

## Public MCP
Separate stateless Streamable HTTP endpoint. Offer a bounded read-only metadata search with source links using the identical public projection. No private tools, credentials, user context, transcripts or arbitrary URL reads. No new grants or app submission. Authenticated creator actions require separate review.

## Release gates
Exercise anonymous GET, canonical and robots rules, XML, browser playback controls, owner-only grant and withdrawal, invalidated metadata and nonpublic fixtures. Test initialize, tools/list and tools/call with negative authorization cases. Verify using an isolated staging account before launch. Check query cost and edge rate limits before broad rollout. Andrew must approve merge and deployment.
