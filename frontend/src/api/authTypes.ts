export type UserRole = 'user' | 'admin';

export interface BodyProfile {
  height_cm?: number | null;
  weight_kg?: number | null;
  chest_cm?: number | null;
  waist_cm?: number | null;
  hip_cm?: number | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  provider: 'local' | 'google';
  avatarUrl?: string | null;
  isVerified: boolean;
  hasPassword?: boolean;
  bodyProfile?: BodyProfile | null;
  createdAt?: string;
}

export interface AdminUser extends User {
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil?: string | null;
  lastLoginAt?: string | null;
}

export interface AuditLogItem {
  id: number;
  user_id?: string | null;
  email?: string | null;
  event_type: string;
  ip_address?: string | null;
  user_agent?: string | null;
  success: boolean;
  detail?: string | null;
  created_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AdminOverviewStats {
  total_users: number;
  active_users: number;
  locked_users: number;
  google_users: number;
  local_users: number;
  verified_users: number;
  admin_users: number;
  total_audit_logs: number;
  risk_audit_logs: number;
  cache_backend: 'redis' | 'memory_fallback';
  recent_logs: AuditLogItem[];
  event_types: string[];
}

export interface AdminUsersQuery {
  page?: number;
  page_size?: number;
  search?: string;
  role?: 'user' | 'admin';
  is_active?: boolean;
  locked_only?: boolean;
}

export interface AdminAuditLogsQuery {
  page?: number;
  page_size?: number;
  event_type?: string;
  search?: string;
  email?: string;
  success?: boolean;
  risk_only?: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface RegisterCredentials {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  agreeTerms: boolean;
}

export interface VerifyOtpPayload {
  email: string;
  otpCode: string;
  purpose?: 'register' | 'reset_password';
}

export interface ResetPasswordPayload {
  email: string;
  otpCode: string;
  newPassword: string;
  confirmPassword: string;
}

export interface UpdateProfilePayload {
  full_name?: string;
  avatar_url?: string | null;
  body_profile?: BodyProfile | null;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  message: string;
}

export interface MessageApiResponse {
  message: string;
  email?: string | null;
  requires_otp?: boolean;
}

export interface GoogleConfigResponse {
  enabled: boolean;
  client_id?: string | null;
  auth_url?: string | null;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

export class AuthApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
