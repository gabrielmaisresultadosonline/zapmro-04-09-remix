import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import { OnboardingWelcome } from "@/components/crm/OnboardingWelcome";
import type { OnboardingSettings } from "@/lib/onboarding";

const CLIP = "http://localhost:5175/clip.mp4";

const settings: OnboardingSettings = {
  welcome_video_url: CLIP,
  welcome_file_name: "clip.mp4",
  welcome_file_size: 1000,
  welcome_updated_at: null,
  connection_video_url: CLIP,
  connection_file_name: "clip.mp4",
  connection_file_size: 1000,
  connection_updated_at: null,
  connection_explanation:
    "Assista ao vídeo e siga o passo a passo para conectar seu WhatsApp oficial.",
  banner_enabled: false,
  banner_text: "",
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <div className="onboarding-bg onboarding-welcome-band min-h-screen w-full px-4 py-6">
      <OnboardingWelcome userId="u1" userName="MRO Sistemas" settings={settings} />
    </div>
  </React.StrictMode>,
);
