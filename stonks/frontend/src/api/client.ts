import axios from "axios";

const api = axios.create({
  baseURL: "/api",
  paramsSerializer: (params) => {
    const parts: string[] = [];
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) {
        value.forEach((v) => parts.push(`${key}=${encodeURIComponent(v)}`));
      } else if (value !== undefined && value !== null) {
        parts.push(`${key}=${encodeURIComponent(value)}`);
      }
    }
    return parts.join("&");
  },
});

// Cookies are sent automatically (same-origin via nginx/CloudFront proxy).
// On 401, try a silent token refresh; if that also fails, re-login as guest.
let _refreshing: Promise<void> | null = null;

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (
      err.response?.status === 401 &&
      !original._retried &&
      !original.url?.includes("/auth/refresh") &&
      !original.url?.includes("/auth/me") &&
      !original.url?.includes("/auth/guest-token")
    ) {
      original._retried = true;
      if (!_refreshing) {
        _refreshing = api.post("/auth/refresh").then(() => {}).catch(async () => {
          // Refresh failed — fall back to guest
          try { await api.get("/auth/guest-token"); } catch { /* ignore */ }
        }).finally(() => { _refreshing = null; });
      }
      await _refreshing;
      return api(original);
    }
    return Promise.reject(err);
  }
);

export default api;
