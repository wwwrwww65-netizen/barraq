import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (/^\/google[a-zA-Z0-9_-]+\.html$/i.test(pathname)) {
    const file = pathname.slice(1);
    const url = req.nextUrl.clone();
    url.pathname = "/api/public/google-verify";
    url.searchParams.set("file", file);
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|brand/|downloads/|api/).*)"],
};
