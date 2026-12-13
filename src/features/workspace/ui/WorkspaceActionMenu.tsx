import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';
import './workspace-action-menu.css';

export type WorkspaceMenuAction = {
  label: string;
  icon: ReactNode;
  run: () => void;
  disabled?: boolean;
  pressed?: boolean;
};

function positionMenu(menu: HTMLDialogElement, trigger: HTMLButtonElement) {
  const anchor = trigger.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  menu.style.left = `${Math.max(8, Math.min(anchor.right - width, viewportWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - height - 8))}px`;
}

export default function WorkspaceActionMenu({ label, icon, actions, triggerClassName, fallbackFocus, description }: {
  label: string;
  icon: ReactNode;
  actions: WorkspaceMenuAction[];
  triggerClassName: string;
  fallbackFocus?: RefObject<HTMLElement | null>;
  description?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();

  useEffect(() => { menu.current?.close(); }, [pathname]);
  useEffect(() => {
    const resize = () => {
      const dialog = menu.current;
      const button = trigger.current;
      if (!dialog?.open || !button) return;
      if (button.getClientRects().length === 0) dialog.close();
      else positionMenu(dialog, button);
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  return <>
    <button ref={trigger} type="button" className={triggerClassName} aria-label={label} aria-haspopup="dialog" aria-controls={id} title={label}
      onClick={event => {
        const dialog = menu.current;
        if (!dialog || dialog.open) return;
        dialog.returnValue = '';
        dialog.showModal();
        positionMenu(dialog, event.currentTarget);
      }}>{icon}</button>
    <dialog ref={menu} id={id} className="workspace-action-menu" aria-label={label} aria-describedby={description ? `${id}-description` : undefined}
      onClose={event => {
        if (event.currentTarget.returnValue === 'action') return;
        const button = trigger.current;
        (button?.getClientRects().length ? button : fallbackFocus?.current)?.focus({ preventScroll: true });
      }}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="workspace-action-menu-options">
        {description && <p id={`${id}-description`} className="workspace-action-menu-description">{description}</p>}
        {actions.map(action => <button key={action.label} type="button" disabled={action.disabled} aria-pressed={action.pressed} onClick={() => {
          menu.current?.close('action');
          action.run();
        }}>{action.icon}{action.label}</button>)}
      </div>
    </dialog>
  </>;
}
