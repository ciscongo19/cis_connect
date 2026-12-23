export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

interface ApiOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

/** Appel d'API same-origin ; le cookie de session HttpOnly est envoyé automatiquement. */
export async function api<T = unknown>(url: string, options: ApiOptions = {}): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? (options.json !== undefined || options.form ? "POST" : "GET"),
    credentials: "same-origin",
    signal: options.signal,
    headers: options.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: options.form ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
  };
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("Connexion au serveur impossible. Vérifiez votre réseau.", 0, "NETWORK");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/auth/")) {
      window.location.href = "/connexion";
    }
    throw new ApiError(data?.error ?? "Une erreur est survenue.", response.status, data?.code);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Une erreur est survenue.";
}
