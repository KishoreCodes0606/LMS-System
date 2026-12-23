export interface ConfirmRequest {
  title: string;
  body?: string;
  action: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

let show: ((request: ConfirmRequest) => void) | null = null;

/** Ask before a step that is hard to undo. Resolves to true when the person agrees. */
export function confirmAction(request: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...request, resolve });
    else resolve(false);
  });
}

/** The dialog registers itself here. */
export function onConfirm(handler: ((request: ConfirmRequest) => void) | null): void {
  show = handler;
}
