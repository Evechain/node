import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Load the local Worker bindings only during next dev. Production builds and CI
// compile against the Worker config without opening an authenticated Wrangler
// remote proxy session.
if (process.env.NODE_ENV === "development" && process.env.CI !== "true") {
  await initOpenNextCloudflareForDev();
}

const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
    ]}];
  }
};
export default nextConfig;
