import { useToast } from "@/hooks/use-toast";
import { isApiKeyMessage, openApiKeySettings } from "@/lib/apiKeyHint";
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast";

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
              {isApiKeyMessage(title, description) && (
                <>
                  <p className="text-xs opacity-90">Problema na chave/token da API. Abra a configuração sem perder o que você está editando.</p>
                  <button
                    type="button"
                    onClick={openApiKeySettings}
                    className="mt-1 w-fit rounded-md bg-background px-3 py-1.5 text-xs font-bold text-destructive hover:bg-background/90"
                  >
                    Configurar token da API
                  </button>
                </>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}
