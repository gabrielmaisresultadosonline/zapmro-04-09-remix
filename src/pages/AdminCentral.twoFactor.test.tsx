import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminCentral from "./AdminCentral";
import { adminLogin } from "@/lib/adminCentralApi";

vi.mock("@/lib/adminCentralApi", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/adminCentralApi")>(),
  adminRead: vi.fn(async () => ({ success: true, users: [] })),
  adminCall: vi.fn(async () => ({ success: true })),
  adminLogin: vi.fn(),
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

const SECRET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function typeCredentials() {
  const [email] = screen.getAllByRole("textbox");
  fireEvent.change(email, { target: { value: "dono@site.com" } });
  fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "Senha-Forte-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
}

it("na primeira entrada mostra o QR Code e só abre o painel depois do código", async () => {
  vi.mocked(adminLogin)
    .mockResolvedValueOnce({ step: "enroll", secret: SECRET, otpauthUrl: `otpauth://totp/x?secret=${SECRET}` })
    .mockResolvedValueOnce({ step: "done", session: "acs1.sessao-ficticia" });
  render(<AdminCentral />);
  typeCredentials();

  expect(await screen.findByAltText("Código QR para configurar o Google Authenticator")).toBeInTheDocument();
  expect(screen.getByText("ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567")).toBeInTheDocument();
  expect(sessionStorage.getItem("admincentral_creds_v1")).toBeNull();

  fireEvent.change(screen.getByLabelText("Código do Google Authenticator"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));

  await waitFor(() => expect(sessionStorage.getItem("admincentral_creds_v1")).not.toBeNull());
  expect(vi.mocked(adminLogin)).toHaveBeenLastCalledWith("dono@site.com", "Senha-Forte-2026", "123456");
  // O navegador guarda a sessão, nunca a senha digitada.
  expect(sessionStorage.getItem("admincentral_creds_v1")).toBe(JSON.stringify({ email: "dono@site.com", password: "acs1.sessao-ficticia" }));
});

it("depois de configurado pede só o código, sem mostrar a chave, e não entra com código recusado", async () => {
  vi.mocked(adminLogin)
    .mockResolvedValueOnce({ step: "code" })
    .mockRejectedValueOnce(new Error("Código incorreto ou vencido."));
  render(<AdminCentral />);
  typeCredentials();

  const code = await screen.findByLabelText("Código do Google Authenticator");
  expect(screen.queryByAltText("Código QR para configurar o Google Authenticator")).not.toBeInTheDocument();
  fireEvent.change(code, { target: { value: "000000" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));

  await waitFor(() => expect(vi.mocked(adminLogin)).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByLabelText("Código do Google Authenticator")).toHaveValue(""));
  expect(sessionStorage.getItem("admincentral_creds_v1")).toBeNull();
  expect(screen.getByRole("button", { name: "Confirmar código" })).toBeInTheDocument();
});
