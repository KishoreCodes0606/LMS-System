import { useEffect, useState } from 'react';
import { onConfirm, type ConfirmRequest } from '../lib/confirm';
import { Button, Modal } from './ui';

/** Mounted once at the root of the app. */
export function ConfirmHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    onConfirm(setRequest);
    return () => onConfirm(null);
  }, []);
  function answer(ok: boolean) {
    request?.resolve(ok);
    setRequest(null);
  }
  if (!request) return null;
  return (
    <Modal open onClose={() => answer(false)} title={request.title} width="max-w-md">
      {request.body ? <p className="text-slate-700">{request.body}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => answer(false)}>
          Cancel
        </Button>
        <Button variant={request.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>
          {request.action}
        </Button>
      </div>
    </Modal>
  );
}
