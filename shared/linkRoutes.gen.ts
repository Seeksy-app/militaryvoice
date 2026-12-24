// Written by scripts/link-routes.mjs from client/src/App.tsx and vercel.json. Don't edit: run the script.
// The boot check fails if this differs from either file (PM, 18 Dec).
export type ClientRoute = { path: string; nest: boolean };
export type VercelRule = { source: string; destination: string; has?: { type: string; key?: string; value?: string }[]; status?: number };
export const CLIENT_ROUTES: ClientRoute[] = [
 {
  "path": "/",
  "nest": false
 },
 {
  "path": "/marathon",
  "nest": false
 },
 {
  "path": "/event/:slug/agenda",
  "nest": false
 },
 {
  "path": "/event/:slug/schedule",
  "nest": false
 },
 {
  "path": "/event/:slug",
  "nest": false
 },
 {
  "path": "/events",
  "nest": false
 },
 {
  "path": "/schedule",
  "nest": false
 },
 {
  "path": "/agenda",
  "nest": false
 },
 {
  "path": "/radio/embed",
  "nest": false
 },
 {
  "path": "/radio",
  "nest": false
 },
 {
  "path": "/radio/book",
  "nest": false
 },
 {
  "path": "/live-from-anywhere",
  "nest": false
 },
 {
  "path": "/digital-bureau",
  "nest": false
 },
 {
  "path": "/digital-experience",
  "nest": false
 },
 {
  "path": "/booth/:id",
  "nest": false
 },
 {
  "path": "/dx/program",
  "nest": false
 },
 {
  "path": "/faq",
  "nest": false
 },
 {
  "path": "/review",
  "nest": false
 },
 {
  "path": "/help",
  "nest": false
 },
 {
  "path": "/discover",
  "nest": false
 },
 {
  "path": "/promo/discovery",
  "nest": false
 },
 {
  "path": "/find",
  "nest": false
 },
 {
  "path": "/help/youtube",
  "nest": false
 },
 {
  "path": "/help/facebook",
  "nest": false
 },
 {
  "path": "/help/zoom",
  "nest": false
 },
 {
  "path": "/help/zoom-story",
  "nest": false
 },
 {
  "path": "/help/podcast",
  "nest": false
 },
 {
  "path": "/help/studio",
  "nest": false
 },
 {
  "path": "/help/rooms",
  "nest": false
 },
 {
  "path": "/help/booth",
  "nest": false
 },
 {
  "path": "/help/library",
  "nest": false
 },
 {
  "path": "/help/postify",
  "nest": false
 },
 {
  "path": "/help/account",
  "nest": false
 },
 {
  "path": "/help/smartlink",
  "nest": false
 },
 {
  "path": "/help/guests",
  "nest": false
 },
 {
  "path": "/help/stats",
  "nest": false
 },
 {
  "path": "/help/:slug",
  "nest": false
 },
 {
  "path": "/policy",
  "nest": false
 },
 {
  "path": "/privacy",
  "nest": false
 },
 {
  "path": "/terms",
  "nest": false
 },
 {
  "path": "/prepare",
  "nest": false
 },
 {
  "path": "/platform",
  "nest": false
 },
 {
  "path": "/about-us",
  "nest": false
 },
 {
  "path": "/podcast-one-pitch",
  "nest": false
 },
 {
  "path": "/headshot/:token",
  "nest": false
 },
 {
  "path": "/watchfloor",
  "nest": false
 },
 {
  "path": "/studio-platform",
  "nest": false
 },
 {
  "path": "/about",
  "nest": false
 },
 {
  "path": "/event/:slug/about",
  "nest": false
 },
 {
  "path": "/studio/composite",
  "nest": false
 },
 {
  "path": "/room/composite/:k",
  "nest": false
 },
 {
  "path": "/studio/control",
  "nest": false
 },
 {
  "path": "/watch",
  "nest": false
 },
 {
  "path": "/keepsake",
  "nest": false
 },
 {
  "path": "/2027",
  "nest": false
 },
 {
  "path": "/rethink",
  "nest": false
 },
 {
  "path": "/text-alerts",
  "nest": false
 },
 {
  "path": "/survey/:token",
  "nest": false
 },
 {
  "path": "/guest-invite/:token",
  "nest": false
 },
 {
  "path": "/podcast-one-press-release",
  "nest": false
 },
 {
  "path": "/magazine",
  "nest": false
 },
 {
  "path": "/creator-edition",
  "nest": false
 },
 {
  "path": "/military-travel-benefits",
  "nest": false
 },
 {
  "path": "/magazine/:slug",
  "nest": false
 },
 {
  "path": "/event/:slug/watch",
  "nest": false
 },
 {
  "path": "/directory",
  "nest": false
 },
 {
  "path": "/directory/:slug",
  "nest": false
 },
 {
  "path": "/podcast/:slug",
  "nest": false
 },
 {
  "path": "/stream-in",
  "nest": false
 },
 {
  "path": "/room",
  "nest": false
 },
 {
  "path": "/room/join/:token",
  "nest": false
 },
 {
  "path": "/my-studio",
  "nest": false
 },
 {
  "path": "/my-studio/join/:token",
  "nest": false
 },
 {
  "path": "/studio",
  "nest": false
 },
 {
  "path": "/green-room",
  "nest": false
 },
 {
  "path": "/greenroom",
  "nest": false
 },
 {
  "path": "/event/:slug/studio",
  "nest": false
 },
 {
  "path": "/admin/radio-ros",
  "nest": false
 },
 {
  "path": "/admin/help-desk",
  "nest": false
 },
 {
  "path": "/admin",
  "nest": false
 },
 {
  "path": "/admin/e/:id",
  "nest": false
 },
 {
  "path": "/admin/e/:id/:tab",
  "nest": false
 },
 {
  "path": "/admin/:tab",
  "nest": false
 },
 {
  "path": "/live",
  "nest": true
 },
 {
  "path": "/national-military-podcast-day",
  "nest": false
 },
 {
  "path": "/sponsor",
  "nest": false
 },
 {
  "path": "/for-brands",
  "nest": false
 },
 {
  "path": "/tour",
  "nest": false
 },
 {
  "path": "/pricing",
  "nest": false
 },
 {
  "path": "/features",
  "nest": false
 },
 {
  "path": "/connect",
  "nest": false
 },
 {
  "path": "/black-friday",
  "nest": false
 },
 {
  "path": "/vfw",
  "nest": false
 },
 {
  "path": "/host/dashboard",
  "nest": false
 },
 {
  "path": "/host/dashboard/:tab",
  "nest": false
 },
 {
  "path": "/dash",
  "nest": false
 },
 {
  "path": "/dash/:tab",
  "nest": false
 },
 {
  "path": "/:handle/family/:key",
  "nest": false
 },
 {
  "path": "/:handle/brands",
  "nest": false
 },
 {
  "path": "/:handle/live",
  "nest": false
 },
 {
  "path": "/:handle/book/b/:token",
  "nest": false
 },
 {
  "path": "/:handle/book",
  "nest": false
 },
 {
  "path": "/:handle/show",
  "nest": false
 },
 {
  "path": "/:handle/show/:slug",
  "nest": false
 },
 {
  "path": "/:handle",
  "nest": false
 }
];
export const VERCEL_REDIRECTS: VercelRule[] = [
 {
  "source": "/room",
  "destination": "/my-studio",
  "status": 301
 },
 {
  "source": "/room/join/:token",
  "destination": "/my-studio/join/:token",
  "status": 301
 },
 {
  "source": "/help/rooms",
  "destination": "/help/studio",
  "status": 301
 },
 {
  "source": "/help/facebook",
  "destination": "/help/go-live-on-facebook",
  "status": 301
 },
 {
  "source": "/help/zoom-story",
  "destination": "/help/connect-zoom",
  "status": 301
 },
 {
  "source": "/((?:feed|e)/.*)",
  "destination": "https://www.militaryvoices.ai/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militaryvoice\\.ai"
   }
  ],
  "status": 308
 },
 {
  "source": "/((?!api/|s/|og/|go/|feed/|e/).*)",
  "destination": "https://www.militaryvoices.io/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militaryvoice\\.ai"
   }
  ],
  "status": 308
 },
 {
  "source": "/((?!robots\\.txt$|sitemap\\.xml$).+)",
  "destination": "https://www.militaryvoices.io/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militarycreatoreconomy\\.com"
   }
  ],
  "status": 307
 },
 {
  "source": "/((?!api/|assets/|s/|og/|go/|m/|feed/|e/|mcp$|oauth/|\\.well-known/|sw\\.js$|manifest\\.webmanifest$).*)",
  "destination": "/api/move/carry?to=/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militaryvoices\\.ai"
   },
   {
    "type": "cookie",
    "key": "mv_host_session"
   }
  ],
  "status": 307
 },
 {
  "source": "/((?!api/|assets/|s/|og/|go/|m/|feed/|e/|mcp$|oauth/|\\.well-known/|sw\\.js$|manifest\\.webmanifest$).*)",
  "destination": "/api/move/carry?to=/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militaryvoices\\.ai"
   },
   {
    "type": "cookie",
    "key": "mv_admin_session"
   }
  ],
  "status": 307
 },
 {
  "source": "/((?!api/|assets/|s/|og/|go/|m/|feed/|e/|mcp$|oauth/|\\.well-known/|sw\\.js$|manifest\\.webmanifest$).*)",
  "destination": "https://www.militaryvoices.io/$1",
  "has": [
   {
    "type": "host",
    "value": "(www\\.)?militaryvoices\\.ai"
   }
  ],
  "status": 308
 }
];
export const VERCEL_REWRITES: VercelRule[] = [
 {
  "source": "/radio-plan",
  "destination": "/radio-plan.html"
 },
 {
  "source": "/radio-sponsors",
  "destination": "/radio-sponsors.html"
 },
 {
  "source": "/share-login/:token",
  "destination": "/share-login.html"
 },
 {
  "source": "/admin-logins",
  "destination": "/admin-logins.html"
 },
 {
  "source": "/api/(.*)",
  "destination": "/api"
 },
 {
  "source": "/sitemap.xml",
  "destination": "/api"
 },
 {
  "source": "/robots.txt",
  "destination": "/api"
 },
 {
  "source": "/sitemap-shows.xml",
  "destination": "/api"
 },
 {
  "source": "/favicon.ico",
  "destination": "/favicon.png"
 },
 {
  "source": "/llms.txt",
  "destination": "/api"
 },
 {
  "source": "/(.*\\.(?:txt|xml|json|md|yaml|yml|env|ini|cfg|conf|config|toml|lock|log|bak|old|sql|php|asp|aspx|jsp|cgi|zip|gz|tar|rar|7z))",
  "destination": "/api"
 },
 {
  "source": "/s/(.*)",
  "destination": "/api"
 },
 {
  "source": "/go/(.*)",
  "destination": "/api"
 },
 {
  "source": "/m/(.*)",
  "destination": "/api"
 },
 {
  "source": "/podcast/:slug",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/:handle/show",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/:handle/show/:slug",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/radio/book",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/guest-invite/:token",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/my-studio/join/:token",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/booth/:id",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/:handle/brands",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/:handle/book",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/:handle",
  "destination": "/api",
  "has": [
   {
    "type": "header",
    "key": "user-agent",
    "value": "(?i).*(facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview).*"
   }
  ]
 },
 {
  "source": "/feed/(.*)",
  "destination": "/api"
 },
 {
  "source": "/e/(.*)",
  "destination": "/api"
 },
 {
  "source": "/og/(.*)",
  "destination": "/api"
 },
 {
  "source": "/preview/(.*)",
  "destination": "/api"
 },
 {
  "source": "/mcp",
  "destination": "/api"
 },
 {
  "source": "/oauth/(.*)",
  "destination": "/api"
 },
 {
  "source": "/.well-known/oauth-(.*)",
  "destination": "/api"
 },
 {
  "source": "/:handle/meet",
  "destination": "/api"
 },
 {
  "source": "/((?!api/|assets/|s/|og/|go/|feed/|e/).*)",
  "destination": "/index.html"
 }
];
