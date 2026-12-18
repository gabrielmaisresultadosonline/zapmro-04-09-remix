import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clock, MessageSquareText, RefreshCcw, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildConversationKeywordResults,
  searchConversationMessages,
  type ConversationKeywordContact,
} from "@/lib/conversationKeywordSearch";
import { cn } from "@/lib/utils";

type ConversationKeywordResultsProps = {
  query: string;
  userId: string | null;
  activeNumberId: string | null;
  primaryNumberId: string | null;
  contacts: ConversationKeywordContact[];
  selectedContactId?: string | null;
  getContactName: (contact: ConversationKeywordContact) => string;
  onOpenContact: (contact: ConversationKeywordContact) => void;
};

function useDebouncedValue(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

function formatResultDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ConversationKeywordResults({
  query,
  userId,
  activeNumberId,
  primaryNumberId,
  contacts,
  selectedContactId,
  getContactName,
  onOpenContact,
}: ConversationKeywordResultsProps) {
  const normalizedQuery = query.trim();
  const debouncedQuery = useDebouncedValue(normalizedQuery, 300);
  const waitingForQuery = normalizedQuery !== debouncedQuery;

  const messagesQuery = useQuery({
    queryKey: [
      "crm-conversation-keyword-search",
      userId,
      activeNumberId,
      primaryNumberId,
      debouncedQuery,
    ],
    queryFn: () => searchConversationMessages({
      query: debouncedQuery,
      userId: userId ?? "",
      activeNumberId,
      primaryNumberId,
    }),
    enabled: Boolean(userId && debouncedQuery),
    staleTime: 10_000,
    retry: false,
  });

  const rows = waitingForQuery ? [] : (messagesQuery.data ?? []);
  const results = useMemo(
    () => buildConversationKeywordResults(rows, debouncedQuery, contacts),
    [rows, debouncedQuery, contacts],
  );

  if (waitingForQuery || messagesQuery.isPending) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground" role="status">
        <RefreshCcw className="w-5 h-5 mx-auto mb-3 animate-spin text-primary" />
        Pesquisando “{normalizedQuery}” nas conversas...
      </div>
    );
  }

  if (messagesQuery.isError) {
    return (
      <div className="p-6 text-center space-y-3">
        <SearchX className="w-6 h-6 mx-auto text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Não foi possível pesquisar nas conversas.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void messagesQuery.refetch()}>
          <RefreshCcw className="w-3.5 h-3.5 mr-2" />
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <MessageSquareText className="w-6 h-6 mx-auto mb-3 opacity-60" />
        <p className="text-sm font-medium">Nenhuma conversa encontrada</p>
        <p className="text-xs mt-1">Nenhuma mensagem contém “{normalizedQuery}”.</p>
      </div>
    );
  }

  return (
    <div className="pb-2" aria-label="Resultados da pesquisa nas conversas">
      <div className="px-4 py-3 border-b border-border/30 bg-primary/5">
        <p className="text-[11px] font-bold text-foreground">
          {results.length} {results.length === 1 ? "conversa encontrada" : "conversas encontradas"}
        </p>
        <p className="text-[10px] text-muted-foreground mt-0.5">Toque em um resultado para abrir a conversa.</p>
      </div>

      {results.map((result) => {
        const name = getContactName(result.contact) || result.contact.wa_id || result.contactId;
        const date = formatResultDate(result.createdAt);
        return (
          <button
            type="button"
            key={result.contactId}
            aria-label={`Abrir conversa com ${name}`}
            onClick={() => onOpenContact(result.contact)}
            className={cn(
              "w-full px-4 py-3 text-left border-b border-border/20 border-l-4 transition-colors group",
              selectedContactId === result.contactId
                ? "bg-primary/10 border-l-primary"
                : "border-l-transparent hover:bg-muted/60",
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <p className="flex-1 min-w-0 truncate text-sm font-bold text-foreground">{name}</p>
              {date && (
                <span className="flex items-center gap-1 text-[9px] text-muted-foreground whitespace-nowrap">
                  <Clock className="w-2.5 h-2.5" />
                  {date}
                </span>
              )}
              <ArrowRight className="w-3.5 h-3.5 text-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words">
              {result.line}
            </p>
            <p className="mt-1 text-[9px] font-semibold text-primary/80">
              {result.direction === "inbound" ? "Mensagem recebida" : "Mensagem enviada"}
            </p>
          </button>
        );
      })}
    </div>
  );
}
