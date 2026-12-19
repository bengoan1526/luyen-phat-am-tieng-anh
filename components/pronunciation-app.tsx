'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, BookOpen, Check, ChevronLeft, ChevronRight, CircleHelp, Headphones, Mic, Pause, Play, RotateCcw, Settings2, Sparkles, Volume2, WandSparkles } from 'lucide-react'
import ieltsData from '@/lib/ielts-lessons.json'

type Accent = 'en-US' | 'en-GB'
type WordResult = { expected: string; heard: string; status: 'correct' | 'near' | 'wrong'; word?: string }
type Score = { score: number; words: WordResult[]; phonemes?: WordResult[]; feedback?: string; source: 'server' | 'fallback'; transcript?: string }
type Attempt = { score: number; at: string; transcript?: string; feedback: string; errorWords: string[] }
type Sentence = { text: string; score: Score | null; history: Attempt[] }
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((event: any) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }

const sampleParagraph = 'Good morning! My name is Emma, and I am learning English pronunciation. I practice a little every day because clear speech helps me feel more confident. What do you like to do in your free time?'
const voices = [
  { voice: 'af_heart', label: 'Mỹ · Heart', accent: 'en-US' as Accent },
  { voice: 'af_bella', label: 'Mỹ · Bella', accent: 'en-US' as Accent },
  { voice: 'af_nicole', label: 'Mỹ · Nicole', accent: 'en-US' as Accent },
  { voice: 'bf_emma', label: 'Anh · Emma', accent: 'en-GB' as Accent },
  { voice: 'bf_isabella', label: 'Anh · Isabella', accent: 'en-GB' as Accent },
]
const RecognitionConstructor = () => typeof window === 'undefined' ? undefined : ((window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ?? (window as Window & { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition)

function splitSentences(text: string) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean)
}

function normalizeWords(text: string) {
  return text.toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]+/g) ?? []
}

function compareWords(expected: string, heard: string): Score {
  const wanted = normalizeWords(expected)
  const said = normalizeWords(heard)
  const words = wanted.map((word, index) => {
    const match = said[index]
    if (word === match) return { expected: word, heard: match, status: 'correct' as const }
    if (match && (word.startsWith(match) || match.startsWith(word) || levenshtein(word, match) <= 1)) return { expected: word, heard: match, status: 'near' as const }
    return { expected: word, heard: match ?? '—', status: 'wrong' as const }
  })
  const correct = words.filter((word) => word.status === 'correct').length
  const near = words.filter((word) => word.status === 'near').length
  return { score: wanted.length ? Math.round(((correct + near * 0.5) / wanted.length) * 100) : 0, words, source: 'fallback', transcript: heard }
}

function articulationHint(expected: string, heard: string) {
  const pair = `${expected} ${heard}`.toLowerCase()
  if (/θ|ð/.test(pair)) return 'Đưa đầu lưỡi chạm nhẹ giữa hai hàm răng, thổi hơi ra; với /ð/ thì rung nhẹ dây thanh.'
  if (/\br\b|ɹ/.test(pair)) return 'Cuộn nhẹ đầu lưỡi ra sau, không chạm vòm miệng; giữ luồng hơi liên tục.'
  if (/\bl\b/.test(pair)) return 'Chạm đầu lưỡi lên lợi ngay sau răng trên, để hơi thoát hai bên lưỡi.'
  if (/\bv\b/.test(pair)) return 'Đặt răng trên chạm nhẹ môi dưới và rung dây thanh khi đẩy hơi.'
  if (/\bw\b/.test(pair)) return 'Tròn môi như bắt đầu huýt sáo, rồi mở môi nhanh; không để răng chạm môi.'
  if (/(final|ending|coda|âm cuối)/.test(pair)) return 'Giữ phụ âm cuối rõ và dứt gọn; không thêm nguyên âm sau âm cuối.'
  if (/[ːˑˈˌ]/.test(pair) || /long|short|length|stress/.test(pair)) return 'Kéo dài đúng nguyên âm được đánh dấu; với trọng âm, nhấn rõ âm tiết chính và giảm nhẹ các âm tiết còn lại.'
  return 'Nghe mẫu chậm, giữ đúng vị trí lưỡi và môi theo âm mục tiêu rồi đọc lại từ đó.'
}

function fallbackWordHint(word: string) {
  const lower = word.toLowerCase()
  if (lower.includes('th')) return 'Gợi ý từ chính tả: thử đặt đầu lưỡi nhẹ giữa hai hàm răng và thổi hơi. Đây chỉ là gợi ý, không phải âm được nhận diện.'
  if (lower.includes('r')) return 'Gợi ý từ chính tả: cuộn nhẹ đầu lưỡi ra sau, không chạm vòm miệng. Đây chỉ là gợi ý, không phải âm được nhận diện.'
  if (lower.includes('l')) return 'Gợi ý từ chính tả: chạm đầu lưỡi lên lợi sau răng trên. Đây chỉ là gợi ý, không phải âm được nhận diện.'
  if (lower.includes('v')) return 'Gợi ý từ chính tả: răng trên chạm nhẹ môi dưới, đẩy hơi và rung dây thanh. Đây chỉ là gợi ý, không phải âm được nhận diện.'
  if (lower.includes('w')) return 'Gợi ý từ chính tả: tròn môi rồi mở nhanh, không chạm răng vào môi. Đây chỉ là gợi ý, không phải âm được nhận diện.'
  return 'Nghe mẫu từ chậm rồi đọc lại. Đây là gợi ý luyện từ, không phải phân tích âm cụ thể.'
}

