import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const endpoint = process.env.PRONUNCIATION_API_URL?.trim().replace(/\/$/, '')
  if (!endpoint) return NextResponse.json({ error: 'Chưa cấu hình máy chủ chấm phát âm.' }, { status: 503 })
  let form: FormData
  try { form = await request.formData() } catch { return NextResponse.json({ error: 'Dữ liệu ghi âm không hợp lệ.' }, { status: 400 }) }
  const audio = form.get('audio')
  const text = form.get('text')
  const accent = form.get('accent')
  if (!(audio instanceof File) || !audio.size || audio.size > 12 * 1024 * 1024) return NextResponse.json({ error: 'Bản ghi phải có dung lượng từ 1 byte đến 12 MB.' }, { status: 400 })
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) return NextResponse.json({ error: 'Câu cần chấm không hợp lệ.' }, { status: 400 })
  if (accent !== 'en-US' && accent !== 'en-GB') return NextResponse.json({ error: 'Giọng đọc không hợp lệ.' }, { status: 400 })
  const forwarded = new FormData()
  forwarded.set('audio', audio, audio.name || 'recording.webm')
  forwarded.set('text', text.trim())
  forwarded.set('accent', accent)
  const headers = new Headers({ Accept: 'application/json' })
  const key = process.env.PRONUNCIATION_API_KEY
  if (key) headers.set('Authorization', `Bearer ${key}`)
  try {
    const upstream = await fetch(`${endpoint}/score`, { method: 'POST', headers, body: forwarded, cache: 'no-store', signal: AbortSignal.timeout(60000) })
    if (!upstream.ok) return NextResponse.json({ error: `Máy chủ chấm phát âm trả về lỗi (${upstream.status}).` }, { status: 502 })
    const result = await upstream.json() as { score?: unknown; words?: unknown; phonemes?: unknown; feedback?: unknown; transcript?: unknown }
    if (typeof result.score !== 'number' || !Number.isFinite(result.score) || result.score < 0 || result.score > 100 || !Array.isArray(result.words)) return NextResponse.json({ error: 'Phản hồi máy chủ không đúng hợp đồng /score.' }, { status: 502 })
    const cleanMatches = (items: unknown[]) => items.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const value = item as Record<string, unknown>
      const expected = typeof value.expected === 'string' ? value.expected : typeof value.word === 'string' ? value.word : ''
      if (!expected || typeof value.heard !== 'string' || !['correct', 'near', 'wrong'].includes(String(value.status))) return []
      return [{ expected: expected.slice(0, 100), heard: value.heard.slice(0, 100), status: value.status, word: typeof value.word === 'string' ? value.word.slice(0, 100) : undefined }]
    })
    return NextResponse.json({ score: Math.round(result.score), words: cleanMatches(result.words), phonemes: Array.isArray(result.phonemes) ? cleanMatches(result.phonemes) : [], feedback: typeof result.feedback === 'string' ? result.feedback.slice(0, 1000) : '', transcript: typeof result.transcript === 'string' ? result.transcript.slice(0, 4000) : '' })
  } catch {
    return NextResponse.json({ error: 'Không thể kết nối máy chủ chấm phát âm hoặc đã hết thời gian chờ.' }, { status: 502 })
  }
}
