export type DomainErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "CONFLICT"
  | "RATE_LIMITED";

/**
 * Erreur métier. Les couches de présentation la traduisent en statut HTTP
 * ou en évènement Socket.IO ; le message est destiné à l'utilisateur.
 */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }

  static validation(message: string, details?: Record<string, unknown>) {
    return new DomainError("VALIDATION", message, details);
  }
  static notFound(message = "Ressource introuvable.") {
    return new DomainError("NOT_FOUND", message);
  }
  static forbidden(message = "Action non autorisée.") {
    return new DomainError("FORBIDDEN", message);
  }
  static unauthenticated(message = "Authentification requise.") {
    return new DomainError("UNAUTHENTICATED", message);
  }
  static conflict(message: string) {
    return new DomainError("CONFLICT", message);
  }
  static rateLimited(message = "Trop de tentatives. Réessayez plus tard.") {
    return new DomainError("RATE_LIMITED", message);
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof Error && error.name === "DomainError";
}
