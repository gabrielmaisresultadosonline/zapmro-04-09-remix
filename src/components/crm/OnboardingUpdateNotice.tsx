import { Megaphone } from "lucide-react";
import { onboardingBannerVisible, type OnboardingSettings } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

type Props = {
  settings: OnboardingSettings | null;
  fixed?: boolean;
};

export function OnboardingUpdateNotice({ settings, fixed = false }: Props) {
  if (!onboardingBannerVisible(settings)) return null;

  return (
    <div
      role="status"
      className={cn(
        "z-[85] flex min-h-7 w-full items-center justify-center gap-2 bg-onboarding-warning px-3 py-1 text-center text-[11px] font-medium leading-tight text-onboarding-warning-foreground sm:text-xs",
        fixed ? "fixed inset-x-0 top-0" : "sticky top-0",
      )}
    >
      <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{settings?.banner_text.trim()}</span>
    </div>
  );
}
