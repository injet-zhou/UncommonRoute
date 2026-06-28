import { useEffect, useState } from "react";

const ADMIN_TOKEN_KEY = "uncommon-route.admin-token";
const ADMIN_TOKEN_EVENT = "uncommon-route:admin-token-change";

function hasBrowserStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getAdminToken(): string {
  if (!hasBrowserStorage()) return "";
  try {
    return window.localStorage.getItem(ADMIN_TOKEN_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveAdminToken(token: string): void {
  const next = token.trim();
  if (!hasBrowserStorage()) return;
  try {
    if (next) {
      window.localStorage.setItem(ADMIN_TOKEN_KEY, next);
    } else {
      window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    }
    window.dispatchEvent(new Event(ADMIN_TOKEN_EVENT));
  } catch {
    // Storage can be unavailable in private contexts; keep the dashboard usable.
  }
}

export function clearAdminToken(): void {
  saveAdminToken("");
}

export function subscribeAdminToken(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleStorage = (event: StorageEvent) => {
    if (event.key === ADMIN_TOKEN_KEY || event.key === null) listener();
  };

  window.addEventListener(ADMIN_TOKEN_EVENT, listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(ADMIN_TOKEN_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function useAdminToken() {
  const [token, setToken] = useState(getAdminToken);

  useEffect(() => subscribeAdminToken(() => setToken(getAdminToken())), []);

  return {
    token,
    hasToken: token.length > 0,
    saveToken: saveAdminToken,
    clearToken: clearAdminToken,
  };
}

export function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getAdminToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}
