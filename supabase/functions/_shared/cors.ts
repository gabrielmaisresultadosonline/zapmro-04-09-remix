/**
 * Cabeçalhos CORS locais.
 *
 * Porquê: importar isto de "npm:@supabase/supabase-js@2/cors" obrigava a função
 * a baixar um pacote da internet a cada vez que o servidor era recriado. Quando
 * esse download demorava, a entrada do Admin Central ficava carregando sem
 * resposta. Aqui não há dependência externa: a função sobe na hora.
 */
export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-crm-2fa, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};
