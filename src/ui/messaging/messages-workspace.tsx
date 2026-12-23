"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ConversationList } from "./conversation-list";

/** Bureau : liste + panneau côte à côte. Mobile : la liste, ou le panneau ouvert (fil, messages importants) en plein écran. */
export function MessagesWorkspace({ children }: { children: ReactNode }) {
  const open = usePathname() !== "/messages";
  return (
    <div className="flex h-full gap-5 md:px-6 md:pb-6 lg:px-8">
      <div className={`${open ? "hidden md:flex" : "flex"} w-full flex-col md:panel md:w-80 md:shrink-0 lg:w-96`}>
        <ConversationList />
      </div>
      <div className={`${open ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col overflow-hidden md:panel`}>{children}</div>
    </div>
  );
}
