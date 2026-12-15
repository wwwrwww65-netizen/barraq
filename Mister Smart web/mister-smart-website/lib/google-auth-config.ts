export interface GoogleAuthConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
}

export const DEFAULT_GOOGLE_AUTH_CONFIG: GoogleAuthConfig = {
  enabled: true,
  clientId: "",
  clientSecret: "",
};
