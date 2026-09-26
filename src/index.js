import { createRepoApi } from './api/repoApi.js'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { createPdfRenderer } from './pdf/pdfRenderer.js'

const config = loadConfig()

const repoApi = createRepoApi({
  apiUrl: config.apiUrl,
  timeoutMs: config.apiTimeoutMs,
  fetchConcurrency: config.fetchConcurrency,
})
const pdfRenderer = createPdfRenderer({
  timeoutMs: config.renderTimeoutMs,
  maxConcurrent: config.maxConcurrentRenders,
  executablePath: config.chromeExecutablePath,
})

const app = createApp({ repoApi, pdfRenderer, corsAllowedOrigins: config.corsAllowedOrigins })

// 첫 요청이 크롬 뜨는 시간까지 기다리지 않게 미리 띄워둔다.
await pdfRenderer.warmUp()

const server = app.listen(config.port, () => {
  console.log(`PDF 서버가 ${config.port} 포트에서 가동되고 있습니다`)
})
// 레주메북은 오래 걸릴 수 있어 Node 기본 요청 타임아웃(5분)보다 짧게 끊기지 않도록 맞춘다.
server.requestTimeout = config.renderTimeoutMs + 60_000

async function shutdown(signal) {
  console.log(`${signal} 수신, 서버를 종료합니다`)
  server.close()
  await pdfRenderer.close()
  process.exit(0)
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
