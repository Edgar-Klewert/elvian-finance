// API pública do módulo de autenticação para outros módulos.
export { requireSession, getCurrentSession } from "./current-user";
export type { SessionUser, ValidSession } from "./service";
