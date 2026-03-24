import { SignJWT }   from 'jose';
import { cookies }    from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET!);

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();

    const res  = await fetch(`${process.env.BACKEND_URL}/api/register`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username, password }),
    });
    const data = await res.json();

    if (!data.ok) {
      return NextResponse.json({ ok: false, error: data.error }, { status: 400 });
    }

    const token = await new SignJWT({ username: data.user.username, role: data.user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('7d')
      .sign(SECRET);

    cookies().set('session', token, {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path:     '/',
      maxAge:   60 * 60 * 24 * 7,
    });

    return NextResponse.json({ ok: true, user: data.user });
  } catch (err) {
    console.error('[auth/register]', err);
    return NextResponse.json({ ok: false, error: 'Error interno' }, { status: 500 });
  }
}
