# MISTER SMART Website — Local Run & Operations Guide

## 1. Prerequisites
- Node.js 20+
- npm 10+

## 2. Local Setup & Run
```powershell
cd "e:\Mister Smart web\mister-smart-website"
copy .env.example .env
npm install
npx prisma generate
npx prisma db push
npm run dev
```

Open in browser: `http://localhost:3000` (redirects to `/ar`, or visit `/en` for English).

## 3. Production & Safety Rules
- Never connect `DATABASE_URL` to the existing platform database.
- Set strong `AUTH_SECRET` and `SESSION_SECRET` in production environment variables.
- Never commit `.env` files or secrets to Git.