function buildGuide(score: Score, sentenceNumber: number, total: number, threshold: number) {
  const errors = score.words.filter((item) => item.status !== 'correct').slice(0, 2)
  const words = errors.length ? errors.map((item) => {
    if (score.source === 'fallback') return `Từ ${item.expected}${item.heard === '—' ? ' bị thiếu' : ` nhận dạng thành ${item.heard}`}. ${fallbackWordHint(item.expected)}`
    const phonemes = (score.phonemes ?? []).filter((sound) => sound.word?.toLowerCase() === item.expected.toLowerCase())
    const detail = phonemes.length ? phonemes.map((sound) => `âm đúng ${sound.expected}, âm người dùng nói thành ${sound.heard}. ${articulationHint(sound.expected, sound.heard)}`).join(' ') : `Từ này được máy chủ nghe thành ${item.heard}. Máy chủ chưa trả về IPA theo từ, nên không thể xác định chính xác âm sai. ${articulationHint('', '')}`
    return `Từ ${item.expected}: ${detail}`
  }).join(' ') : 'Không có từ sai hoặc thiếu được nhận diện.'
  const result = score.source === 'fallback' ? 'Đây là chấm dự phòng mức từ, chưa phân tích từng âm; không có âm nghe được từ server.' : 'Các âm đúng và âm nghe được chỉ được đọc từ dữ liệu máy chủ.'
  const seriousErrors = score.words.some((item) => item.status === 'wrong') || (score.source === 'server' && (score.phonemes ?? []).some((item) => item.status === 'wrong'))
  const next = score.score >= threshold && !seriousErrors ? (sentenceNumber < total ? `Bạn đạt ngưỡng ${threshold} điểm và không còn lỗi đỏ nghiêm trọng. Có thể qua câu tiếp theo.` : `Bạn đạt ngưỡng ${threshold} điểm và không còn lỗi đỏ nghiêm trọng. Đây là câu cuối.`) : score.score >= threshold ? 'Điểm đã đạt ngưỡng nhưng vẫn còn lỗi đỏ nghiêm trọng. Hãy sửa âm hoặc từ được đánh dấu đỏ trước, rồi đọc lại cả câu.' : `Dưới ngưỡng ${threshold} điểm. Sau khi nghe mẫu chậm, hãy đọc lại các từ này rồi ghi âm đọc lại cả câu.`
  return `Câu ${sentenceNumber}. Bạn đạt ${score.score} trên 100 điểm. ${words} ${result} ${score.feedback ?? ''} ${next}`.trim()
}

function levenshtein(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const saved = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = saved
    }
  }
  return row[b.length]
}

