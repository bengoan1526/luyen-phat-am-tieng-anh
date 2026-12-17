import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const endpoint = process.env.PRONUNCIATION_API_URL?.trim().replace(/\/$/, '')
  if (!endpoint) return NextResponse.json({ error: 'Chưa cấu hình máy chủ phát âm.' }, { status: 503 })
  let body: { text?: unknown; voice?: unknown; speed?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 400 }) }
  if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) return NextResponse.json({ error: 'Nội dung đọc không hợp lệ.' }, { status: 400 })
  const voice = typeof body.voice === 'string' && /^[a-z]{2}_[a-z]+$/i.test(body.voice) ? body.voice : 'af_heart'
  const speed = typeof body.speed === 'number' && Number.isFinite(body.speed) ? Math.min(1.5, Math.max(0.5, body.speed)) : 1
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'audio/*' })
  const key = process.env.PRONUNCIATION_API_KEY
  if (key) headers.set('Authorization', `Bearer ${key}`)
  try {
    const upstream = await fetch(`${endpoint}/tts`, { method: 'POST', headers, body: JSON.stringify({ text: body.text.trim(), voice, speed }), cache: 'no-store', signal: AbortSignal.timeout(45000) })
    if (!upstream.ok) return NextResponse.json({ error: `Máy chủ phát âm trả về lỗi (${upstream.status}).` }, { status: 502 })
    const audio = await upstream.arrayBuffer()
    if (!audio.byteLength || audio.byteLength > 20 * 1024 * 1024) return NextResponse.json({ error: 'Âm thanh trả về không hợp lệ.' }, { status: 502 })
    return new Response(audio, { headers: { 'Content-Type': upstream.headers.get('content-type')?.startsWith('audio/') ? upstream.headers.get('content-type')! : 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return NextResponse.json({ error: 'Không thể kết nối máy chủ phát âm hoặc đã hết thời gian chờ.' }, { status: 502 })
  }
}
