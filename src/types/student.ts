import type { CompletedPackageResult, Grade } from "./quiz";

export type StudentGender = "female" | "male";

export interface StudentProfile {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  gender: StudentGender;
  grade: Grade | null;
  birthYear: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentProfileInput {
  firstName: string;
  lastName: string;
  gender: StudentGender;
  grade: Grade | null;
  birthYear: number | null;
}

export interface StudentSessionUser {
  id: string;
  email: string;
  emailVerified: Date | null;
  name?: string | null;
  image?: string | null;
  googleGivenName?: string | null;
  googleFamilyName?: string | null;
  profileCompleted: boolean;
  profile: Omit<StudentProfile, "userId" | "email" | "createdAt" | "updatedAt"> | null;
}

export interface StudentSyncRequestPayload {
  results: CompletedPackageResult[];
  visitorToken?: string;
  migrateGuest?: boolean;
}

export interface StudentSyncSummary {
  insertedAttempts: number;
  deduplicatedAttempts: number;
  updatedPackages: number;
  keptRemotePackages: number;
  ignoredStaleResets: number;
}

export interface StudentSyncResponse {
  ok: true;
  resultsMap: Record<string, CompletedPackageResult>;
  summary: StudentSyncSummary;
  syncedAt: string;
}
