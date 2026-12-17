import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const endpoint = process.env.PRONUNCIATION_API_URL?.trim().replace(/\/$/, '')
  if (!endpoint) return NextResponse.json({ error: 'Chưa cấu hình máy chủ TTS tiếng Việt.' }, { status: 503 })
  let body: { text?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 400 }) }
  if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 5000) return NextResponse.json({ error: 'Nội dung hướng dẫn không hợp lệ.' }, { status: 400 })
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'audio/*' })
  const key = process.env.PRONUNCIATION_API_KEY
  if (key) headers.set('Authorization', `Bearer ${key}`)
  try {
    const upstream = await fetch(`${endpoint}/tts-vi`, { method: 'POST', headers, body: JSON.stringify({ text: body.text.trim() }), cache: 'no-store', signal: AbortSignal.timeout(45000) })
    if (!upstream.ok) return NextResponse.json({ error: `VieNeu-TTS trả về lỗi (${upstream.status}).` }, { status: 502 })
    const contentType = upstream.headers.get('content-type')
    if (!contentType?.startsWith('audio/')) return NextResponse.json({ error: 'VieNeu-TTS chưa trả về dữ liệu âm thanh.' }, { status: 502 })
    const audio = await upstream.arrayBuffer()
    if (!audio.byteLength || audio.byteLength > 20 * 1024 * 1024) return NextResponse.json({ error: 'Âm thanh tiếng Việt trả về không hợp lệ.' }, { status: 502 })
    return new Response(audio, { headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return NextResponse.json({ error: 'Không thể kết nối VieNeu-TTS hoặc đã hết thời gian chờ.' }, { status: 502 })
  }
}
