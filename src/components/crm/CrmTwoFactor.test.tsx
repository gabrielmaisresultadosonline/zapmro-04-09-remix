import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CrmTwoFactorDialog, TwoFactorLockedPanel } from "./CrmTwoFactor";
import { startCrmTwoFactor, verifyCrmTwoFactor } from "@/lib/crmTwoFactor";
import { isCrmTwoFactorUnlocked, requestCrmTwoFactor, setCrmTwoFactorToken, settleCrmTwoFactorPrompt } from "@/lib/crmTwoFactorSession";

vi.mock("@/lib/crmTwoFactor", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/crmTwoFactor")>(),
  startCrmTwoFactor: vi.fn(),
  verifyCrmTwoFactor: vi.fn(),
}));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,AAAA") } }));

const TOKEN = "e".repeat(64);

afterEach(() => {
  cleanup();
  settleCrmTwoFactorPrompt(false);
  setCrmTwoFactorToken(null);
  vi.clearAllMocks();
});

it("cadastro sem autenticador: a área protegida mostra o QR Code e só libera depois do código", async () => {
  vi.mocked(startCrmTwoFactor).mockResolvedValue({ step: "enroll", secret: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", otpauthUrl: "otpauth://totp/x" });
  vi.mocked(verifyCrmTwoFactor)
    .mockRejectedValueOnce(new Error("Código incorreto ou vencido. Confira o autenticador e a hora do celular."))
    .mockResolvedValueOnce({ step: "done", token: TOKEN });

  render(<><TwoFactorLockedPanel area="Disparo" /><CrmTwoFactorDialog /></>);
  expect(screen.getByText("Disparo: área protegida")).toBeInTheDocument();
  expect(await screen.findByAltText("QR Code para o Google Authenticator")).toBeInTheDocument();
  expect(screen.getByText("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")).toBeInTheDocument();

  const input = screen.getByLabelText("Código de 6 números");
  const submit = screen.getByRole("button", { name: "Ativar" });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "111111" } });
  fireEvent.click(submit);
  expect(await screen.findByText(/Código incorreto ou vencido/)).toBeInTheDocument();
  expect(isCrmTwoFactorUnlocked()).toBe(false);

  fireEvent.change(input, { target: { value: "222 222" } });
  fireEvent.click(screen.getByRole("button", { name: "Ativar" }));
  await waitFor(() => expect(isCrmTwoFactorUnlocked()).toBe(true));
  expect(verifyCrmTwoFactor).toHaveBeenLastCalledWith("222222");
  await waitFor(() => expect(screen.queryByLabelText("Código de 6 números")).not.toBeInTheDocument());
});

it("cadastro já configurado: pede só o código e fechar a janela cancela o envio", async () => {
  vi.mocked(startCrmTwoFactor).mockResolvedValue({ step: "code" });
  render(<CrmTwoFactorDialog />);
  const waiting = requestCrmTwoFactor();
  expect(await screen.findByLabelText("Código de 6 números")).toBeInTheDocument();
  expect(screen.queryByAltText("QR Code para o Google Authenticator")).not.toBeInTheDocument();
  fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
  expect(await waiting).toBe(false);
  expect(isCrmTwoFactorUnlocked()).toBe(false);
});
