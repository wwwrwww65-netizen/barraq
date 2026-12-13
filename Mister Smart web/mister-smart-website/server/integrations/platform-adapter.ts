/**
 * Isolated Integration Adapter for the Existing Platform (Section 18).
 * - Never connects directly to the existing platform database.
 * - Uses official authorized API only when configured via server env vars.
 * - Fails gracefully so the public website and admin panel never go down.
 */

export interface PlatformHealthResult {
  configured: boolean;
  reachable: boolean;
  message: string;
}

export async function checkExistingPlatformHealth(): Promise<PlatformHealthResult> {
  const apiBase = process.env.EXISTING_PLATFORM_API_BASE_URL;
  const apiKey = process.env.EXISTING_PLATFORM_API_KEY;

  if (!apiBase || !apiKey) {
    return {
      configured: false,
      reachable: false,
      message: "Existing platform API is not configured. Operating in independent mode.",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${apiBase.replace(/\/$/, "")}/health`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      cache: "no-store",
    });
    return {
      configured: true,
      reachable: res.ok,
      message: res.ok ? "Connected" : `HTTP ${res.status}`,
    };
  } catch {
    return {
      configured: true,
      reachable: false,
      message: "Platform API unreachable; independent website remains operational.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
