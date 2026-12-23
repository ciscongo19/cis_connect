"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConversationDetail, MessageDto, MessagePage } from "@/modules/messaging/application/dto";
import { api, ApiError, errorMessage } from "@/ui/lib/api";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";

/** Message affiché localement avant confirmation du serveur (états « en cours d'envoi » / « échec »). */
export interface PendingMessage {
  tempId: string;
  body: string;
  files: File[];
  /** Enregistrement audio du micro (message vocal). */
  voice?: File;
  replyTo: MessageDto | null;
  viewOnce?: boolean;
  createdAt: string;
  status: "SENDING" | "FAILED";
  error?: string;
}

function applyReceipt(message: MessageDto, status: "DELIVERED" | "READ"): MessageDto {
  const deliveredBy = Math.min(message.recipients, message.deliveredBy + (status === "DELIVERED" ? 1 : 0));
  const readBy = Math.min(message.recipients, message.readBy + (status === "READ" ? 1 : 0));
  const delivered = Math.max(deliveredBy, readBy);
  return {
    ...message,
    deliveredBy,
    readBy,
    status: readBy >= message.recipients ? "READ" : delivered >= message.recipients ? "DELIVERED" : message.status,
  };
}

export function useThread(conversationId: string) {
  const { viewer, socket } = useRealtime();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, string>>({});
  // Séparateur « N messages non lus », figé à l'ouverture de la discussion.
  const [unreadMarker, setUnreadMarker] = useState<{ firstId: string; count: number } | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markRead = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    if (readTimer.current) clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      api(`/api/conversations/${conversationId}/read`, { method: "POST" }).catch(() => {});
    }, 300);
  }, [conversationId]);

  const loadDetail = useCallback(async () => {
    try {
      setDetail(await api<ConversationDetail>(`/api/conversations/${conversationId}`));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? "Cette conversation n'existe pas ou vous n'en faites plus partie." : errorMessage(e));
    }
  }, [conversationId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMessages([]);
    setPending([]);
    setDetail(null);
    setUnreadMarker(null);
    Promise.all([
      api<ConversationDetail>(`/api/conversations/${conversationId}`),
      api<MessagePage>(`/api/conversations/${conversationId}/messages`),
    ])
      .then(([d, page]) => {
        if (cancelled) return;
        setDetail(d);
        setMessages(page.messages);
        setHasMore(page.hasMore);
        setUnreadMarker(page.unread ?? null);
        markRead();
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError && e.status === 404 ? "Cette conversation n'existe pas ou vous n'en faites plus partie." : errorMessage(e));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [conversationId, markRead]);

  // Re-synchronisation après une reconnexion réseau / temps réel.
  useEffect(() => {
    if (!socket) return;
    const resync = () => {
      api<MessagePage>(`/api/conversations/${conversationId}/messages`)
        .then((page) => {
          setMessages((current) => {
            const ids = new Set(page.messages.map((m) => m.id));
            const older = current.filter((m) => !ids.has(m.id) && m.createdAt < (page.messages[0]?.createdAt ?? ""));
            return [...older, ...page.messages];
          });
          markRead();
        })
        .catch(() => {});
    };
    socket.io.on("reconnect", resync);
    const onVisible = () => document.visibilityState === "visible" && markRead();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      socket.io.off("reconnect", resync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [socket, conversationId, markRead]);

  useSocketEvent("message:new", (message) => {
    if (message.conversationId !== conversationId) return;
    setMessages((list) => (list.some((m) => m.id === message.id) ? list : [...list, message]));
    if (message.author.id !== viewer.id) {
      markRead();
      setTyping(({ [message.author.id]: _gone, ...rest }) => rest);
    }
  });

  useSocketEvent("message:updated", (message) => {
    if (message.conversationId !== conversationId) return;
    // L'état ⭐ et l'ouverture d'un média à vue unique sont personnels : on garde ceux de l'utilisateur, pas ceux de l'émetteur de la mise à jour.
    setMessages((list) =>
      list.map((m) =>
        m.id === message.id
          ? {
              ...message,
              starred: m.starred,
              status: m.status,
              deliveredBy: m.deliveredBy,
              readBy: m.readBy,
              viewOnce: message.viewOnce && { ...message.viewOnce, opened: m.viewOnce?.opened ?? false },
            }
          : m,
      ),
    );
  });

  useSocketEvent("receipt:updated", ({ conversationId: cid, messageIds, status }) => {
    if (cid !== conversationId) return;
    const ids = new Set(messageIds);
    setMessages((list) => list.map((m) => (ids.has(m.id) ? applyReceipt(m, status) : m)));
  });

  useSocketEvent("conversation:updated", ({ conversationId: cid }) => {
    if (cid === conversationId) void loadDetail();
  });

  useSocketEvent("typing", ({ conversationId: cid, userId, name, typing: isTyping }) => {
    if (cid !== conversationId || userId === viewer.id) return;
    clearTimeout(typingTimers.current[userId]);
    setTyping((t) => {
      const next = { ...t };
      if (isTyping) next[userId] = name;
      else delete next[userId];
      return next;
    });
    if (isTyping) typingTimers.current[userId] = setTimeout(() => setTyping(({ [userId]: _gone, ...rest }) => rest), 5000);
  });

  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const page = await api<MessagePage>(`/api/conversations/${conversationId}/messages?before=${messages[0].id}`);
      setMessages((list) => [...page.messages.filter((m) => !list.some((x) => x.id === m.id)), ...list]);
      setHasMore(page.hasMore);
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, hasMore, loadingOlder, messages]);

  const transmit = useCallback(
    async (item: PendingMessage) => {
      try {
        let dto: MessageDto;
        if (item.files.length || item.voice) {
          const form = new FormData();
          form.set("body", item.body);
          if (item.replyTo) form.set("replyToId", item.replyTo.id);
          item.files.forEach((file) => form.append("files", file));
          if (item.voice) form.set("voice", item.voice);
          if (item.viewOnce) form.set("viewOnce", "1");
          dto = await api<MessageDto>(`/api/conversations/${conversationId}/messages`, { form });
        } else {
          dto = await api<MessageDto>(`/api/conversations/${conversationId}/messages`, { json: { body: item.body, replyToId: item.replyTo?.id ?? null } });
        }
        setPending((list) => list.filter((p) => p.tempId !== item.tempId));
        setMessages((list) => (list.some((m) => m.id === dto.id) ? list : [...list, dto]));
      } catch (e) {
        setPending((list) => list.map((p) => (p.tempId === item.tempId ? { ...p, status: "FAILED", error: errorMessage(e) } : p)));
      }
    },
    [conversationId],
  );

  const send = useCallback(
    (body: string, files: File[], replyTo: MessageDto | null, voice?: File, viewOnce?: boolean) => {
      const item: PendingMessage = {
        // Pas de crypto.randomUUID : indisponible hors HTTPS (téléphone en réseau local).
        tempId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        body,
        files,
        voice,
        replyTo,
        viewOnce,
        createdAt: new Date().toISOString(),
        status: "SENDING",
      };
      setPending((list) => [...list, item]);
      setUnreadMarker(null);
      void transmit(item);
    },
    [transmit],
  );

  const retry = useCallback(
    (tempId: string) => {
      const item = pending.find((p) => p.tempId === tempId);
      if (!item) return;
      const next = { ...item, status: "SENDING" as const, error: undefined };
      setPending((list) => list.map((p) => (p.tempId === tempId ? next : p)));
      void transmit(next);
    },
    [pending, transmit],
  );

  const discard = useCallback((tempId: string) => setPending((list) => list.filter((p) => p.tempId !== tempId)), []);

  const replaceMessage = useCallback((dto: MessageDto) => {
    setMessages((list) => list.map((m) => (m.id === dto.id ? { ...dto, status: m.status, deliveredBy: m.deliveredBy, readBy: m.readBy } : m)));
  }, []);

  /** « Supprimer pour moi » : retrait local immédiat. */
  const removeMessages = useCallback((ids: string[]) => {
    const set = new Set(ids);
    setMessages((list) => list.filter((m) => !set.has(m.id)));
  }, []);

  const emitTyping = useCallback((value: boolean) => socket?.emit("typing", { conversationId, typing: value }), [socket, conversationId]);

  return {
    detail,
    messages,
    pending,
    hasMore,
    loading,
    loadingOlder,
    error,
    typingNames: Object.values(typing),
    loadOlder,
    send,
    retry,
    discard,
    replaceMessage,
    removeMessages,
    unreadMarker,
    reloadDetail: loadDetail,
    emitTyping,
  };
}
