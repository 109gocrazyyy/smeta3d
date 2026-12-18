import { Check, Copy } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import { buildCalcRequest, useCalculatorStore } from '../../store/useCalculatorStore';
import { Modal } from '../ui/Modal';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

const MAX_MODEL_UPLOAD_BYTES = 10 * 1024 * 1024;

export function SaveOrderModal({ onClose }: { onClose: () => void }) {
  const [clientName, setClientName] = useState('');
  const [contact, setContact] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const state = useCalculatorStore.getState();
    const calculation = buildCalcRequest(state);
    if (!calculation) {
      setError('Недостаточно данных для расчёта.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const order = await api.orders.create({
        client_name: clientName.trim(),
        client_contact: contact.trim(),
        model_filename: state.filename.trim() || 'model.stl',
        notes: notes.trim(),
        model_preset_id: state.activeFile ? null : state.activePresetModelId,
        calculation,
      });

      // Пользовательский файл прикрепляем отдельным запросом; сбой не отменяет уже сохранённый заказ.
      const file = state.activeFile;
      if (file) {
        if (file.size > MAX_MODEL_UPLOAD_BYTES) {
          setWarning('Заказ сохранён, но 3D-модель не прикреплена: файл больше 10 МБ.');
        } else {
          try {
            await api.orders.uploadModel(order.id, file);
          } catch (uploadErr) {
            setWarning(
              `Заказ сохранён, но 3D-модель не загрузилась: ${
                uploadErr instanceof ApiError ? uploadErr.message : 'ошибка сети'
              }`,
            );
          }
        }
      }
      setLink(`${window.location.origin}/q/${order.public_slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось сохранить заказ.');
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async () => {
    if (!link) return;
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (link) {
    return (
      <Modal title="Заказ сохранён" onClose={onClose}>
        <div className="mb-2 text-xs" style={{ color: 'var(--status-ok)' }}>
          Заказ создан. Публичная ссылка на смету:
        </div>
        {warning && (
          <div className="mb-2 px-2 py-1.5 text-xs" style={{ color: 'var(--status-warning)', border: '1px solid var(--status-warning)', borderRadius: 'var(--radius-sm)' }}>
            {warning}
          </div>
        )}
        <div className="flex gap-2">
          <input readOnly className="field num" value={link} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn shrink-0" onClick={onCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Скопировано' : 'Копировать'}
          </button>
        </div>
        <button type="button" className="btn btn-primary mt-3 w-full" onClick={onClose}>
          Закрыть
        </button>
      </Modal>
    );
  }

  return (
    <Modal title="Сохранить заказ" onClose={onClose}>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <div>
          <label className="label" htmlFor="cn">Имя клиента</label>
          <input id="cn" className="field" required maxLength={255} value={clientName} onChange={(e) => setClientName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="cc">Контакт</label>
          <input id="cc" className="field" maxLength={255} placeholder="Телефон или Telegram" value={contact} onChange={(e) => setContact(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="nt">Заметка</label>
          <textarea id="nt" className="field" rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && (
          <div className="px-2 py-1.5 text-xs" style={{ color: 'var(--status-error)', border: '1px solid var(--status-error)', borderRadius: 'var(--radius-sm)' }}>
            {error}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !clientName.trim()}>
            {busy ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
