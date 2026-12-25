import { z } from "zod";

export const registerSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(6).max(30).optional(),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().min(2).max(160),
  password: z.string().min(1),
});

export const contactSchema = z.object({
  fullName: z.string().min(2).max(120),
  contact: z.string().min(3).max(150),
  subject: z.string().min(2).max(200),
  message: z.string().min(5).max(3000),
  privacyAccepted: z.literal(true),
});

export const createOrderSchema = z.object({
  title: z.string().min(2).max(200),
  productId: z.string().optional(),
  serviceId: z.string().optional(),
  notes: z.string().max(2000).optional(),
});

export const createTicketSchema = z.object({
  productOrService: z.string().max(150).optional(),
  issueType: z.string().min(2).max(100),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  subject: z.string().min(3).max(200),
  body: z.string().min(5).max(4000),
});

export const marketerApplySchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  city: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  preferredContact: z.string().max(100).optional(),
  sponsorCode: z.string().trim().max(32).optional().or(z.literal("")),
  termsAccepted: z.literal(true),
});

export const withdrawalSchema = z.object({
  amount: z.number().positive(),
  paymentMethod: z.string().min(2).max(100),
  paymentDetail: z.string().min(3).max(300),
});
