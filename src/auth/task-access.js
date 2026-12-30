import { createAuthFailoverClient } from "./auth-failover-client.js";
import { AUTH_HA_CONFIG } from "./auth-ha-config.js";

// Public UI selector only. API ownership checks and the mail challenge are server-side.
// No email, password, code, plugin credential or session is embedded in the build.
const workSelector = "28aad4262d9790e63bdfefec44f51e62b666a2008c8c2fee0fe8349439017a0f";
const emailOf = user => String(user?.email || "").trim().toLowerCase();
async function digest(text) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, "0")).join("");
}

export async function matchesTaskAccount(user) {
  return Boolean(user?.id && emailOf(user)) &&
    await digest("bike:task-ui:v1:" + await digest(emailOf(user))) === workSelector;
}

export function createTaskAccess({ apiFetch, current, match = matchesTaskAccount, confirm = confirmCode }) {
  async function check(expected) {
    const { user, session } = await apiFetch("/auth/me", { connectionFailureMode: "background" });
    if (!session?.id || !user?.id || user.id !== expected.id || emailOf(user) !== emailOf(expected) ||
        !await match(user) || current()?.id !== expected.id) throw Error("account");
    return user;
  }
  return {
    check,
    async send(expected, language) {
      const user = await check(expected);
      await apiFetch("/auth/request-magic-link", {
        method: "POST", timeoutMs: 65000,
        body: JSON.stringify({ email: emailOf(user), language, redirectUrl: "https://vniipo-help.ru/bike-packing/" })
      });
    },
    async verify(expected, code) {
      const token = code.trim();
      if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw Error("code");
      const { status, payload } = await confirm(token);
      if (status !== 200 || !payload?.ok || !payload.session?.id ||
          payload.user?.id !== expected.id || emailOf(payload.user) !== emailOf(expected)) throw Error("code");
      await check(expected);
    }
  };
}

function confirmCode(token) {
  // Ignore Set-Cookie on this separate confirmation so a code from a different
  // mailbox cannot replace the signed-in Bike Packing account.
  const client = createAuthFailoverClient({
    ...AUTH_HA_CONFIG,
    fetch: (url, options) => fetch(url, { ...options, credentials: "omit" })
  });
  return client.request("confirmMagicLink", { token });
}
