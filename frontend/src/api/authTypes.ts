export type UserRole = 'user' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  provider: 'local' | 'google';
  avatarUrl?: string | null;
  isVerified: boolean;
  createdAt?: string;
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
