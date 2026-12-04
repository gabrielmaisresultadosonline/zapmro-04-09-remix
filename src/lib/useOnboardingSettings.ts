import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { OnboardingSettings } from "@/lib/onboarding";

export function useOnboardingSettings() {
  const [settings, setSettings] = useState<OnboardingSettings | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error } = await (supabase as any)
        .from("sales_onboarding_settings")
        .select("welcome_video_url, welcome_file_name, welcome_file_size, welcome_updated_at, connection_video_url, connection_file_name, connection_file_size, connection_updated_at, cloud_api_video_url, cloud_api_file_name, cloud_api_file_size, cloud_api_updated_at, connection_explanation, banner_enabled, banner_text")
        .eq("id", "onboarding")
        .maybeSingle();
      if (!active) return;
      if (error) {
        console.warn("[CRM] Não foi possível carregar o cadastro inicial:", error.message);
        return;
      }
      setSettings((data as OnboardingSettings | null) || null);
    })();
    return () => { active = false; };
  }, []);

  return { settings };
}
