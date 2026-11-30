'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import { useOverlayRegistration } from './useOverlayRegistration';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Basic focus management for dialogs/sheets: remembers the previously focused
 * element, moves focus into the panel on open (first field by default), and
 * contains Tab / Shift+Tab within it. Escape invokes onClose.
 */
export function useDialogBehaviour(
  open: boolean,
  panelRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  opts: { autoFocusFirst?: boolean } = {},
) {
  const { autoFocusFirst = true } = opts;

  // §4: every dialog/sheet/menu that uses this behaviour also lands on the Back
  // stack, so the Android hardware Back closes the topmost overlay instead of
  // exiting the app. Inert on web (nothing pops the stack there).
  useOverlayRegistration(open, onClose);

  // Callers pass inline arrows (`onClose={() => setOpen(false)}`), so the prop
  // identity changes on every parent render — including each keystroke in a
  // dialog form. Keeping it in a ref keeps the effect below keyed on `open`
  // only; otherwise its cleanup/re-run steals focus from the field being typed
  // in and the Android soft keyboard dismisses after every character.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (autoFocusFirst) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (first ?? panel).focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!active || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, [open, panelRef, autoFocusFirst]);
}

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Accessible name for the dialog (visible title text works well). */
  ariaLabel: string;
  /** Classes for the inner sheet/panel (replaces the old duplicated panel wrapper). */
  panelClassName?: string;
  /**
   * 'sheet' (default) docks the panel to the bottom edge on phones; 'center'
   * floats it mid-screen. Centered is what a short, one-field-at-a-time form
   * wants: the focused input stays clear of the soft keyboard instead of being
   * pushed off the top of a bottom-docked sheet.
   */
  position?: 'sheet' | 'center';
  children: React.ReactNode;
}

/**
 * Shared modal shell: backdrop-tap close, Escape close, role="dialog"
 * aria-modal="true" and a basic focus trap on open. Used by the AddVehicle,
 * FuelLog and MaintenanceLog sheets.
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  ariaLabel,
  panelClassName = '',
  position = 'sheet',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBehaviour(isOpen, panelRef, onClose);

  const onBackdropMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  if (!isOpen) return null;

  const centered = position === 'center';

  return (
    <div
      onMouseDown={onBackdropMouseDown}
      className={`fixed inset-0 bg-black/75 backdrop-blur-sm flex justify-center z-50 animate-in fade-in duration-150 ${
        centered ? 'items-center p-4' : 'items-end sm:items-center sm:p-4'
      }`}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        className={`bg-slate-950 border border-slate-800 w-full p-5 sm:p-6 space-y-4 overflow-y-auto shadow-2xl outline-none max-h-[92vh] sm:max-h-[85vh] ${
          centered ? 'rounded-2xl' : 'rounded-t-3xl sm:rounded-2xl'
        } ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
};

export default Modal;
