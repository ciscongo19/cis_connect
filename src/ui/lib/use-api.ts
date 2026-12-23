"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "./api";

/** Chargement d'une ressource JSON avec rechargement manuel (après une mutation ou un évènement temps réel). */
export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    api<T>(url, { signal: controller.signal })
      .then((value) => {
        setData(value);
        setError(null);
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [url, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload, loading: data === null && error === null };
}
