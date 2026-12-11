// Cloudflare Worker：同時負責「定時自動抓價 (scheduled)」與「網頁/APK 一鍵儲存清單轉發 (fetch)」
// 只需在 Cloudflare Worker Settings -> Variables and Secrets 設定唯一一把 Secret：GITHUB_TOKEN

const DISPATCH_URL =
  "https://api.github.com/repos/andycdmo-sys/hotel-price-comparator/actions/workflows/daily_price_check.yml/dispatches";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

async function triggerGithubWorkflow(env, inputs = null) {
  const payload = { ref: "main" };
  if (inputs) payload.inputs = inputs;

  const resp = await fetch(DISPATCH_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "User-Agent": "Cloudflare-Worker-Hotel-Sync",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GitHub dispatch failed: ${resp.status} ${errText}`);
  }
}

export default {
  // 1. 定時自動排程（Cron Triggers）
  async scheduled(event, env, ctx) {
    await triggerGithubWorkflow(env);
  },

  // 2. 網頁 / 手機 APK 一鍵儲存清單轉發
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "POST") {
      return jsonResp({ ok: true, service: "hotel-price-cron & sync" }, 200);
    }

    try {
      const rawBody = await request.text();
      const profileObj = JSON.parse(rawBody);
      const userId = String(profileObj?.user_id || "").trim();
      if (!/^[A-Za-z0-9_-]{2,32}$/.test(userId)) {
        return jsonResp({ ok: false, error: "INVALID_USER_ID" }, 400);
      }
      await triggerGithubWorkflow(env, {
        user_id: userId,
        profile_json: JSON.stringify(profileObj),
      });
      return jsonResp({ ok: true, user_id: userId }, 200);
    } catch (err) {
      return jsonResp(
        { ok: false, error: err && err.message ? err.message : "SYNC_FAIL" },
        500
      );
    }
  },
};
