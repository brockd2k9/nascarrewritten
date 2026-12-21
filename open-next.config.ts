// OpenNext adapter configuration for Cloudflare Workers.
// No incremental cache binding: nearly every page is rendered on demand from
// the database, so there is little to cache and no R2 bucket to provision.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});
