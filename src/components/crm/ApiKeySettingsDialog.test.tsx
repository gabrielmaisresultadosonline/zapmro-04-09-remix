// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ApiKeySettingsDialog } from './ApiKeySettingsDialog';

afterEach(cleanup);

function Harness({ onSave }: { onSave: () => Promise<boolean> }) {
  const [open, setOpen] = useState(true);
  const [key, setKey] = useState('sk-teste');
  return (
    <>
      <label htmlFor="template-draft">Template em edição</label>
      <input id="template-draft" defaultValue="Texto ainda não salvo" readOnly />
      <ApiKeySettingsDialog
        open={open}
        onOpenChange={setOpen}
        value={key}
        onValueChange={setKey}
        onSave={onSave}
      />
    </>
  );
}

describe('ApiKeySettingsDialog', () => {
  it('mantém a janela e o trabalho aberto quando o token não pode ser salvo', async () => {
    const onSave = vi.fn().mockResolvedValue(false);
    render(<Harness onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Não foi possível salvar');
    expect(screen.getByLabelText('Template em edição')).toHaveProperty('value', 'Texto ainda não salvo');
  });

  it('fecha somente após salvar e preserva o conteúdo que estava atrás', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<Harness onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSave).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Template em edição')).toHaveProperty('value', 'Texto ainda não salvo');
  });

  it('avisa em vermelho e não tenta salvar um token vazio', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    function EmptyHarness() {
      const [open, setOpen] = useState(true);
      return <ApiKeySettingsDialog open={open} onOpenChange={setOpen} value="" onValueChange={() => {}} onSave={onSave} />;
    }
    render(<EmptyHarness />);

    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Cole o token da API antes de salvar.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
