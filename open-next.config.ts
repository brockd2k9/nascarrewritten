import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Every archive page reads the database on request, so no incremental cache
// is configured: nothing is served from a stale copy.
export default defineCloudflareConfig({});
