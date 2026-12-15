"use client";

import type { ReactNode } from "react";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/ui/Modal";

interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  destructive?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "تأیید",
  cancelLabel = "انصراف",
  loading = false,
  destructive = false,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onClose} size="md" ariaLabel={title}>
      <ModalHeader title={title} onClose={onClose} />
      <ModalBody>
        <div className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          {description}
        </div>
      </ModalBody>
      <ModalFooter>
        <button
          type="button"
          disabled={loading}
          onClick={onConfirm}
          className={`flex-1 rounded-xl disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors ${
            destructive
              ? "bg-[#DC2626] hover:bg-red-700"
              : "bg-[#2563EB] hover:bg-[#1E40AF]"
          }`}
        >
          {loading ? "در حال انجام..." : confirmLabel}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={onClose}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          {cancelLabel}
        </button>
      </ModalFooter>
    </Modal>
  );
}
