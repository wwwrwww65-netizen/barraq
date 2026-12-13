export type PaymentProvider = "MOYASAR" | "TAP" | "STRIPE";

export interface PaymentGatewayConfig {
  provider: PaymentProvider;
  mode: "TEST" | "LIVE";
  enabled: boolean;
  publishableKey: string;
  apiBaseUrl: string;
  methods: {
    mada: boolean;
    visa: boolean;
    mastercard: boolean;
    applePay: boolean;
    bankTransfer: boolean;
    whatsappDirect: boolean;
  };
  bankInfo: {
    bankName: string;
    accountHolder: string;
    iban: string;
  };
}

export const DEFAULT_PAYMENT_GATEWAY: PaymentGatewayConfig = {
  provider: "MOYASAR",
  mode: "TEST",
  enabled: true,
  publishableKey: "",
  apiBaseUrl: "https://api.moyasar.com/v1",
  methods: {
    mada: true,
    visa: true,
    mastercard: true,
    applePay: true,
    bankTransfer: true,
    whatsappDirect: true,
  },
  bankInfo: {
    bankName: "",
    accountHolder: "",
    iban: "",
  },
};
