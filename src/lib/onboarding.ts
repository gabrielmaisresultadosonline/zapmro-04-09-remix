export { ONBOARDING_VIDEO_SLOTS, onboardingVideoKey, onboardingVideoSource, type OnboardingVideoSlot } from "../../supabase/functions/_shared/onboarding-videos";
export const DEFAULT_CONNECTION_EXPLANATION =
  "Assista ao vídeo e siga o passo a passo para conectar seu WhatsApp oficial. Depois da conexão, o número aparecerá nesta tela para você abrir as conversas.";

export const DEFAULT_ONBOARDING_BANNER_TEXT =
  "Estamos passando por algumas atualizações visuais na página, então caso não encontre algum vídeo, estamos atualizando.";

export type OnboardingSettings = {
  welcome_video_url: string | null;
  welcome_file_name: string | null;
  welcome_file_size: number | null;
  welcome_updated_at: string | null;
  connection_video_url: string | null;
  connection_file_name: string | null;
  connection_file_size: number | null;
  connection_updated_at: string | null;
  cloud_api_video_url?: string | null;
  cloud_api_file_name?: string | null;
  cloud_api_file_size?: number | null;
  cloud_api_updated_at?: string | null;
  connection_explanation: string;
  banner_enabled: boolean;
  banner_text: string;
};

const HELP_CLOSED_PREFIX = "crm_onboarding_connection_help_closed_v1";

type StorageReader = Pick<Storage, "getItem">;
type StorageWriter = Pick<Storage, "setItem" | "removeItem">;

export function firstName(fullName: string | null | undefined): string {
  return String(fullName || "").trim().split(/\s+/).filter(Boolean)[0] || "";
}

export function welcomeGreeting(fullName: string | null | undefined): string {
  const name = firstName(fullName);
  return name ? `Seja bem-vindo(a), ${name}!` : "Seja bem-vindo(a)!";
}

function helpClosedKey(userId: string): string {
  return `${HELP_CLOSED_PREFIX}:${userId}`;
}

export function readConnectionHelpClosed(storage: StorageReader, userId: string): boolean {
  try {
    return storage.getItem(helpClosedKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function writeConnectionHelpClosed(
  storage: StorageWriter,
  userId: string,
  closed: boolean,
): void {
  try {
    if (closed) storage.setItem(helpClosedKey(userId), "1");
    else storage.removeItem(helpClosedKey(userId));
  } catch {
    // Sem armazenamento o acordeão continua funcionando durante esta visita.
  }
}

export function onboardingBannerVisible(
  settings: Pick<OnboardingSettings, "banner_enabled" | "banner_text"> | null | undefined,
): boolean {
  return Boolean(settings?.banner_enabled && settings.banner_text.trim());
}
