import { configureStore } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
export const session = () => JSON.parse(sessionStorage.getItem("move") || "null");
export function enter(value: any) {
  if (value) sessionStorage.setItem("move", JSON.stringify(value));
  else sessionStorage.removeItem("move");
  window.location.reload();
}
let refresh: Promise<boolean> | null = null;
async function renew() {
  const s = session();
  if (!s) return false;
  const res = await fetch("/api/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: s.refresh }),
  });
  if (!res.ok) {
    enter(null);
    return false;
  }
  sessionStorage.setItem("move", JSON.stringify(await res.json()));
  return true;
}
const raw = fetchBaseQuery({
  baseUrl: "/api/",
  prepareHeaders: (h) => {
    if (session()) h.set("Authorization", "Bearer " + session().token);
    return h;
  },
});
export const api = createApi({
  baseQuery: async (args, ctx, opts) => {
    let res = await raw(args, ctx, opts);
    if (res.error?.status === 401 && session()) {
      refresh ??= renew().finally(() => (refresh = null));
      if (await refresh) res = await raw(args, ctx, opts);
    }
    return res;
  },
  tagTypes: ["Data"],
  endpoints: (b) => ({
    list: b.query<any[], string>({ query: (url) => url, providesTags: ["Data"] }),
    rates: b.query<Record<string, number>, void>({ query: () => "rates", providesTags: ["Data"] }),
    write: b.mutation<
      any,
      { url: string; body?: any; headers?: Record<string, string>; method?: string }
    >({
      query: (params) => ({ method: "POST", ...params }),
      invalidatesTags: (_d, _e, p) => (p.url.endsWith("/preview") ? [] : ["Data"]),
    }),
  }),
});
export const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer },
  middleware: (get) => get().concat(api.middleware),
});
export const reload = () => store.dispatch(api.util.invalidateTags(["Data"]));
export function subscribe() {
  const controller = new AbortController();
  const listen = async () => {
    try {
      const res = await fetch("/api/notifications/stream", {
        headers: { Accept: "text/event-stream", Authorization: "Bearer " + session().token },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw Error();
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.includes("data:") && !value.includes("ping")) reload();
      }
    } catch {
    } finally {
      if (!controller.signal.aborted) setTimeout(listen, 5000);
    }
  };
  void listen();
  return () => controller.abort();
}
