"use client";

import { LogOut, UserCog } from "lucide-react";
import type { StudentProfile, StudentSessionUser } from "@/types/student";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/Modal";
import { StudentProfileForm } from "@/components/StudentProfileForm";

interface StudentProfileModalProps {
  open: boolean;
  user: StudentSessionUser;
  requireCompletion: boolean;
  onClose: () => void;
  onSaved: (profile: StudentProfile) => Promise<void> | void;
  onSignOut: () => Promise<void>;
}

export function StudentProfileModal({
  open,
  user,
  requireCompletion,
  onClose,
  onSaved,
  onSignOut,
}: StudentProfileModalProps) {
  return (
    <Modal
      open={open}
      onClose={requireCompletion ? () => {} : onClose}
      closeOnOverlayClick={!requireCompletion}
      closeOnEscape={!requireCompletion}
      size="lg"
      ariaLabelledBy="student-profile-modal-title"
    >
      <ModalHeader
        title={requireCompletion ? "تکمیل پروفایل دانش‌آموز" : "ویرایش پروفایل"}
        subtitle={
          requireCompletion
            ? "برای تکمیل حساب کاربری و همگام‌سازی نتایج، این اطلاعات کوتاه را ثبت کنید."
            : "اطلاعات پایه حساب دانش‌آموزی شما"
        }
        titleId="student-profile-modal-title"
        onClose={requireCompletion ? undefined : onClose}
        closeLabel="بستن پنجره پروفایل"
        icon={
          <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <UserCog className="w-4 h-4" aria-hidden="true" />
          </div>
        }
      />

      <ModalBody>
        <StudentProfileForm
          email={user.email}
          googleName={user.name}
          googleGivenName={user.googleGivenName}
          googleFamilyName={user.googleFamilyName}
          initialProfile={user.profile}
          submitLabel={requireCompletion ? "تکمیل ثبت‌نام و ورود" : "ذخیره تغییرات"}
          onSaved={onSaved}
          secondaryAction={
            requireCompletion ? (
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                خروج از این حساب
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors"
              >
                انصراف
              </button>
            )
          }
        />
      </ModalBody>
    </Modal>
  );
}