export default function PronunciationApp() {
  const [draft, setDraft] = useState(sampleParagraph)
  const [selectedLessonId, setSelectedLessonId] = useState('')
  const selectedLesson = ieltsData.lessons.find((lesson) => lesson.id === selectedLessonId)
  const [sentences, setSentences] = useState<Sentence[]>([])
  const [current, setCurrent] = useState(0)
  const [accent, setAccent] = useState<Accent>('en-US')
  const [voice, setVoice] = useState('af_heart')
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [threshold, setThreshold] = useState(80)
  const [notice, setNotice] = useState('')
  const [engine, setEngine] = useState('Máy chủ Kokoro chưa kết nối')
  const [kokoroState, setKokoroState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [recording, setRecording] = useState(false)
  const [recognitionAvailable, setRecognitionAvailable] = useState(true)
  const [audioUrl, setAudioUrl] = useState('')
  const audioUrlRef = useRef('')
  const [scoring, setScoring] = useState(false)
  const [glossoConfigured, setGlossoConfigured] = useState(true)
  const [guideEnabled, setGuideEnabled] = useState(true)
  const [autoMode, setAutoMode] = useState(false)
  const [autoPhase, setAutoPhase] = useState('')
  const [guideText, setGuideText] = useState('')
  const [selectedWordIndex, setSelectedWordIndex] = useState<number | null>(null)
  const mediaRecorder = useRef<MediaRecorder | null>(null)
  const mediaStream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const speechRecognition = useRef<Recognition | null>(null)
  const transcript = useRef('')
  const activeAudio = useRef<HTMLAudioElement | null>(null)
  const ttsCache = useRef(new Map<string, Promise<Blob>>())
  const autoRef = useRef(false)
  const discardRef = useRef(false)
  const vadRef = useRef<{ctx: AudioContext; timer: number} | null>(null)
  const sentencesRef = useRef<Sentence[]>([])
  const thresholdRef = useRef(80)
  const guideEnabledRef = useRef(true)
  const selectedSentence = sentences[current]
  const averageScore = useMemo(() => {
    const scored = sentences.flatMap((sentence) => sentence.score ? [sentence.score.score] : [])
    return scored.length ? Math.round(scored.reduce((sum, value) => sum + value, 0) / scored.length) : null
  }, [sentences])
  const commonErrors = useMemo(() => {
    const counts = new Map<string, number>()
    sentences.forEach((sentence) => sentence.history.forEach((attempt) => {
      attempt.errorWords.forEach((word) => counts.set(word, (counts.get(word) ?? 0) + 1))
    }))
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  }, [sentences])

  useEffect(() => { setRecognitionAvailable(Boolean(RecognitionConstructor())) }, [])
  useEffect(() => { sentencesRef.current = sentences }, [sentences])
  useEffect(() => { thresholdRef.current = threshold }, [threshold])
  useEffect(() => { guideEnabledRef.current = guideEnabled }, [guideEnabled])

  useEffect(() => {
    audioUrlRef.current = audioUrl
  }, [audioUrl])

  useEffect(() => () => {
    mediaStream.current?.getTracks().forEach((track) => track.stop())
    activeAudio.current?.pause()
    window.speechSynthesis?.cancel()
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
  }, [])

  function chooseLesson(id: string) {
    const lesson = ieltsData.lessons.find((item) => item.id === id)
    setSelectedLessonId(id)
    if (!lesson) return
    if (autoRef.current) stopAuto()
    setDraft(lesson.dialogue.join(' '))
    setSentences([]); sentencesRef.current = []
    setCurrent(0); setGuideText(''); setSelectedWordIndex(null)
    setNotice(`Đã nạp Tuần ${lesson.week}: ${lesson.title}. Bấm Bắt đầu luyện để nghe và nói theo từng câu.`)
  }

  function beginPractice() {
    const parsed = splitSentences(draft)
    if (!parsed.length) { setNotice('Dán hoặc nhập một đoạn văn tiếng Anh trước nhé.'); return }
    const list = parsed.map((text) => ({ text, score: null, history: [] }))
    setSentences(list); sentencesRef.current = list
    setCurrent(0); setNotice(''); setGuideText('')
    setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return '' })
    autoRef.current = true; setAutoMode(true)
    void runAutoSentence(0, list)
  }

  function fetchTts(text: string, slow = false) {
    const key = `${voice}|${slow ? 0.65 : 1}|${text}`
    let pending = ttsCache.current.get(key)
    if (!pending) {
      pending = fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice, speed: slow ? 0.65 : 1 }) })
        .then(async (response) => { if (!response.ok) throw new Error('TTS'); const blob = await response.blob(); if (!blob.size) throw new Error('TTS'); return blob })
      ttsCache.current.set(key, pending)
      pending.catch(() => ttsCache.current.delete(key))
    }
    return pending
  }

  useEffect(() => {
    if (selectedSentence?.text) void fetchTts(selectedSentence.text).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, sentences.length, voice])

  async function playExample(slow = false, text = selectedSentence?.text) {
    if (!text) return
    setNotice('')
    setKokoroState('loading')
    setEngine('Đang yêu cầu giọng đọc từ máy chủ…')
    try {
      const blob = await fetchTts(text, slow)
      const url = URL.createObjectURL(blob)
      setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return url })
      const player = new Audio(url)
      activeAudio.current = player
      setKokoroState('ready')
      setEngine(`Kokoro · ${voice} · máy chủ`)
      await new Promise<void>((resolve) => { player.onended = () => resolve(); player.onerror = () => resolve(); void player.play().catch(() => resolve()) })
    } catch {
      setKokoroState('error')
      const available = window.speechSynthesis?.getVoices() ?? []
      const preferred = accent === 'en-US' ? 'Google US English' : 'Google UK English'
      const chosen = available.find((candidate) => candidate.name === preferred) ?? available.find((candidate) => candidate.lang === accent) ?? available.find((candidate) => candidate.lang.startsWith(accent.slice(0, 2)))
      if (!window.speechSynthesis) { setNotice('Chưa cấu hình/không kết nối được máy chủ phát âm và trình duyệt không có giọng đọc dự phòng.'); setEngine('Không có giọng đọc'); return }
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = accent
      utterance.rate = slow ? 0.62 : 1
      if (chosen) utterance.voice = chosen
      setEngine(`Giọng dự phòng · ${chosen?.name ?? (accent === 'en-US' ? 'English (US)' : 'English (UK)')}`)
      setNotice('Chưa cấu hình/không gọi được máy chủ Kokoro. Đang dùng giọng đọc dự phòng của trình duyệt.')
      await new Promise<void>((resolve) => { utterance.onend = () => resolve(); utterance.onerror = () => resolve(); window.speechSynthesis.cancel(); window.speechSynthesis.speak(utterance) })
    }
  }

  async function speakGuide(fullText: string, sampleText = selectedSentence?.text, withSample = true) {
    const text = fullText.slice(0, 220)
    if (!text) return
    const playSlowSample = async () => { if (withSample && sampleText) await playExample(true, sampleText) }
    try {
      const response = await fetch('/api/tts-vi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
      if (!response.ok) throw new Error('Vietnamese TTS unavailable')
      const audio = await response.blob()
      if (!audio.size) throw new Error('Empty audio')
      const url = URL.createObjectURL(audio)
      const player = new Audio(url)
      activeAudio.current = player
      await new Promise<void>((resolve) => { player.onended = () => { URL.revokeObjectURL(url); resolve() }; player.onerror = () => resolve(); void player.play().catch(() => resolve()) })
      await playSlowSample(); return
    } catch {
      const voicesAvailable = window.speechSynthesis?.getVoices() ?? []
      const vietnameseVoice = voicesAvailable.find((item) => item.lang.toLowerCase().startsWith('vi'))
      if (!window.speechSynthesis || !vietnameseVoice) {
        setNotice('Không tìm thấy giọng tiếng Việt trên máy chủ hoặc trình duyệt. Hướng dẫn vẫn hiển thị bằng chữ.')
        await playSlowSample(); return
      }
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'vi-VN'
      utterance.rate = 0.95
      utterance.voice = vietnameseVoice
      await new Promise<void>((resolve) => { utterance.onend = () => resolve(); utterance.onerror = () => resolve(); window.speechSynthesis.cancel(); window.speechSynthesis.speak(utterance) })
      await playSlowSample()
    }
  }

  async function runAutoSentence(index: number, list = sentencesRef.current) {
    if (!autoRef.current || !list[index]) return
    setCurrent(index)
    setAutoPhase('Đang đọc mẫu… mời nghe')
    await playExample(false, list[index].text)
    if (!autoRef.current) return
    setAutoPhase('Mời bạn đọc lại câu này')
    setNotice('Mời bạn đọc lại câu này. Đọc xong, im lặng khoảng 2 giây, app sẽ tự chấm.')
    await startRecording(true)
  }

  function stopAuto() {
    autoRef.current = false; setAutoMode(false); setAutoPhase('')
    activeAudio.current?.pause(); window.speechSynthesis?.cancel()
    if (vadRef.current) { window.clearInterval(vadRef.current.timer); void vadRef.current.ctx.close(); vadRef.current = null }
    if (mediaRecorder.current && mediaRecorder.current.state !== 'inactive') { discardRef.current = true; speechRecognition.current?.stop(); mediaRecorder.current.stop(); mediaStream.current?.getTracks().forEach((t) => t.stop()); setRecording(false) }
    setNotice('Đã dừng luồng tự động. Bạn vẫn dùng được nút nghe mẫu và ghi âm thủ công.')
  }

  function watchSilence(stream: MediaStream) {
    try {
      const ctx = new AudioContext(); const analyser = ctx.createAnalyser(); analyser.fftSize = 2048
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize); let spoken = false; let silentSince = 0; const started = Date.now()
      const timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(data)
        let sum = 0; for (const v of data) { const d = (v - 128) / 128; sum += d * d }
        const rms = Math.sqrt(sum / data.length); const now = Date.now()
        if (rms > 0.02) { spoken = true; silentSince = 0; setAutoPhase('Đang nghe bạn đọc…') }
        else if (spoken) { if (!silentSince) silentSince = now; else if (now - silentSince >= 1800) { window.clearInterval(timer); void ctx.close(); vadRef.current = null; setAutoPhase('Đang chấm…'); void stopRecording() } }
        else if (now - started > 20000) { window.clearInterval(timer); void ctx.close(); vadRef.current = null; setAutoPhase(''); setNotice('Chưa nghe thấy bạn đọc. Bấm ghi âm để thử lại.'); autoRef.current = false; setAutoMode(false); discardRef.current = true; void stopRecording() }
      }, 120)
      vadRef.current = { ctx, timer }
    } catch { /* VAD unavailable: manual stop still works */ }
  }

  async function startRecording(auto = false) {
    setNotice('')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setNotice('Trình duyệt này chưa hỗ trợ ghi âm. Hãy thử Chrome, Edge hoặc Safari mới nhất.'); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStream.current = stream
      chunks.current = []
      transcript.current = ''
      const RecognitionAPI = RecognitionConstructor()
      if (RecognitionAPI) {
        try {
          const recognizer = new RecognitionAPI()
          recognizer.lang = accent
          recognizer.continuous = true
          recognizer.interimResults = true
          recognizer.onresult = (event) => { transcript.current = Array.from(event.results as ArrayLike<{ 0: { transcript: string } }>).map((result) => result[0].transcript).join(' ').trim() }
          recognizer.onerror = () => { setNotice('Nhận dạng giọng nói không hoạt động. Bản ghi vẫn được giữ để nghe lại hoặc gửi máy chủ chấm.') }
          speechRecognition.current = recognizer
          recognizer.start()
        } catch { setRecognitionAvailable(false) }
      } else setRecognitionAvailable(false)
      const recorder = new MediaRecorder(stream)
      mediaRecorder.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data) }
      recorder.onstop = () => { void finishRecording(recorder.mimeType || 'audio/webm') }
      recorder.start()
      setRecording(true)
      if (auto) watchSilence(stream)
    } catch (error) {
      const denied = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError')
      setNotice(denied ? 'Bạn chưa cấp quyền micro. Hãy cho phép quyền micro trong trình duyệt rồi thử lại.' : 'Không thể mở micro. Kiểm tra thiết bị hoặc thử một trình duyệt khác nhé.')
      mediaStream.current?.getTracks().forEach((track) => track.stop())
    }
  }

  async function stopRecording() {
    if (!mediaRecorder.current || mediaRecorder.current.state === 'inactive') return
    setRecording(false)
    speechRecognition.current?.stop()
    mediaRecorder.current.stop()
    mediaStream.current?.getTracks().forEach((track) => track.stop())
  }

  async function afterScored(score: Score, guide: string) {
    if (!autoRef.current) { if (guideEnabledRef.current) void speakGuide(guide, score.words.find((w) => w.status !== 'correct')?.expected ?? selectedSentence?.text); return }
    setAutoPhase('Đang hướng dẫn sửa…')
    if (guideEnabledRef.current) await speakGuide(guide, undefined, false)
    if (!autoRef.current) return
    const serious = score.words.some((w) => w.status === 'wrong') || (score.source === 'server' && (score.phonemes ?? []).some((x) => x.status === 'wrong'))
    const passed = score.score >= thresholdRef.current && !serious
    if (passed && current < sentencesRef.current.length - 1) { setNotice('Đạt rồi! Qua câu tiếp theo.'); await runAutoSentence(current + 1) }
    else if (passed) { autoRef.current = false; setAutoMode(false); setAutoPhase(''); setNotice('Hoàn thành đoạn văn. Làm tốt lắm!') }
    else { setAutoPhase('Chưa đạt, mời đọc lại'); setNotice('Chưa đạt ngưỡng. Mời bạn đọc lại câu này.'); await startRecording(true) }
  }

  async function finishRecording(mimeType: string) {
    if (discardRef.current) { discardRef.current = false; return }
    const blob = new Blob(chunks.current, { type: mimeType })
    if (audioUrl) URL.revokeObjectURL(audioUrl)
    setAudioUrl(URL.createObjectURL(blob))
    if (!selectedSentence) return
    setScoring(true)
    setNotice('Đang gửi bản ghi để chấm…')
    try {
      const form = new FormData()
      form.set('audio', new File([blob], 'recording.webm', { type: mimeType }))
      form.set('text', selectedSentence.text)
      form.set('accent', accent)
      const response = await fetch('/api/score', { method: 'POST', body: form })
      const result = await response.json()
      if (response.ok && typeof result.score === 'number' && Array.isArray(result.words)) {
        const score: Score = { score: result.score, words: result.words, phonemes: Array.isArray(result.phonemes) ? result.phonemes : [], feedback: result.feedback, transcript: result.transcript, source: 'server' }
        saveScore(score)
        setGlossoConfigured(true)
        const guide = buildGuide(score, current + 1, sentences.length, threshold)
        setGuideText(guide)
        setSelectedWordIndex(null)
        setNotice('Đã chấm bằng máy chủ phát âm.')
        void afterScored(score, guide)
        return
      }
      if (response.status === 503) setGlossoConfigured(false)
      setNotice(result.error ?? 'Không gọi được máy chủ chấm. Đang thử chấm dự phòng mức từ.')
    } catch {
      setNotice('Không gọi được máy chủ chấm. Đang thử chấm dự phòng mức từ.')
    } finally { setScoring(false) }
    if (transcript.current.trim()) {
      const result = compareWords(selectedSentence.text, transcript.current)
      saveScore(result)
      const guide = buildGuide(result, current + 1, sentences.length, threshold)
      setGuideText(guide)
      setSelectedWordIndex(null)
      setNotice('Máy chủ chưa cấu hình/không gọi được. Chấm dự phòng mức từ (chưa chấm từng âm).')
      void afterScored(result, guide)
    } else if (!recognitionAvailable || !RecognitionConstructor()) {
      setNotice('Chưa cấu hình/không gọi được máy chủ chấm. Trình duyệt không hỗ trợ nhận dạng giọng nói nên không thể chấm; bạn vẫn có thể nghe lại bản ghi.')
    } else {
      setNotice('Chưa nhận được lời nói từ nhận dạng của trình duyệt. Hãy kiểm tra quyền micro và ghi lại câu nhé.')
    }
  }

  function saveScore(score: Score) {
    const attempt: Attempt = { score: score.score, at: new Date().toISOString(), transcript: score.transcript, feedback: score.feedback ?? (score.source === 'fallback' ? 'Chấm dự phòng mức từ; chưa chấm từng âm.' : 'Đã nhận kết quả chấm từ máy chủ.'), errorWords: score.words.filter((word) => word.status !== 'correct').map((word) => word.expected) }
    setSentences((previous) => previous.map((sentence, index) => index === current ? { ...sentence, score, history: [...sentence.history, attempt] } : sentence))
  }

  function retrySentence() {
    if (!selectedSentence) return
    setSentences((previous) => previous.map((sentence, index) => index === current ? { ...sentence, score: null } : sentence))
    setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return '' })
    setNotice('Đọc lại câu này và ghi âm để chấm lại nhé.')
  }

  function resetPractice() {
    setSentences((previous) => previous.map((sentence) => ({ ...sentence, score: null, history: [] })))
    setCurrent(0)
    setNotice('Đã làm lại đoạn văn. Điểm số đã được xóa.')
    setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return '' })
  }

  const progress = sentences.length ? Math.round(((current + (selectedSentence?.score ? 1 : 0)) / sentences.length) * 100) : 0
  const currentVoice = voices.find((item) => item.voice === voice) ?? voices[0]
  const hasSeriousErrors = selectedSentence?.score ? selectedSentence.score.words.some((word) => word.status === 'wrong') || (selectedSentence.score.source === 'server' && (selectedSentence.score.phonemes ?? []).some((sound) => sound.status === 'wrong')) : false
  const passedGate = Boolean(selectedSentence?.score && selectedSentence.score.score >= threshold && !hasSeriousErrors)
  const latestAttempt = selectedSentence?.history[selectedSentence.history.length - 1]
  const previousAttempt = selectedSentence?.history[selectedSentence.history.length - 2]
  const scoreDelta = latestAttempt && previousAttempt ? latestAttempt.score - previousAttempt.score : null

  return (
    <main className="app-shell">
      <header className="topbar">
        <a href="#home" className="brand" aria-label="Luyện phát âm tiếng Anh - Trang chủ"><span className="brand-mark"><AudioLines /></span><span>Lời<span className="brand-accent">Hay</span><small>LUYỆN PHÁT ÂM TIẾNG ANH</small></span></a>
        <div className="topbar-right"><span className="live-dot" /> Luyện tập cá nhân <button className="settings-button" type="button" aria-label="Cài đặt ngưỡng đạt" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}><Settings2 /></button>{settingsOpen && <div className="settings-menu"><strong>Ngưỡng đạt</strong><p>Điểm tối thiểu để gợi ý qua câu.</p><div className="threshold-options">{[70, 80, 90].map((value) => <button type="button" key={value} aria-pressed={threshold === value} className={threshold === value ? 'active' : ''} onClick={() => setThreshold(value)}>{value}</button>)}</div><small>Lỗi đỏ nghiêm trọng vẫn cần sửa dù đạt điểm.</small></div>}</div>
      </header>

      <section className="hero" id="home">
        <div className="hero-copy"><div className="eyebrow"><Sparkles size={15} /> TỪNG CÂU MỘT, TIẾN BỘ MỖI NGÀY</div><h1>Nói tiếng Anh<br /><span>thật tự nhiên.</span></h1><p>Nghe mẫu, ghi âm và luyện từng câu. Một nhịp chậm rãi hôm nay, một giọng nói tự tin ngày mai.</p></div>
        <div className="hero-illustration" aria-hidden="true"><div className="sound-ring ring-one" /><div className="sound-ring ring-two" /><div className="hero-orb"><AudioLines /></div><span className="floating-word word-top">/θ/</span><span className="floating-word word-bottom">hello!</span></div>
      </section>

      <section className="workspace" aria-label="Khu vực luyện phát âm">
        <div className="main-column">
          <section className="panel input-panel">
            <div className="panel-heading"><div><div className="section-kicker">BƯỚC 1 · CHUẨN BỊ</div><h2>Đoạn văn của bạn</h2></div><button className="text-button" type="button" onClick={() => setDraft(sampleParagraph)}><RotateCcw size={15} /> Dùng đoạn mẫu</button></div>
            <div className="ielts-lessons">
              <div className="section-kicker">IELTS NGHE – NÓI · LỘ TRÌNH 12 TUẦN</div>
              <label htmlFor="ielts-lesson">Chọn bài theo tuần / chủ đề</label>
              <select id="ielts-lesson" value={selectedLessonId} onChange={(event) => chooseLesson(event.target.value)}>
                <option value="">— Tự dán đoạn văn —</option>
                {ieltsData.lessons.map((lesson) => <option key={lesson.id} value={lesson.id}>Tuần {lesson.week}: {lesson.title} · {lesson.topic}</option>)}
              </select>
              {selectedLesson && <div className="ielts-detail">
                <strong>Tuần {selectedLesson.week} · {selectedLesson.title}</strong>
                <span>{selectedLesson.topic} · {selectedLesson.dialogue.length} câu hội thoại</span>
                <div><b>Câu hỏi Speaking</b><ul>{selectedLesson.speakingQuestions.map((q) => <li key={q}>{q}</li>)}</ul></div>
                <div><b>Từ vựng</b><p>{selectedLesson.vocabulary.join(' · ')}</p></div>
              </div>}
            </div>
            <label className="sr-only" htmlFor="practice-text">Đoạn văn tiếng Anh để luyện tập</label><textarea id="practice-text" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Dán đoạn văn tiếng Anh vào đây…" rows={5} />
            <div className="input-footer"><span><BookOpen size={15} /> Câu được tách tự động theo dấu chấm và xuống dòng</span><button className="primary-button" type="button" onClick={beginPractice}>Bắt đầu luyện <ChevronRight size={17} /></button></div>
          </section>

          {sentences.length > 0 ? <section className="panel practice-panel">
            <div className="practice-topline"><div><div className="section-kicker">BƯỚC 2 · LUYỆN TẬP</div><h2>Cùng nói nào</h2></div><span className="sentence-count">CÂU <strong>{current + 1}</strong> / {sentences.length}</span></div>
            <div className="progress-track" role="progressbar" aria-label="Tiến độ luyện tập" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
            {selectedSentence ? <>
              <div className="sentence-stage"><div className="sentence-label"><span className="tiny-wave"><i /><i /><i /><i /></span> CÂU ĐANG LUYỆN</div><p className="sentence-text">{selectedSentence.text}</p><div className="voice-row"><span className="voice-chip"><span className="voice-dot" /> {currentVoice.label}</span><span className="engine-name" data-state={kokoroState}>{engine}</span></div>
                <div className="example-actions"><button className="soft-button" type="button" onClick={() => void playExample()}><Play size={17} fill="currentColor" /> Nghe mẫu</button><button className="soft-button" type="button" onClick={() => void playExample(true)}><Pause size={17} /> Nghe chậm</button><div className="voice-picker-wrap"><button className="voice-picker" type="button" aria-expanded={voiceMenuOpen} onClick={() => setVoiceMenuOpen((open) => !open)}><WandSparkles size={15} /> Giọng đọc <ChevronRight className={voiceMenuOpen ? 'rotate-chevron' : ''} size={14} /></button>{voiceMenuOpen && <div className="voice-menu" role="listbox" aria-label="Chọn giọng đọc">{voices.map((item) => <button type="button" key={item.voice} role="option" aria-selected={voice === item.voice} onClick={() => { setVoice(item.voice); setAccent(item.accent); setVoiceMenuOpen(false); setEngine('Máy chủ Kokoro chưa kết nối') }}>{item.label}{voice === item.voice && <Check size={14} />}</button>)}</div>}</div></div>
              </div>

              {autoMode && <div className="notice" role="status">{autoPhase || 'Luồng tự động đang chạy'} <button className="text-button" type="button" onClick={stopAuto}>Dừng luồng tự động</button></div>}<div className="record-area"><div className="record-caption"><strong>Đến lượt bạn</strong><span>Đọc rõ ràng theo nhịp của riêng bạn</span></div><div className="record-buttons">{recording ? <button className="record-button recording" type="button" onClick={() => void stopRecording()}><span className="record-dot" /> Dừng &amp; chấm</button> : <button className="record-button" type="button" onClick={() => void startRecording()}><Mic size={18} /> Ghi âm</button>}{audioUrl && <button className="playback-button" type="button" onClick={() => { const player = new Audio(audioUrl); activeAudio.current = player; void player.play() }}><Headphones size={17} /> Nghe bản ghi</button>}</div>
                {!recognitionAvailable && <div className="small-note"><CircleHelp size={14} /> Trình duyệt chưa hỗ trợ nhận dạng giọng nói. Máy chủ vẫn có thể chấm nếu được cấu hình.</div>}
              </div>
              {notice && <div className={`notice ${notice.includes('Đã chấm') ? 'notice-success' : ''}`} role="status">{notice}</div>}
              {scoring && <div className="scoring-state"><span className="loading-dot" /> Đang phân tích bản ghi…</div>}
              {selectedSentence.score && <div className="score-result">
                <div className="score-heading"><div><span className="section-kicker">KẾT QUẢ CÂU {current + 1}</span><h3>{selectedSentence.score.score}<small>/100</small></h3>{selectedSentence.history.length > 1 && <span className={scoreDelta !== null && scoreDelta >= 0 ? 'score-delta up' : 'score-delta down'}>{scoreDelta !== null && scoreDelta >= 0 ? '+' : ''}{scoreDelta} điểm so với lần trước</span>}</div><span className={`score-source ${selectedSentence.score.source}`}>{selectedSentence.score.source === 'server' ? 'Phân tích từ máy chủ' : 'Chấm dự phòng mức từ · chưa phân tích từng âm'}</span></div>
                {selectedSentence.score.transcript && <p className="transcript"><span>Bạn nói:</span> {selectedSentence.score.transcript}</p>}
                {selectedSentence.score.feedback && selectedSentence.score.source === 'server' && <p className="server-feedback">{selectedSentence.score.feedback}</p>}
                <div className="word-results" aria-label="Đối chiếu từng từ">{selectedSentence.score.words.map((word, index) => <button type="button" className={`word-pill ${word.status} ${word.status !== 'correct' && selectedWordIndex === index ? 'word-selected' : ''}`} key={`${word.expected}-${index}`} onClick={() => word.status !== 'correct' && setSelectedWordIndex(index)} aria-pressed={word.status !== 'correct' && selectedWordIndex === index} title={word.heard === '—' ? `Thiếu từ: ${word.expected}` : `Bạn nói: ${word.heard}`}><span>{word.expected}</span>{word.status !== 'correct' && <small>{word.heard}</small>}</button>)}</div>
                {selectedSentence.score.words.some((word) => word.status !== 'correct') && <div className="word-drill"><div className="drill-heading"><strong>Luyện riêng từ cần chú ý</strong><span>Chạm vào từ để xem chi tiết hoặc nghe mẫu chậm</span></div><div className="drill-list">{selectedSentence.score.words.map((word, index) => word.status !== 'correct' && <button className="drill-word" type="button" key={`drill-${index}`} onClick={() => { setSelectedWordIndex(index); void playExample(true, word.expected) }}><span>{word.expected}</span><Play size={14} /> <small>Nghe chậm</small></button>)}</div></div>}
                {selectedWordIndex !== null && selectedSentence.score.words[selectedWordIndex] && selectedSentence.score.words[selectedWordIndex].status !== 'correct' && <div className="word-detail"><div><span className="section-kicker">CHI TIẾT TỪ</span><h4>{selectedSentence.score.words[selectedWordIndex].expected}</h4></div><button type="button" className="soft-button" onClick={() => void playExample(true, selectedSentence.score!.words[selectedWordIndex].expected)}><Play size={15} /> Nghe mẫu chậm</button><p><strong>Máy chủ nghe:</strong> {selectedSentence.score.source === 'server' ? selectedSentence.score.words[selectedWordIndex].heard : 'Chưa có phân tích âm nghe được từ máy chủ.'}</p>{selectedSentence.score.source === 'server' ? <div className="phoneme-detail">{(selectedSentence.score.phonemes ?? []).filter((item) => item.word?.toLowerCase() === selectedSentence.score!.words[selectedWordIndex!].expected.toLowerCase()).length ? (selectedSentence.score.phonemes ?? []).filter((item) => item.word?.toLowerCase() === selectedSentence.score!.words[selectedWordIndex!].expected.toLowerCase()).map((item, index) => <span key={`phoneme-${index}`} className={`phoneme-chip ${item.status}`}><strong>IPA đúng {item.expected}</strong><small>Nghe được {item.heard}</small></span>) : <p>Máy chủ không trả về IPA/âm vị gắn riêng cho từ này.</p>}<p>{selectedSentence.score.words[selectedWordIndex].status === 'near' ? 'Từ nghe gần đúng; thử nói chậm và nhấn rõ các âm trong từ.' : 'Từ sai hoặc bị thiếu; nghe mẫu chậm rồi đọc lại từ này.'}</p></div> : <p>Chấm dự phòng chỉ so khớp từ, chưa phân tích từng âm và không có IPA hoặc âm nghe được từ server.</p>}</div>}
                {selectedSentence.score.source === 'fallback' && <p className="fallback-note">Chấm dự phòng mức từ (chưa chấm từng âm). Không có IPA hoặc đối chiếu âm nghe được từ máy chủ.</p>}
                <div className={`score-recommendation ${passedGate ? 'ready' : ''}`}>{passedGate ? <><Check size={16} /> Bạn đạt ngưỡng {threshold} điểm và không còn lỗi đỏ nghiêm trọng. {current < sentences.length - 1 ? 'Có thể qua câu tiếp theo.' : 'Đây là câu cuối của đoạn.'}</> : selectedSentence.score.score >= threshold ? <>Điểm đạt ngưỡng {threshold} nhưng còn lỗi đỏ nghiêm trọng. Hãy luyện lỗi đỏ rồi đọc lại cả câu.</> : <>Dưới ngưỡng {threshold}: luyện các từ/âm sai rồi đọc lại cả câu.</>}</div>
                <div className="voice-guide"><div className="guide-title"><div><span className="section-kicker">HƯỚNG DẪN TIẾP THEO</span><p>{guideText}</p></div><label className="guide-toggle"><input type="checkbox" checked={guideEnabled} onChange={(event) => setGuideEnabled(event.target.checked)} /> Hướng dẫn giọng nói tiếng Việt</label></div><button className="text-button" type="button" onClick={() => void speakGuide(guideText)}><Volume2 size={15} /> Nghe lại hướng dẫn</button></div>
                <div className="attempt-history"><strong>Lịch sử lần đọc · {selectedSentence.history.length}</strong>{selectedSentence.history.map((attempt, index) => <div className="attempt-row" key={`${attempt.at}-${index}`}><span>Lần {index + 1} · {new Date(attempt.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span><b>{attempt.score}/100</b><small>{attempt.errorWords.length ? `Cần luyện: ${attempt.errorWords.join(', ')}` : 'Không có từ lỗi'} · {attempt.feedback}</small></div>)}</div>
                <div className="score-actions"><button type="button" className="text-button" onClick={retrySentence}><RotateCcw size={15} /> Đọc lại câu này</button><span>Điểm và lịch sử lần đọc được giữ trong phiên hiện tại.</span></div>
              </div>}
              <div className="navigation-row"><button className="nav-button" type="button" disabled={current === 0} onClick={() => { setCurrent((value) => Math.max(0, value - 1)); setNotice('') }}><ChevronLeft size={17} /> Câu trước</button><div className="nav-right"><button className="text-button" type="button" onClick={resetPractice}><RotateCcw size={15} /> Làm lại đoạn</button><button className="primary-button" type="button" disabled={current === sentences.length - 1} onClick={() => { setCurrent((value) => Math.min(sentences.length - 1, value + 1)); setNotice(''); setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return '' }) }}>Câu tiếp <ChevronRight size={17} /></button></div></div>
            </> : <div className="empty-practice"><span className="empty-icon"><Volume2 /></span><p>Đoạn văn sẽ được chia thành từng câu để bạn luyện tập tại đây.</p><span>Bắt đầu bằng cách nhập đoạn văn ở phía trên.</span></div>}
          </section> : <section className="panel how-panel"><div className="section-kicker">CÁCH LUYỆN HIỆU QUẢ</div><div className="how-steps"><div><span className="step-icon"><Headphones /></span><strong>Nghe kỹ</strong><p>Nghe mẫu cả tốc độ thường và chậm.</p></div><div><span className="step-icon"><Mic /></span><strong>Ghi âm</strong><p>Nói theo nhịp tự nhiên, không cần vội.</p></div><div><span className="step-icon"><Sparkles /></span><strong>Thử lại</strong><p>Xem kết quả rồi luyện lại câu muốn cải thiện.</p></div></div></section>}
        </div>

        <aside className="side-column" aria-label="Tóm tắt tiến độ"><section className="panel summary-panel"><div className="summary-heading"><div><div className="section-kicker">TIẾN ĐỘ CỦA BẠN</div><h2>Tổng quan</h2></div><span className="summary-icon"><AudioLines /></span></div><div className="average-score"><span>Điểm trung bình</span><strong>{averageScore ?? '—'}<small>{averageScore === null ? '' : '/100'}</small></strong><div className="average-track"><span style={{ width: `${averageScore ?? 0}%` }} /></div></div><p className="score-disclaimer">Điểm chỉ là ước lượng để luyện tập, không phải điểm thi hay chứng chỉ.</p><div className="summary-stats"><div><span>Số câu</span><strong>{sentences.length || '—'}</strong></div><div><span>Đã chấm</span><strong>{sentences.filter((sentence) => sentence.score).length}<small> / {sentences.length || '—'}</small></strong></div></div>{sentences.length > 0 && <div className="sentence-list"><div className="list-title">DANH SÁCH CÂU <span>{sentences.length}</span></div>{sentences.map((sentence, index) => <button key={`${sentence.text}-${index}`} className={`sentence-item ${current === index ? 'selected' : ''}`} type="button" onClick={() => { setCurrent(index); setNotice(''); setAudioUrl('') }}><span className="item-number">{String(index + 1).padStart(2, '0')}</span><span className="item-text">{sentence.text}</span><span className={`item-score ${sentence.score ? 'has-score' : ''}`}>{sentence.score ? sentence.score.score : '—'}</span></button>)}</div>}</section>
          {commonErrors.length > 0 && <section className="panel error-ranking"><div className="section-kicker">TỪ CẦN LUYỆN THÊM</div><h3>Lỗi thường gặp</h3>{commonErrors.map(([word, count], index) => <div className="ranked-error" key={word}><span>{index + 1}</span><strong>{word}</strong><small>{count} lần</small></div>)}</section>}
          <section className="panel tip-panel"><div className="tip-title"><span><Sparkles /></span><strong>Mẹo nhỏ</strong></div><p>Hãy nghe một lượt trước khi ghi âm. Chú ý đến âm cuối của từ — đôi khi chỉ một âm nhỏ cũng làm câu nói rõ ràng hơn.</p><span className="tip-decoration">“</span></section>
          <div className="privacy-note"><span className="privacy-dot" /><span>Bản ghi được gửi tới máy chủ chấm phát âm đã cấu hình; khi dự phòng, trình duyệt nhận dạng giọng nói.</span></div>
        </aside>
      </section>

      <footer className="footer"><span>LờiHay <span>·</span> Luyện mỗi ngày, tự tin mỗi câu</span><button type="button" onClick={() => setNotice(glossoConfigured ? 'Máy chủ có thể trả phân tích âm vị; bản dự phòng chỉ so khớp ở mức từ.' : 'Chưa cấu hình/không gọi được máy chủ. Trình duyệt có thể chấm dự phòng ở mức từ nếu có nhận dạng giọng nói.')}>Về cách chấm điểm <CircleHelp size={14} /></button></footer>
    </main>
  )
}
