import { describe, expect, it } from "vitest";
import { preparePendingPasswordResetResend } from "../../supabase/functions/_shared/password-reset-admin";

type ResetRow = {
  user_id: string;
  email_sent_at: string | null;
  email_claimed_at: string | null;
  email_attempts: number;
  email_last_error: string | null;
};

function databaseWithPendingRows() {
  const rows: ResetRow[] = [
    {
      user_id: "ja-enviado",
      email_sent_at: "2026-12-17T10:00:00Z",
      email_claimed_at: "2026-12-17T10:00:00Z",
      email_attempts: 1,
      email_last_error: "erro antigo",
    },
    {
      user_id: "falhas-esgotadas",
      email_sent_at: null,
      email_claimed_at: "2026-12-17T10:00:00Z",
      email_attempts: 3,
      email_last_error: "SMTP recusou",
    },
    // Quem já trocou não tem linha: nem um cadastro concluído existe aqui.
  ];

  const client = {
    from(table: string) {
      expect(table).toBe("crm_password_reset_requirements");
      let filters: ((row: ResetRow) => boolean)[] = [];
      let values: Partial<ResetRow> = {};
      const query = {
        not(column: keyof ResetRow, operator: string, value: unknown) {
          filters.push((row) => operator === "is" && value === null && row[column] !== null);
          return query;
        },
        is(column: keyof ResetRow, value: unknown) {
          filters.push((row) => row[column] === value);
          return query;
        },
        gte(column: keyof ResetRow, value: number) {
          filters.push((row) => Number(row[column]) >= value);
          return query;
        },
        update(nextValues: Partial<ResetRow>) {
          values = nextValues;
          return query;
        },
        then(resolve: (result: { error: null }) => unknown) {
          for (const row of rows) {
            if (filters.every((matches) => matches(row))) Object.assign(row, values);
          }
          return Promise.resolve(resolve({ error: null }));
        },
      };
      filters = [];
      return query;
    },
  };

  return { rows, client };
}

describe("reenvio administrativo da troca de senha", () => {
  it("inclui quem já teve envio registrado, mas continua sem trocar a senha", async () => {
    const { rows, client } = databaseWithPendingRows();
    await preparePendingPasswordResetResend(client);

    expect(rows[0].email_sent_at).toBeNull();
    expect(rows[0].email_attempts).toBe(0);
    expect(rows[0].email_last_error).toBeNull();
  });

  it("não derruba uma reserva recente nem adiciona quem já concluiu", async () => {
    const { rows, client } = databaseWithPendingRows();
    await preparePendingPasswordResetResend(client);

    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.user_id === "ja-trocou")).toBe(false);
    expect(rows[0].email_claimed_at).toBe("2026-12-17T10:00:00Z");
  });

  it("volta a tentar quem esgotou as falhas sem receber o link", async () => {
    const { rows, client } = databaseWithPendingRows();
    await preparePendingPasswordResetResend(client);

    expect(rows[1].email_attempts).toBe(0);
    expect(rows[1].email_claimed_at).toBeNull();
  });
});
