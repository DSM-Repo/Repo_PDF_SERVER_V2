import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import puppeteer from 'puppeteer'

import { toResumeView } from '../src/api/repoApi.js'
import { createPdfRenderer } from '../src/pdf/pdfRenderer.js'
import { fitSheetsToPage } from '../src/render/fitSheets.js'
import { renderResumeDocument } from '../src/render/template.js'

// 실제 크롬으로 높이를 재야 하는 테스트다. (PUPPETEER_EXECUTABLE_PATH가 있으면 그 크롬을 쓴다)
const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH

const lines = (count) => Array.from({ length: count }, (_, i) => `${i + 1}번째 줄입니다.`).join('\n')

// 1쪽: 넘치지 않음, 2쪽: 조금 넘침, 3쪽: 0.5배로도 다 못 담을 만큼 넘침
const html = await renderResumeDocument(
  toResumeView({
    name: '홍길동',
    pages: [
      { index: 0, type: 'PROFILE', content: lines(3) },
      { index: 1, type: 'FREE', content: lines(45) },
      { index: 2, type: 'FREE', content: lines(200) },
    ],
  }),
)

describe('fitSheetsToPage', () => {
  let browser

  before(async () => {
    browser = await puppeteer.launch({ headless: true, executablePath, args: ['--no-sandbox'] })
  })

  after(async () => {
    await browser?.close()
  })

  it('넘치는 쪽만 줄이고, 못 담는 쪽은 최소 배율로 둔다', async () => {
    const page = await browser.newPage()
    await page.setViewport({ width: 794, height: 1123 })
    await page.setContent(html, { waitUntil: 'load' })
    await page.emulateMediaType('print')

    const fitted = await page.evaluate(fitSheetsToPage)

    assert.equal(fitted.length, 2)
    assert.equal(fitted[0].page, 2)
    assert.equal(fitted[0].clipped, false)
    assert.ok(fitted[0].zoom > 0.5 && fitted[0].zoom < 1, `zoom ${fitted[0].zoom}`)
    assert.deepEqual(fitted[1], { page: 3, zoom: 0.5, clipped: true })

    // 줄인 쪽도 겉 크기는 A4 그대로다.
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('.sheet')].map((sheet) => Math.round(sheet.getBoundingClientRect().height)),
    )
    for (const height of heights) {
      assert.ok(height >= 1121 && height <= 1123, `height ${height}`)
    }
  })
})

describe('pdfRenderer', () => {
  it('넘치는 쪽이 있어도 쪽 수는 이력서 쪽 수와 같다', async () => {
    const renderer = createPdfRenderer({ timeoutMs: 60_000, maxConcurrent: 1, executablePath })
    try {
      const pdf = Buffer.from(await renderer.render(html)).toString('latin1')
      assert.equal(pdf.match(/\/Type\s*\/Page(?![s\w])/g).length, 3)
    } finally {
      await renderer.close()
    }
  })
})
