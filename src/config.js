// 환경 변수는 여기서만 읽는다. 나머지 모듈은 이 객체만 본다.

function readNumber(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') {
    return fallback
  }

  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} 값이 올바른 양수가 아닙니다: ${raw}`)
  }
  return value
}

function readApiUrl() {
  const raw = process.env.API_URL?.trim()
  if (!raw) {
    throw new Error('API_URL 환경 변수가 필요합니다. (예: https://api.example.com)')
  }

  // new URL(path, base)가 base의 마지막 경로를 지우지 않도록 끝에 /를 붙여둔다.
  const url = new URL(raw)
  if (!url.pathname.endsWith('/')) {
    url.pathname += '/'
  }
  return url.href
}

function readOrigins() {
  const raw = process.env.CORS_ALLOWED_ORIGINS?.trim()
  if (!raw) {
    return []
  }
  return raw.split(',').map((origin) => origin.trim()).filter(Boolean)
}

export function loadConfig() {
  return Object.freeze({
    port: readNumber('PORT', 3005),
    apiUrl: readApiUrl(),
    corsAllowedOrigins: readOrigins(),
    // 백엔드 API 한 건을 기다리는 시간
    apiTimeoutMs: readNumber('API_TIMEOUT_MS', 10_000),
    // PDF 한 건(레주메북 포함)을 만드는 데 허용하는 시간
    renderTimeoutMs: readNumber('RENDER_TIMEOUT_MS', 1000 * 60 * 3),
    // 동시에 돌리는 PDF 변환 수. 크롬 탭 하나가 메모리를 꽤 먹는다.
    maxConcurrentRenders: readNumber('MAX_CONCURRENT_RENDERS', 2),
    // 레주메북을 만들 때 동시에 가져오는 이력서 수
    fetchConcurrency: readNumber('FETCH_CONCURRENCY', 5),
    chromeExecutablePath: process.env.PUPPETEER_EXECUTABLE_PATH?.trim() || undefined,
  })
}
