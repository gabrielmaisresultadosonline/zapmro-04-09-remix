import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminCentral from "./AdminCentral";
import { adminCall } from "@/lib/adminCentralApi";

vi.mock("@/lib/adminCentralApi", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/adminCentralApi")>(),
  adminRead: vi.fn(async () => ({
    success: true,
    users: [
      {
        id: "pendente", email: "pendente@example.com", full_name: "Cliente Pendente",
        created_at: "2026-12-17T10:00:00Z", connected: false, role: "user", numbers: [],
        password_reset_pending: true, password_reset_email_sent_at: "2026-12-17T11:00:00Z",
      },
      {
        id: "concluido", email: "concluido@example.com", full_name: "Cliente Concluído",
        created_at: "2026-12-17T10:00:00Z", connected: false, role: "user", numbers: [],
        password_reset_pending: false, password_reset_email_sent_at: null,
      },
    ],
  })),
  adminCall: vi.fn(async () => ({ success: true })),
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

it("mostra reenvio somente para quem ainda não concluiu a troca", async () => {
  sessionStorage.setItem("admincentral_creds_v1", JSON.stringify({ email: "admin@example.com", password: "ficticia" }));
  render(<AdminCentral />);

  expect(await screen.findByRole("button", { name: "Reenviar para quem não trocou" })).toBeInTheDocument();
  fireEvent.click(await screen.findByText("Total de cadastros"));
  expect(await screen.findByText("Troca de senha pendente")).toBeInTheDocument();
  const resend = screen.getByRole("button", { name: "Reenviar link de troca" });
  expect(screen.getAllByRole("button", { name: "Reenviar link de troca" })).toHaveLength(1);
  expect(screen.queryByText("Cliente Concluído")).toBeInTheDocument();

  fireEvent.click(resend);
  await vi.waitFor(() => expect(adminCall).toHaveBeenCalledWith(
    "resend_password_reset_email",
    expect.objectContaining({ email: "admin@example.com" }),
    { userId: "pendente" },
    expect.objectContaining({ timeoutMs: expect.any(Number) }),
  ));
  await vi.waitFor(() => expect(resend).not.toBeDisabled());
});

it("usa o modo que inclui quem já teve envio, mas não recebeu", async () => {
  sessionStorage.setItem("admincentral_creds_v1", JSON.stringify({ email: "admin@example.com", password: "ficticia" }));
  render(<AdminCentral />);

  const resendAll = await screen.findByRole("button", { name: "Reenviar para quem não trocou" });
  fireEvent.click(resendAll);
  await vi.waitFor(() => expect(adminCall).toHaveBeenCalledWith(
    "send_password_reset_emails",
    expect.objectContaining({ email: "admin@example.com" }),
    { retryFailed: true },
    expect.objectContaining({ timeoutMs: expect.any(Number) }),
  ));
  await vi.waitFor(() => expect(resendAll).not.toBeDisabled());
});
