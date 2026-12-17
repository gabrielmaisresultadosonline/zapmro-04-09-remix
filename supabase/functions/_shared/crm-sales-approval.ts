/**
 * Aprovação de um pedido de plano do CRM.
 *
 * Porquê: a tela de pagamento (consulta em tempo real) e o aviso da InfinitePay
 * podem confirmar o mesmo pedido quase juntos. A reserva "só aprova se ainda não
 * estava aprovado" garante que o plano é liberado uma única vez — e que quem
 * confirma primeiro também libera, em vez de só marcar o pedido como pago.
 */
export const CRM_PLAN_DAYS: Record<string, number> = { mensal: 30, trimestral: 90, semestral: 180, anual: 365 };

export type ApprovedCrmOrder = {
  id: string;
  email: string;
  full_name: string;
  plan: string;
  plan_label: string | null;
  amount: number | string | null;
};

type Db = {
  from: (table: string) => any;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data?: unknown; error: unknown }>;
};

/** Devolve o pedido quando ESTA chamada o aprovou; null se outro caminho já tinha aprovado. */
export async function approveCrmSalesOrder(
  db: Db,
  orderId: string,
  details: Record<string, unknown> = {},
): Promise<ApprovedCrmOrder | null> {
  const { data, error } = await db
    .from("crm_sales_orders")
    .update({ ...details, status: "approved", paid_at: new Date().toISOString() })
    .eq("id", orderId)
    .in("status", ["pending", "expired"])
    .select("id, email, full_name, plan, plan_label, amount")
    .maybeSingle();
  if (error || !data) return null;

  const order = data as ApprovedCrmOrder;
  const { error: grantError } = await db.rpc("grant_crm_access", {
    p_email: order.email,
    p_plan: order.plan,
    p_days: CRM_PLAN_DAYS[order.plan] ?? 30,
  });
  if (grantError) {
    // Pago mas não liberado: devolve à fila para a próxima conferência tentar de novo.
    console.error("[crm-sales-approval] falha ao liberar o plano:", grantError);
    await db.from("crm_sales_orders").update({ status: "pending", paid_at: null }).eq("id", orderId).eq("status", "approved");
    return null;
  }
  return order;
}
