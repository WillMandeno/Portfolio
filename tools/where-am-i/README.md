# WhereAmI

Keeps the pin on the contact screen's globe on the city I'm in. Every three hours, and at login,
it asks macOS for this Mac's location, names the city, and if the city has changed writes the
city and its centre (never the exact position) to the site's Vercel Edge Config store under the
key `location`. The site reads it back through `/api/location`.

Setup, once:

1. In Vercel, create an Edge Config store and connect it to the project (this adds `EDGE_CONFIG`).
2. Create a Vercel access token, then store it in the keychain:
   `security add-generic-password -s where-am-i-vercel-token -a vercel -w`
3. Write `~/Library/Application Support/WhereAmI/config.json`:
   `{ "edgeConfigId": "ecfg_…" }` (add `"teamSlug": "…"`, the name in vercel.com/<name>, if the store belongs to a team).
4. Run `./install.sh`, and allow location access when macOS asks.

To stop it: `launchctl bootout gui/$(id -u)/com.willmandeno.where-am-i`.
