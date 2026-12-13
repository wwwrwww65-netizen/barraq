export interface GoogleAuthConfig {
  enabled: boolean;
  clientId: string;
}

export const DEFAULT_GOOGLE_AUTH_CONFIG: GoogleAuthConfig = {
  enabled: true,
  clientId: "",
};
