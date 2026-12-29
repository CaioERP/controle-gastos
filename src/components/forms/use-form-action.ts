'use client';

import * as React from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@/lib/action';

export type UseFormActionOptions<T> = {
  action: () => Promise<ActionResult<T>>;
  /** Retorna um mapa `{ idDoCampo: mensagem }`. Objeto vazio indica formulário válido. */
  validate: () => Record<string, string>;
  successMessage: string;
  errorMessage?: string;
  onSuccess?: (data?: T) => void;
};

/**
 * Orquestra validação de campos, foco no primeiro erro, transição pendente e toasts
 * de sucesso/erro para formulários ligados a Server Actions.
 */
export function useFormAction<T = unknown>({
  action,
  validate,
  successMessage,
  errorMessage = 'Erro ao salvar',
  onSuccess,
}: UseFormActionOptions<T>) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, startTransition] = React.useTransition();

  const clearError = React.useCallback((field: string) => {
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const resetErrors = React.useCallback(() => {
    setErrors({});
  }, []);

  const submit = React.useCallback(() => {
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const firstField = Object.keys(nextErrors)[0];
      if (firstField) {
        document.getElementById(firstField)?.focus();
      }
      return;
    }

    setErrors({});
    startTransition(async () => {
      try {
        const res = await action();
        if (res.ok) {
          toast.success(successMessage);
          onSuccess?.(res.data);
        } else {
          toast.error(res.error.message || errorMessage);
        }
      } catch {
        toast.error('Erro de conexão ao salvar');
      }
    });
  }, [action, validate, successMessage, errorMessage, onSuccess]);

  return { errors, clearError, resetErrors, pending, submit };
}
