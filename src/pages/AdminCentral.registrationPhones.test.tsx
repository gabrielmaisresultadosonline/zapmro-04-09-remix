import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminCentral from "./AdminCentral";

vi.mock("@/lib/adminCentralApi", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/adminCentralApi")>(),
  adminRead: vi.fn(async () => ({
    success: true,
    users: Array.from({ length: 13 }, (_, i) => ({
      id: String(i), email: `cliente${i}@example.com`, full_name: `Cliente ${i}`,
      created_at: "2026-12-17T10:00:00Z", connected: true, role: "user", numbers: [],
      whatsapp_profile_number: i === 12 ? null : `119000000${String(i).padStart(2, "0")}`,
      meta_display_phone_number: "5511888888888",
    })),
  })),
}));

afterEach(() => { cleanup(); sessionStorage.clear(); });

it("lista todos os telefones iniciais sem substituir pelo conectado e permite buscar", async () => {
  sessionStorage.setItem("admincentral_creds_v1", JSON.stringify({ email: "teste@example.com", password: "ficticia" }));
  render(<AdminCentral />);
  fireEvent.mouseDown(await screen.findByRole("tab", { name: /^Telefones do cadastro$/ }), { button: 0, ctrlKey: false });
  const list = await screen.findByRole("list", { name: "Telefones do cadastro inicial" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(13);
  expect(within(list).getByText("11900000000")).toBeInTheDocument();
  expect(within(list).queryByText("5511888888888")).not.toBeInTheDocument();
  expect(within(list).getByText("Não informado no cadastro")).toBeInTheDocument();
  const search = screen.getByLabelText("Buscar cadastro por nome, e-mail ou telefone");
  fireEvent.change(search, { target: { value: "cliente0@example.com" } });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  fireEvent.change(search, { target: { value: "inexistente" } });
  expect(screen.getByText("Nenhum cadastro encontrado.")).toBeInTheDocument();
});