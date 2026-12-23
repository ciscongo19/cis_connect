export interface AttachmentRecord {
  id: string;
  conversationId: string;
  conversationTitle: string;
  messageId: string | null;
  uploaderName: string;
  originalName: string;
  storageKey: string;
  mimeType: string;
  size: number;
  createdAt: Date;
}

export interface LibraryFilter {
  query?: string;
  kind?: "image" | "document";
  conversationId?: string;
}

export interface AttachmentRepository {
  totalSize(): Promise<number>;
  /** Pièce jointe uniquement si l'utilisateur est membre actif de la conversation. */
  findAccessible(id: string, userId: string): Promise<AttachmentRecord | null>;
  listAccessible(userId: string, filter: LibraryFilter): Promise<AttachmentRecord[]>;
}
