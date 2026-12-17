import { isIP } from 'node:net'
import puppeteer from 'puppeteer'

import { HttpError } from '../errors.js'
import { fitSheetsToPage } from '../render/fitSheets.js'

// HTML이 불러와도 되는 리소스 종류. 스크립트·iframe·XHR 같은 건 필요 없으니 막는다.
const ALLOWED_RESOURCE_TYPES = new Set(['document', 'stylesheet', 'image', 'font'])

const PDF_OPTIONS = {
  format: 'A4',
  printBackground: true,
  preferCSSPageSize: true,
}

// 새 크롬 탭 크기. 210mm × 297mm 를 96dpi로 환산한 값이다.
const VIEWPORT = { width: 794, height: 1123 }

/**
 * HTML → PDF.
 *
 * Whopper-JR은 요청마다 크롬을 새로 띄웠는데, 뜨는 데만 1~2초가 걸려서
 * 크롬은 하나만 띄워두고 요청마다 격리된 브라우저 컨텍스트(시크릿 창)를 연다.
 */
export function createPdfRenderer({ timeoutMs, maxConcurrent, executablePath }) {
  let browserPromise
  const semaphore = createSemaphore(maxConcurrent)

  function getBrowser() {
    if (!browserPromise) {
      browserPromise = puppeteer
        .launch({
          headless: true,
          executablePath,
          args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-setuid-sandbox', '--font-render-hinting=none'],
        })
        .then((browser) => {
          // 크롬이 죽으면 다음 요청에서 다시 띄운다.
          browser.once('disconnected', () => {
            browserPromise = undefined
          })
          return browser
        })
        .catch((error) => {
          browserPromise = undefined
          throw error
        })
    }
    return browserPromise
  }

  async function render(html) {
    return semaphore.run(async () => {
      const browser = await getBrowser()
      const context = await browser.createBrowserContext()

      try {
        const page = await context.newPage()
        page.setDefaultTimeout(timeoutMs)
        await page.setViewport(VIEWPORT)
        await page.setRequestInterception(true)
        page.on('request', (request) => {
          if (isAllowedRequest(request)) {
            request.continue()
          } else {
            request.abort('blockedbyclient')
          }
        })

        // 이미지 하나가 안 불러와졌다고 PDF 전체를 실패시키지는 않는다. 타임아웃만 지킨다.
        await page.setContent(html, { waitUntil: ['load', 'networkidle0'], timeout: timeoutMs })
        await page.evaluate(() => document.fonts.ready)
        await page.emulateMediaType('print')
        // 인쇄 모양으로 바꾼 뒤에 재야 실제 PDF 높이와 맞는다.
        await page.evaluate(fitSheetsToPage)

        return await page.pdf({ ...PDF_OPTIONS, timeout: timeoutMs })
      } catch (error) {
        if (error?.name === 'TimeoutError') {
          throw new HttpError(504, 'PDF 변환 시간이 초과되었습니다.')
        }
        throw error
      } finally {
        await context.close().catch(() => {})
      }
    })
  }

  async function close() {
    if (browserPromise) {
      const browser = await browserPromise.catch(() => undefined)
      await browser?.close()
    }
  }

  return { render, close, warmUp: getBrowser }
}

/**
 * 학생이 적은 이미지 URL을 서버가 대신 불러오게 되므로,
 * 내부망(localhost, 사설 IP, 클라우드 메타데이터 주소)으로 가는 요청은 막는다.
 */
function isAllowedRequest(request) {
  const url = request.url()

  if (url.startsWith('data:') || url === 'about:blank') {
    return true
  }
  if (!ALLOWED_RESOURCE_TYPES.has(request.resourceType())) {
    return false
  }

  try {
    const { protocol, hostname } = new URL(url)
    return (protocol === 'https:' || protocol === 'http:') && !isPrivateHost(hostname)
  } catch {
    return false
  }
}

export function isPrivateHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    return true
  }

  const version = isIP(host)
  if (version === 4) {
    const [a, b] = host.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  if (version === 6) {
    return (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:')
    )
  }
  return false
}

function createSemaphore(limit) {
  let active = 0
  const waiting = []

  async function run(task) {
    if (active < limit) {
      active += 1
    } else {
      // 자리가 나면 끝난 쪽이 자리를 그대로 넘겨준다. (active는 그대로)
      await new Promise((resolve) => waiting.push(resolve))
    }

    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) {
        next()
      } else {
        active -= 1
      }
    }
  }

  return { run }
}
