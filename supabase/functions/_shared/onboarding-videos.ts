/** Stable storage slots: the existing connection video remains the coexistence tutorial. */
export const ONBOARDING_VIDEO_SLOTS = ["welcome", "connection", "cloud_api"] as const;
export type OnboardingVideoSlot = typeof ONBOARDING_VIDEO_SLOTS[number];
export function isOnboardingVideoSlot(value: string): value is OnboardingVideoSlot {
  return ONBOARDING_VIDEO_SLOTS.some((slot) => slot === value);
}
export function onboardingVideoKey(slot: OnboardingVideoSlot) {
  return `onboarding_${slot}` as const;
}
export function onboardingVideoSource(settings: { welcome_video_url?: string | null; connection_video_url?: string | null; cloud_api_video_url?: string | null } | null, slot: OnboardingVideoSlot) {
  return settings?.[`${slot}_video_url`] || null;
}
