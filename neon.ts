import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  buckets: {
    "krikotrip-public": { access: "public_read" },
    "krikotrip-private": { access: "private" },
  },
  branch: (branch) => {
    if (branch.isDefault || branch.exists) {
      return {};
    }
    return { ttl: "7d" };
  },
});
